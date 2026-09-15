import {
  ANNOUNCE_WINDOW_MINUTES,
  isWithinAnnounceWindow,
  type LeaveAnnouncement,
  leaveAnnouncementText,
  positionAmong,
  rangeLabel,
} from './leave-announcements';

const DHAKA = 'Asia/Dhaka';

function entry(overrides: Partial<LeaveAnnouncement> = {}): LeaveAnnouncement {
  return {
    employeeName: 'Rafsan Zahid',
    leaveTypeName: 'Annual Leave',
    dayFraction: 1,
    firstDay: '2026-09-15',
    lastDay: '2026-09-15',
    dayNumber: 1,
    totalDays: 1,
    ...overrides,
  };
}

describe('the announce window', () => {
  it('opens at the shift start and stays open for the working day', () => {
    // The bug this replaces: a five-minute window meant one restart lost the day, and leave
    // approved after 08:35 was never announced at all.
    expect(isWithinAnnounceWindow({ minutesNow: 8 * 60 + 30, workStartTime: '08:30' })).toBe(true);
    expect(isWithinAnnounceWindow({ minutesNow: 11 * 60, workStartTime: '08:30' })).toBe(true);
    expect(isWithinAnnounceWindow({ minutesNow: 16 * 60, workStartTime: '08:30' })).toBe(true);
  });

  it('stays shut before the shift and after the day is over', () => {
    expect(isWithinAnnounceWindow({ minutesNow: 3 * 60, workStartTime: '08:30' })).toBe(false);
    expect(isWithinAnnounceWindow({ minutesNow: 8 * 60 + 29, workStartTime: '08:30' })).toBe(false);
    expect(
      isWithinAnnounceWindow({
        minutesNow: 8 * 60 + 30 + ANNOUNCE_WINDOW_MINUTES + 1,
        workStartTime: '08:30',
      }),
    ).toBe(false);
  });
});

describe('the span label', () => {
  it('says one day as one day', () => {
    expect(rangeLabel('2026-09-15', '2026-09-15', DHAKA)).toBe('15 Sept');
  });

  it('shares the month when the leave does not leave it', () => {
    expect(rangeLabel('2026-09-15', '2026-09-17', DHAKA)).toBe('15–17 Sept');
  });

  it('names both months when the leave crosses one', () => {
    expect(rangeLabel('2026-09-30', '2026-10-02', DHAKA)).toBe('30 Sept – 2 Oct');
  });
});

describe('the position within a leave', () => {
  it('counts the days somebody is away, not the calendar span', () => {
    // Friday to Monday: the weekend is stored with a zero fraction and is not leave, so the
    // Monday is the second day off and not the fourth.
    const days = [
      { leaveDate: '2026-09-11', dayFraction: 1 },
      { leaveDate: '2026-09-12', dayFraction: 0 },
      { leaveDate: '2026-09-13', dayFraction: 0 },
      { leaveDate: '2026-09-14', dayFraction: 1 },
    ];

    expect(positionAmong(days, '2026-09-14')).toEqual({
      dayNumber: 2,
      totalDays: 2,
      firstDay: '2026-09-11',
      lastDay: '2026-09-14',
    });
  });

  it('answers nothing for a day that is not leave', () => {
    const days = [
      { leaveDate: '2026-09-11', dayFraction: 1 },
      { leaveDate: '2026-09-12', dayFraction: 0 },
    ];

    expect(positionAmong(days, '2026-09-12')).toBeNull();
    expect(positionAmong(days, '2026-09-20')).toBeNull();
  });
});

describe('the announcement message', () => {
  it('gives every line its span, so "away today" is not half an answer', () => {
    const text = leaveAnnouncementText(
      [entry({ firstDay: '2026-09-15', lastDay: '2026-09-17', dayNumber: 1, totalDays: 3 })],
      '2026-09-15',
      DHAKA,
    );

    expect(text).toContain('Rafsan Zahid');
    expect(text).toContain('15–17 Sept');
    expect(text).toContain('day 1 of 3');
  });

  it('says which day of a multi-day leave it is, so the third morning is not a fresh absence', () => {
    const text = leaveAnnouncementText(
      [entry({ firstDay: '2026-09-15', lastDay: '2026-09-17', dayNumber: 3, totalDays: 3 })],
      '2026-09-17',
      DHAKA,
    );

    expect(text).toContain('day 3 of 3');
  });

  it('leaves the day count off a single day, which needs no counting', () => {
    expect(leaveAnnouncementText([entry()], '2026-09-15', DHAKA)).not.toContain('day 1 of 1');
  });

  it('marks a half day, because the morning is still workable', () => {
    expect(leaveAnnouncementText([entry({ dayFraction: 0.5 })], '2026-09-15', DHAKA)).toContain(
      'half day',
    );
  });

  it('counts the people in the heading and orders them by name', () => {
    const text = leaveAnnouncementText(
      [entry({ employeeName: 'Zara Khan' }), entry({ employeeName: 'Abu Sayem' })],
      '2026-09-15',
      DHAKA,
    );

    expect(text).toContain('On leave today (2)');
    expect(text.indexOf('Abu Sayem')).toBeLessThan(text.indexOf('Zara Khan'));
  });

  it('escapes a name rather than letting it close a tag', () => {
    expect(
      leaveAnnouncementText([entry({ employeeName: 'A <b>Name' })], '2026-09-15', DHAKA),
    ).toContain('A &lt;b&gt;Name');
  });
});
