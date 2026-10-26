import {
  bulkRejectRefusal,
  type BulkRejectCandidate,
  capacityConflicts,
  chooseHalfDayFunding,
  clusterConflicts,
  type ConflictRow,
  type DaySlot,
  deductionMessage,
  type FundingCandidate,
  fromUnits,
  isDecidable,
  isOpen,
  lockStateOf,
  monthlyAllowance,
  monthlyAllowanceMessage,
  monthlyRoomDays,
  overlappingDates,
  slotsOverlap,
  sumDays,
  toUnits,
} from './leave-rules';

const full = (leaveDate: string): DaySlot => ({ leaveDate, dayFraction: 1, halfDayPeriod: null });
const morning = (leaveDate: string): DaySlot => ({
  leaveDate,
  dayFraction: 0.5,
  halfDayPeriod: 'FIRST_HALF',
});
const afternoon = (leaveDate: string): DaySlot => ({
  leaveDate,
  dayFraction: 0.5,
  halfDayPeriod: 'SECOND_HALF',
});
const weekend = (leaveDate: string): DaySlot => ({
  leaveDate,
  dayFraction: 0,
  halfDayPeriod: null,
});

describe('exact units', () => {
  it('converts exactly, so two half days are exactly one day', () => {
    expect(toUnits(1)).toBe(100);
    expect(toUnits(0.5)).toBe(50);
    expect(toUnits(0.25)).toBe(25);
    expect(fromUnits(150)).toBe(1.5);
    expect(sumDays([0.5, 0.5])).toBe(1);
    expect(sumDays([1, 0.5, 0.5])).toBe(2);
  });

  it('carries no floating-point remainder across many half days', () => {
    // 0.1-style drift cannot happen: twenty half days are exactly ten days.
    expect(sumDays(Array.from({ length: 20 }, () => 0.5))).toBe(10);
    expect(sumDays([0.5, 0.5, 0.5])).toBe(1.5);
  });
});

describe('lockStateOf', () => {
  const today = '2026-10-23';

  it('keeps a future request open', () => {
    expect(lockStateOf('2026-10-25', '2026-10-27', today)).toBe('OPEN');
  });

  it('keeps leave that starts today open for the whole of today', () => {
    expect(lockStateOf('2026-10-23', '2026-10-23', today)).toBe('OPEN');
  });

  it('locks leave on 22 October once that date has ended in office time', () => {
    expect(lockStateOf('2026-10-22', '2026-10-22', '2026-10-22')).toBe('OPEN');
    expect(lockStateOf('2026-10-22', '2026-10-22', today)).toBe('HISTORICAL');
  });

  it('marks a request that has started but not finished as in progress', () => {
    expect(lockStateOf('2026-10-21', '2026-10-24', today)).toBe('IN_PROGRESS');
  });

  it('allows cancel/edit only while open, and a decision until it is wholly past', () => {
    expect(isOpen('OPEN')).toBe(true);
    expect(isOpen('IN_PROGRESS')).toBe(false);
    expect(isOpen('HISTORICAL')).toBe(false);
    expect(isDecidable('IN_PROGRESS')).toBe(true);
    expect(isDecidable('HISTORICAL')).toBe(false);
  });
});

describe('slotsOverlap', () => {
  it('treats a full day as overlapping anything on the same date', () => {
    expect(slotsOverlap(full('2026-10-25'), full('2026-10-25'))).toBe(true);
    expect(slotsOverlap(full('2026-10-25'), morning('2026-10-25'))).toBe(true);
    expect(slotsOverlap(afternoon('2026-10-25'), full('2026-10-25'))).toBe(true);
  });

  it('lets a morning and an afternoon half day coexist', () => {
    expect(slotsOverlap(morning('2026-10-25'), afternoon('2026-10-25'))).toBe(false);
    expect(slotsOverlap(morning('2026-10-25'), morning('2026-10-25'))).toBe(true);
  });

  it('is conservative for a half day with no period recorded', () => {
    expect(
      slotsOverlap(
        { leaveDate: '2026-10-25', dayFraction: 0.5, halfDayPeriod: null },
        afternoon('2026-10-25'),
      ),
    ).toBe(true);
  });

  it('never overlaps on different dates or on a non-working day', () => {
    expect(slotsOverlap(full('2026-10-25'), full('2026-10-26'))).toBe(false);
    expect(slotsOverlap(weekend('2026-10-24'), full('2026-10-24'))).toBe(false);
  });

  it('finds every overlapping date of two multi-day requests', () => {
    const left = ['2026-10-26', '2026-10-27', '2026-10-28'].map(full);
    const right = ['2026-10-28', '2026-10-29'].map(full);

    expect(overlappingDates(left, right)).toEqual(['2026-10-28']);
  });
});

