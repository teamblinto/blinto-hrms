import {
  attendanceRate,
  bandFor,
  buildPunctualityReport,
  countingWindow,
  type PunctualityInput,
} from './punctuality';

function employee(fullName: string, lateDays: number, extra: Partial<PunctualityInput> = {}) {
  return { fullName, lateDays, workingDays: 20, onTimeDays: 20 - lateDays, ...extra };
}

describe('which part of a month is counted', () => {
  it('covers the month from its first day', () => {
    /*
     * The whole month, deliberately -- not from the date the attendance score starts
     * counting. This report answers what the attendance data says about the month; the score
     * answers what the organisation holds people to, and they were asked to differ.
     */
    expect(countingWindow('2026-09-01', '2026-09-30', '2026-09-28').from).toBe('2026-09-01');
  });

  it('stops at today rather than at the end of a month still running', () => {
    // On the third of the month nobody has worked twenty days, and a denominator saying they
    // have reports the whole workforce as absent.
    expect(countingWindow('2026-10-01', '2026-10-31', '2026-10-15').to).toBe('2026-10-15');
  });

  it('covers a finished month to its last day', () => {
    expect(countingWindow('2026-10-01', '2026-10-31', '2026-12-02').to).toBe('2026-10-31');
  });

  it('closes before it opens for a month that has not begun', () => {
    // "No days", which the caller reads off the window rather than from a null.
    const future = countingWindow('2027-01-01', '2027-01-31', '2026-09-28');

    expect(future.to < future.from).toBe(true);
  });
});

describe('which band a month falls in', () => {
  it('puts a clean month in A', () => {
    expect(bandFor(0)).toBe('A');
  });

  it('separates one late day from two', () => {
    // The whole point of the bands: B and C are one day apart and are reported separately,
    // so the difference between them cannot be lost to rounding or a range.
    expect(bandFor(1)).toBe('B');
    expect(bandFor(2)).toBe('C');
  });

  it('collapses everything past two into D', () => {
    expect(bandFor(3)).toBe('D');
    expect(bandFor(19)).toBe('D');
  });
});

describe('the attendance figure', () => {
  it('is present days over the days the office was open', () => {
    expect(attendanceRate(18, 20)).toBe(90);
    expect(attendanceRate(20, 20)).toBe(100);
  });

  it('keeps one decimal rather than rounding a month to the nearest whole percent', () => {
    // Twenty-two working days is the common case, and none of its fractions are whole
    // percentages -- reported as integers, three different attendance records read alike.
    expect(attendanceRate(21, 22)).toBe(95.5);
    expect(attendanceRate(20, 22)).toBe(90.9);
  });

  it('answers zero for somebody with no working days rather than dividing by none', () => {
    /*
     * Somebody who joined yesterday, or whose month so far is entirely holiday. The division
     * would be `NaN`, which crosses JSON as `null` and reads to the far end as a field that
     * failed to send rather than as a month with nothing in it.
     */
    expect(attendanceRate(0, 0)).toBe(0);
    expect(Number.isFinite(attendanceRate(0, 0))).toBe(true);
  });
});

describe('the report as a whole', () => {
  const WINDOW = { countedFrom: '2026-09-01', countedTo: '2026-09-28' };

  const report = buildPunctualityReport('2026-09', WINDOW, [
    employee('Bilal Ahmed', 0),
    employee('Anwar Hossain', 5),
    employee('Dina Rahman', 1),
    employee('Chandni Roy', 2),
    employee('Ehsan Kabir', 3),
    employee('Farhana Karim', 0),
  ]);

  it('sorts everybody into exactly one band', () => {
    expect(report.A.map((row) => row.fullName)).toEqual(['Bilal Ahmed', 'Farhana Karim']);
    expect(report.B.map((row) => row.fullName)).toEqual(['Dina Rahman']);
    expect(report.C.map((row) => row.fullName)).toEqual(['Chandni Roy']);
    expect(report.D.map((row) => row.fullName)).toEqual(['Anwar Hossain', 'Ehsan Kabir']);
  });

  it('loses nobody and counts nobody twice', () => {
    const total = report.A.length + report.B.length + report.C.length + report.D.length;

    expect(total).toBe(6);
  });

  it('puts the worst first within a band, then settles ties by name', () => {
    // A reader opening category D wants the person late five times before the one late
    // three, and two people late equally often should not swap places between calls.
    expect(report.D[0]?.lateDays).toBe(5);
    expect(report.D[1]?.lateDays).toBe(3);
    expect(report.A.map((row) => row.fullName)).toEqual(['Bilal Ahmed', 'Farhana Karim']);
  });

  it('carries only the four figures asked for', () => {
    /*
     * The response crosses a boundary to another company's system. Every field here is one
     * somebody asked for; an id or a department arriving as well would be this company's
     * business travelling further than the question did.
     */
    expect(Object.keys(report.A[0] ?? {}).sort()).toEqual([
      'attendanceRate',
      'fullName',
      'lateDays',
      'onTimeDays',
      'workingDays',
    ]);
  });

  it('reports the month it was asked for, and the part of it it counted', () => {
    /*
     * Rarely the whole month. Without the window, "7 working days" in a 22-day September
     * reads to the far end as a fault rather than as the answer.
     */
    expect(report.month).toBe('2026-09');
    expect(report.countedFrom).toBe('2026-09-01');
    expect(report.countedTo).toBe('2026-09-28');
  });

  it('answers an empty organisation with four empty bands', () => {
    // Not an error and not a null: a month before anybody joined has four empty lists, which
    // is a shape the caller can iterate without a special case.
    expect(buildPunctualityReport('2026-01', WINDOW, [])).toEqual({
      month: '2026-01',
      countedFrom: WINDOW.countedFrom,
      countedTo: WINDOW.countedTo,
      A: [],
      B: [],
      C: [],
      D: [],
    });
  });

  it('does not move somebody between bands for being absent', () => {
    /*
     * Deliberate. The bands answer "how often were they late"; somebody away for a fortnight
     * who was punctual whenever they came in was not late, and says so -- while the
     * attendance figure shows the absence to anybody weighing the two together.
     */
    const away = buildPunctualityReport('2026-09', WINDOW, [
      { fullName: 'Mukta Rahman', workingDays: 20, lateDays: 0, onTimeDays: 8 },
    ]);

    expect(away.A[0]?.attendanceRate).toBe(40);
    expect(away.D).toHaveLength(0);
  });
});
