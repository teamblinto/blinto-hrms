import { anniversaryIn, nonWorkingDatesIn, ordinal } from './calendar.service';

describe('work anniversaries', () => {
  it('falls on the same month and day in a later year', () => {
    expect(anniversaryIn('2023-06-12', 2026)).toBe('2026-06-12');
  });

  it('does not celebrate the year someone joined', () => {
    // The first anniversary is a year later, so the joining year itself has none.
    expect(anniversaryIn('2026-06-12', 2026)).toBeNull();
  });

  it('never reports an anniversary before the joining date', () => {
    expect(anniversaryIn('2026-06-12', 2025)).toBeNull();
  });

  it('skips 29 February in a common year rather than moving the date', () => {
    // Sliding it to the 28th or to 1 March would put an anniversary on a day that is not
    // the anniversary, so the entry is simply absent that year.
    expect(anniversaryIn('2024-02-29', 2025)).toBeNull();
    expect(anniversaryIn('2024-02-29', 2028)).toBe('2028-02-29');
  });

  it('handles a leap-year join in another leap year', () => {
    expect(anniversaryIn('2020-02-29', 2024)).toBe('2024-02-29');
  });
});

describe('ordinals', () => {
  it('uses the English suffixes', () => {
    expect([1, 2, 3, 4, 5].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '5th']);
  });

  it('treats the teens as exceptions', () => {
    // 11, 12, and 13 take "th" despite ending in 1, 2, and 3.
    expect([11, 12, 13].map(ordinal)).toEqual(['11th', '12th', '13th']);
  });

  it('resumes the pattern past twenty', () => {
    expect([21, 22, 23, 101, 111].map(ordinal)).toEqual(['21st', '22nd', '23rd', '101st', '111th']);
  });
});

describe('weekends from the working week', () => {
  const MON_FRI = [1, 2, 3, 4, 5];
  const SUN_THU = [7, 1, 2, 3, 4];

  /** One open-ended version, which is every organisation that has never changed its week. */
  const single = [
    { id: 'v1', effectiveFrom: '2020-01-01', effectiveTo: null, workingDays: MON_FRI },
  ];

  it('marks the days the policy does not work', () => {
    // 2026-06-01 is a Monday, so the 6th and 7th are the first Saturday and Sunday.
    const days = nonWorkingDatesIn({ from: '2026-06-01', to: '2026-06-14' }, single);

    expect(days.map((day) => day.date)).toEqual([
      '2026-06-06',
      '2026-06-07',
      '2026-06-13',
      '2026-06-14',
    ]);
  });

  it('names the version that decided each date', () => {
    // So "why is this a weekend?" is answerable from the entry, without a second lookup.
    const days = nonWorkingDatesIn({ from: '2026-06-06', to: '2026-06-06' }, single);

    expect(days).toEqual([{ date: '2026-06-06', policyVersionId: 'v1' }]);
  });

  it('gives each side of a policy change the weekend it actually had', () => {
    /*
     * The reason any of this is versioned.
     *
     * The office moves from a Saturday-Sunday weekend to Friday-Saturday on 1 July. June
     * must keep its Saturdays and Sundays -- attendance for those days was already judged
     * against the old rules, and a calendar that redrew them would disagree with the
     * records.
     */
    const windows = [
      { id: 'v2', effectiveFrom: '2026-07-01', effectiveTo: null, workingDays: SUN_THU },
      { id: 'v1', effectiveFrom: '2020-01-01', effectiveTo: '2026-07-01', workingDays: MON_FRI },
    ];

    const june = nonWorkingDatesIn({ from: '2026-06-26', to: '2026-06-30' }, windows);
    const july = nonWorkingDatesIn({ from: '2026-07-01', to: '2026-07-05' }, windows);

    // 26 June is a Friday, 27th Saturday, 28th Sunday: only the weekend two are off.
    expect(june.map((day) => day.date)).toEqual(['2026-06-27', '2026-06-28']);
    expect(june.every((day) => day.policyVersionId === 'v1')).toBe(true);

    // 3 July is a Friday and the 4th a Saturday, which are now the days off. Sunday the
    // 5th has become a working day.
    expect(july.map((day) => day.date)).toEqual(['2026-07-03', '2026-07-04']);
    expect(july.every((day) => day.policyVersionId === 'v2')).toBe(true);
  });

  it('gives the changeover date itself to the incoming version', () => {
    /*
     * The boundary, stated because it is the one place an off-by-one would hide.
     *
     * A new version records the outgoing one's `effectiveTo` as its own `effectiveFrom`,
     * so the span is half-open: `effectiveFrom <= date < effectiveTo`. 3 July 2026 is a
     * Friday -- a working day under the old week, a day off under the new one -- so which
     * version owns 1 July decides what the 3rd looks like.
     */
    const windows = [
      { id: 'new', effectiveFrom: '2026-07-01', effectiveTo: null, workingDays: SUN_THU },
      { id: 'old', effectiveFrom: '2020-01-01', effectiveTo: '2026-07-01', workingDays: MON_FRI },
    ];

    const friday = nonWorkingDatesIn({ from: '2026-07-03', to: '2026-07-03' }, windows);

    expect(friday).toEqual([{ date: '2026-07-03', policyVersionId: 'new' }]);
  });

  it('says nothing about dates no version covers', () => {
    // Rather than assuming Monday to Friday. A guess here would draw days off that the
    // organisation never had, and it would look exactly as authoritative as a real one.
    const windows = [
      { id: 'v1', effectiveFrom: '2026-01-01', effectiveTo: null, workingDays: MON_FRI },
    ];

    expect(nonWorkingDatesIn({ from: '2025-12-01', to: '2025-12-31' }, windows)).toEqual([]);
  });

  it('reports nothing when every day is worked', () => {
    const windows = [
      {
        id: 'v1',
        effectiveFrom: '2020-01-01',
        effectiveTo: null,
        workingDays: [1, 2, 3, 4, 5, 6, 7],
      },
    ];

    expect(nonWorkingDatesIn({ from: '2026-06-01', to: '2026-06-30' }, windows)).toEqual([]);
  });

  it('handles a single-day range that is itself a day off', () => {
    expect(nonWorkingDatesIn({ from: '2026-06-07', to: '2026-06-07' }, single)).toHaveLength(1);
    expect(nonWorkingDatesIn({ from: '2026-06-08', to: '2026-06-08' }, single)).toEqual([]);
  });
});