describe('monthlyAllowance (casual leave, 2 days a month)', () => {
  it('counts one full day as 1 day', () => {
    const [line] = monthlyAllowance(2, [], [full('2026-10-05')]);

    expect(line).toMatchObject({
      month: '2026-10',
      usedDays: 0,
      requestedDays: 1,
      remainingDays: 1,
    });
    expect(line?.exceeded).toBe(false);
  });

  it('lets two full days use the whole allowance', () => {
    const [line] = monthlyAllowance(2, [full('2026-10-05')], [full('2026-10-12')]);

    expect(line).toMatchObject({
      usedDays: 1,
      requestedDays: 1,
      remainingDays: 0,
      exceeded: false,
    });
  });

  it('counts two half days as one day', () => {
    const [line] = monthlyAllowance(2, [morning('2026-10-05')], [afternoon('2026-10-12')]);

    expect(line).toMatchObject({ usedDays: 0.5, requestedDays: 0.5, remainingDays: 1 });
  });

  it('counts one full day and two half days as the whole allowance', () => {
    const [line] = monthlyAllowance(
      2,
      [full('2026-10-05'), morning('2026-10-12')],
      [afternoon('2026-10-19')],
    );

    expect(line).toMatchObject({
      usedDays: 1.5,
      requestedDays: 0.5,
      remainingDays: 0,
      exceeded: false,
    });
  });

  it('refuses anything more once 2 days are used', () => {
    const [line] = monthlyAllowance(
      2,
      [full('2026-10-05'), full('2026-10-12')],
      [morning('2026-10-19')],
    );

    expect(line?.exceeded).toBe(true);
    expect(line?.remainingDays).toBe(-0.5);
  });

  it('refuses a single request longer than the allowance', () => {
    const [line] = monthlyAllowance(
      2,
      [],
      [full('2026-10-05'), full('2026-10-06'), full('2026-10-07')],
    );

    expect(line?.exceeded).toBe(true);
  });

  it('resets in a new month: October usage does not count in November', () => {
    const [line] = monthlyAllowance(
      2,
      [full('2026-10-05'), full('2026-10-12')],
      [full('2026-11-02')],
    );

    expect(line).toMatchObject({ month: '2026-11', usedDays: 0, exceeded: false });
  });

  it('handles December to January', () => {
    const lines = monthlyAllowance(
      2,
      [full('2026-12-28'), full('2026-12-29')],
      [full('2026-12-31'), full('2027-01-01')],
    );

    expect(lines).toEqual([
      expect.objectContaining({ month: '2026-12', exceeded: true }),
      expect.objectContaining({ month: '2027-01', usedDays: 0, requestedDays: 1, exceeded: false }),
    ]);
  });

  it('splits a request across a month boundary into each month', () => {
    const lines = monthlyAllowance(
      2,
      [],
      [full('2026-10-30'), weekend('2026-10-31'), full('2026-11-02')],
    );

    expect(lines.map((line) => [line.month, line.requestedDays])).toEqual([
      ['2026-10', 1],
      ['2026-11', 1],
    ]);
  });

  it('reports the room left in a month, never below zero', () => {
    expect(monthlyRoomDays(2, [morning('2026-10-05')], '2026-10')).toBe(1.5);
    expect(monthlyRoomDays(2, [full('2026-10-05'), full('2026-10-06')], '2026-10')).toBe(0);
    expect(monthlyRoomDays(2, [full('2026-10-05')], '2026-11')).toBe(2);
  });

  it('explains a breach with what is left', () => {
    const [used] = monthlyAllowance(
      2,
      [full('2026-10-05'), full('2026-10-12')],
      [full('2026-10-19')],
    );
    const [partial] = monthlyAllowance(
      2,
      [full('2026-10-05')],
      [full('2026-10-19'), full('2026-10-20')],
    );

    expect(monthlyAllowanceMessage('Casual Leave', used!)).toContain(
      'already used your Casual Leave allowance of 2 days for October 2026',
    );
    expect(monthlyAllowanceMessage('Casual Leave', partial!)).toContain('You have 1 day left');
  });
});

describe('chooseHalfDayFunding', () => {
  const casual = (availableDays: number, monthlyRoom: number | null = 2): FundingCandidate => ({
    leaveTypeId: 'cl',
    leaveTypeName: 'Casual Leave',
    order: 1,
    availableDays,
    monthlyRoomDays: monthlyRoom,
  });
  const annual = (availableDays: number): FundingCandidate => ({
    leaveTypeId: 'al',
    leaveTypeName: 'Annual Leave',
    order: 2,
    availableDays,
    monthlyRoomDays: null,
  });

  it('pays from casual leave when it has half a day', () => {
    expect(chooseHalfDayFunding([annual(5), casual(2)])?.leaveTypeId).toBe('cl');
  });

  it('falls back to annual leave when casual leave is empty', () => {
    expect(chooseHalfDayFunding([casual(0), annual(5)])?.leaveTypeId).toBe('al');
  });

  it('never splits: 0.25 casual is not enough, so the whole half comes from annual', () => {
    expect(chooseHalfDayFunding([casual(0.25), annual(5)])?.leaveTypeId).toBe('al');
  });

  it('skips casual leave whose monthly cap is used up', () => {
    expect(chooseHalfDayFunding([casual(5, 0), annual(5)])?.leaveTypeId).toBe('al');
  });

  it('returns null when nothing can pay, rather than going negative', () => {
    expect(chooseHalfDayFunding([casual(0), annual(0)])).toBeNull();
    expect(chooseHalfDayFunding([casual(0.25), annual(0.25)])).toBeNull();
  });
});

