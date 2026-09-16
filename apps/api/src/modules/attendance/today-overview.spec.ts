import {
  type CountableMember,
  countToday,
  shiftHasStarted,
  type TodayFacts,
  todayStateOf,
} from './today-overview';

function facts(overrides: Partial<TodayFacts> = {}): TodayFacts {
  return { rostered: true, onLeave: false, arrived: false, working: false, ...overrides };
}

function member(state: CountableMember['state'], late = false): CountableMember {
  return { state, late };
}

describe('where somebody stands today', () => {
  it('counts a person who clocked in and went home as present, not absent', () => {
    // The bug the whole panel exists to fix: presence counted by open sessions meant the
    // office read as empty by evening.
    expect(todayStateOf(facts({ arrived: true, working: false }))).toBe('LEFT');
    expect(todayStateOf(facts({ arrived: true, working: true }))).toBe('STILL_IN');
  });

  it('treats somebody who worked on a booked-off day as present', () => {
    // Arriving beats leave: the work happened, and filing them under "on leave" would show a
    // person at their desk as away.
    expect(todayStateOf(facts({ onLeave: true, arrived: true }))).toBe('LEFT');
    expect(todayStateOf(facts({ onLeave: true, arrived: true, working: true }))).toBe('STILL_IN');
  });

  it('is on leave only when they are away as well as excused', () => {
    expect(todayStateOf(facts({ onLeave: true }))).toBe('ON_LEAVE');
  });

  it('separates somebody missing from somebody not rostered', () => {
    expect(todayStateOf(facts({ rostered: true }))).toBe('NOT_CHECKED_IN');
    expect(todayStateOf(facts({ rostered: false }))).toBe('NOT_EXPECTED');
  });

  it('counts somebody who came in on their day off, rather than erasing the work', () => {
    expect(todayStateOf(facts({ rostered: false, arrived: true }))).toBe('LEFT');
  });
});

describe('the four figures', () => {
  it('counts present as still here plus gone home', () => {
    const counts = countToday([
      member('STILL_IN'),
      member('STILL_IN'),
      member('LEFT'),
      member('ON_LEAVE'),
      member('NOT_CHECKED_IN'),
      member('NOT_EXPECTED'),
    ]);

    expect(counts.present).toBe(3);
    expect(counts.stillIn).toBe(2);
    expect(counts.left).toBe(1);
    expect(counts.onLeave).toBe(1);
    expect(counts.notCheckedIn).toBe(1);
  });

  it('always reconciles: everybody expected either turned up or did not', () => {
    const counts = countToday([
      member('STILL_IN'),
      member('LEFT'),
      member('NOT_CHECKED_IN'),
      member('NOT_CHECKED_IN'),
      // Neither of these is a shortfall, so neither is in the denominator.
      member('ON_LEAVE'),
      member('NOT_EXPECTED'),
    ]);

    expect(counts.expected).toBe(4);
    expect(counts.present + counts.notCheckedIn).toBe(counts.expected);
  });

  it('leaves people on leave out of the denominator', () => {
    // Otherwise a fully staffed day reads as understaffed every time somebody takes a holiday.
    const counts = countToday([member('STILL_IN'), member('ON_LEAVE'), member('ON_LEAVE')]);

    expect(counts.expected).toBe(1);
    expect(counts.onLeave).toBe(2);
  });

  it('counts the late among the present rather than beside them', () => {
    // A late arrival is present and late, not a fifth group -- the four figures are not meant
    // to sum to the head count.
    const counts = countToday([
      member('STILL_IN', true),
      member('LEFT', true),
      member('STILL_IN'),
      member('NOT_CHECKED_IN'),
    ]);

    expect(counts.present).toBe(3);
    expect(counts.late).toBe(2);
  });

  it('never calls somebody who did not arrive late', () => {
    // However overdue they are, that is what "not checked in" is for; counting both would
    // inflate the two figures against each other.
    const counts = countToday([member('NOT_CHECKED_IN', true), member('ON_LEAVE', true)]);

    expect(counts.late).toBe(0);
    expect(counts.notCheckedIn).toBe(1);
  });

  it('answers zero for an empty workforce rather than dividing by it', () => {
    expect(countToday([])).toEqual({
      expected: 0,
      present: 0,
      stillIn: 0,
      left: 0,
      onLeave: 0,
      late: 0,
      notCheckedIn: 0,
    });
  });
});

describe('when an absence is worth raising', () => {
  it('waits for the person’s own shift to start', () => {
    // An eleven o'clock starter flagged at nine teaches whoever reads the panel to ignore it.
    expect(shiftHasStarted('09:00', '11:00')).toBe(false);
    expect(shiftHasStarted('11:00', '11:00')).toBe(true);
    expect(shiftHasStarted('11:01', '11:00')).toBe(true);
  });

  it('raises nobody whose shift is unknown', () => {
    expect(shiftHasStarted('23:00', null)).toBe(false);
  });
});