describe('deductionMessage', () => {
  const base = {
    requestedTypeName: 'Casual Leave',
    requestedDays: 0.5,
    allFunders: ['Casual Leave', 'Annual Leave'],
  };

  it('names casual leave when it pays', () => {
    expect(
      deductionMessage({
        ...base,
        halfDay: true,
        charged: { leaveTypeName: 'Casual Leave' },
        passedOver: [],
      }),
    ).toBe(
      'This half-day leave will be deducted from Casual Leave. Casual Leave balance will be reduced by 0.5 day once HR approves it.',
    );
  });

  it('says why when it falls back to annual leave', () => {
    expect(
      deductionMessage({
        ...base,
        halfDay: true,
        charged: { leaveTypeName: 'Annual Leave' },
        passedOver: ['Casual Leave'],
      }),
    ).toMatch(
      /^You do not have sufficient Casual Leave balance\. This half-day leave will be deducted from Annual Leave/,
    );
  });

  it('says it cannot be approved when nothing pays', () => {
    expect(
      deductionMessage({ ...base, halfDay: true, charged: null, passedOver: base.allFunders }),
    ).toContain('cannot be approved');
  });

  it('describes a full day against the requested type', () => {
    expect(
      deductionMessage({
        ...base,
        requestedTypeName: 'Annual Leave',
        requestedDays: 2,
        halfDay: false,
        charged: { leaveTypeName: 'Annual Leave' },
        passedOver: [],
      }),
    ).toContain('Annual Leave balance will be reduced by 2 days');
  });
});

describe('capacityConflicts', () => {
  it('finds an approved team-mate on the same date', () => {
    expect(
      capacityConflicts({ userId: 'b', slots: [full('2026-10-25')] }, [
        { requestId: 'r-a', userId: 'a', slots: [full('2026-10-25')] },
      ]),
    ).toEqual([{ requestId: 'r-a', userId: 'a', dates: ['2026-10-25'] }]);
  });

  it('applies to half days, and lets opposite halves through', () => {
    const approved = [{ requestId: 'r-a', userId: 'a', slots: [morning('2026-10-25')] }];

    expect(
      capacityConflicts({ userId: 'b', slots: [morning('2026-10-25')] }, approved),
    ).toHaveLength(1);
    expect(
      capacityConflicts({ userId: 'b', slots: [afternoon('2026-10-25')] }, approved),
    ).toHaveLength(0);
    expect(capacityConflicts({ userId: 'b', slots: [full('2026-10-25')] }, approved)).toHaveLength(
      1,
    );
  });

  it('catches a collision on one day of a multi-day request', () => {
    const conflicts = capacityConflicts(
      { userId: 'b', slots: ['2026-10-26', '2026-10-27', '2026-10-28'].map(full) },
      [{ requestId: 'r-a', userId: 'a', slots: [full('2026-10-28')] }],
    );

    expect(conflicts[0]?.dates).toEqual(['2026-10-28']);
  });

  it('ignores the employee’s own requests and other dates', () => {
    expect(
      capacityConflicts({ userId: 'a', slots: [full('2026-10-25')] }, [
        { requestId: 'r-a2', userId: 'a', slots: [full('2026-10-25')] },
        { requestId: 'r-c', userId: 'c', slots: [full('2026-10-26')] },
      ]),
    ).toEqual([]);
  });
});

describe('clusterConflicts', () => {
  const row = (
    requestId: string,
    userId: string,
    status: ConflictRow['status'],
    slot: DaySlot,
    teamId = 'dev',
  ): ConflictRow => ({ requestId, userId, teamId, status, slot });

  it('groups three requests from one team on one date', () => {
    const clusters = clusterConflicts([
      row('a', 'A', 'PENDING', full('2026-10-25')),
      row('b', 'B', 'PENDING', morning('2026-10-25')),
      row('c', 'C', 'APPROVED', full('2026-10-25')),
    ]);

    expect(clusters).toEqual([
      {
        teamId: 'dev',
        dates: ['2026-10-25'],
        activeRequestIds: ['a', 'b', 'c'],
        closedRequestIds: [],
        capacityExceeded: false,
      },
    ]);
  });

  it('does not group a lone request, or requests from different teams', () => {
    expect(
      clusterConflicts([
        row('a', 'A', 'PENDING', full('2026-10-25'), 'dev'),
        row('b', 'B', 'PENDING', full('2026-10-25'), 'sales'),
      ]),
    ).toEqual([]);
  });

  it('does not treat a morning and an afternoon half day as a conflict', () => {
    expect(
      clusterConflicts([
        row('a', 'A', 'APPROVED', morning('2026-10-25')),
        row('b', 'B', 'PENDING', afternoon('2026-10-25')),
      ]),
    ).toEqual([]);
  });

  it('ignores rejected and cancelled requests for the conflict but lists them', () => {
    const clusters = clusterConflicts([
      row('a', 'A', 'APPROVED', full('2026-10-25')),
      row('b', 'B', 'REJECTED', full('2026-10-25')),
    ]);

    expect(clusters).toEqual([]);

    const withThird = clusterConflicts([
      row('a', 'A', 'APPROVED', full('2026-10-25')),
      row('b', 'B', 'REJECTED', full('2026-10-25')),
      row('c', 'C', 'PENDING', full('2026-10-25')),
    ]);

    expect(withThird[0]?.closedRequestIds).toEqual(['b']);
    expect(withThird[0]?.activeRequestIds).toEqual(['a', 'c']);
  });

  it('merges consecutive dates holding the same requests into one range', () => {
    const days = ['2026-10-26', '2026-10-27', '2026-10-28'];
    const clusters = clusterConflicts([
      ...days.map((date) => row('a', 'A', 'PENDING', full(date))),
      ...days.map((date) => row('b', 'B', 'PENDING', full(date))),
    ]);

    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.dates).toEqual(days);
  });

  it('splits a range where a third request joins on one day', () => {
    const days = ['2026-10-26', '2026-10-27', '2026-10-28'];
    const clusters = clusterConflicts([
      ...days.map((date) => row('a', 'A', 'PENDING', full(date))),
      ...days.map((date) => row('b', 'B', 'PENDING', full(date))),
      row('c', 'C', 'PENDING', full('2026-10-27')),
    ]);

    expect(clusters.map((cluster) => [cluster.dates, cluster.activeRequestIds])).toEqual([
      [['2026-10-26'], ['a', 'b']],
      [['2026-10-27'], ['a', 'b', 'c']],
      [['2026-10-28'], ['a', 'b']],
    ]);
  });

  it('flags two approved requests overlapping as over capacity', () => {
    const [cluster] = clusterConflicts([
      row('a', 'A', 'APPROVED', full('2026-10-25')),
      row('b', 'B', 'APPROVED', full('2026-10-25')),
    ]);

    expect(cluster?.capacityExceeded).toBe(true);
  });
});

describe('bulkRejectRefusal', () => {
  const retained: BulkRejectCandidate = {
    requestId: 'keep',
    userId: 'A',
    teamId: 'dev',
    status: 'APPROVED',
    lockState: 'OPEN',
    slots: [full('2026-10-25')],
  };
  const pending = (overrides: Partial<BulkRejectCandidate> = {}): BulkRejectCandidate => ({
    requestId: 'other',
    userId: 'B',
    teamId: 'dev',
    status: 'PENDING',
    lockState: 'OPEN',
    slots: [full('2026-10-25')],
    ...overrides,
  });

  it('allows a pending, overlapping request from the same team', () => {
    expect(bulkRejectRefusal(retained, pending())).toBeNull();
    expect(bulkRejectRefusal(retained, pending({ lockState: 'IN_PROGRESS' }))).toBeNull();
  });

  it('never rejects an approved request', () => {
    expect(bulkRejectRefusal(retained, pending({ status: 'APPROVED' }))).toMatch(
      /no longer pending/,
    );
  });

  it('never rejects a request from another team', () => {
    expect(bulkRejectRefusal(retained, pending({ teamId: 'sales' }))).toMatch(/same team/);
    expect(bulkRejectRefusal(retained, pending({ teamId: null }))).toMatch(/same team/);
  });

  it('never rejects a request on other dates', () => {
    expect(bulkRejectRefusal(retained, pending({ slots: [full('2026-10-26')] }))).toMatch(
      /does not overlap/,
    );
  });

  it('never touches historical requests', () => {
    expect(bulkRejectRefusal(retained, pending({ lockState: 'HISTORICAL' }))).toMatch(/past/);
  });

  it('never rejects the retained request itself or the same employee', () => {
    expect(bulkRejectRefusal(retained, pending({ requestId: 'keep' }))).toMatch(/cannot also/);
    expect(bulkRejectRefusal(retained, pending({ userId: 'A' }))).toMatch(/same employee/);
  });
});
