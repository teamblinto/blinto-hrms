import { ScoreAdjustmentLookup } from './score-adjustment-lookup.service';

interface Row {
  userId: string;
  scoreType: string;
  month: string;
  criterion: string;
  adjustedDeduction: number;
  /** Absent on rows saved before counts could be corrected. */
  adjustedCount?: number | null;
}

/** A repository that answers `find` the way Postgres would, from a list of rows. */
function lookupOver(rows: Row[]) {
  const find = vi.fn(
    ({ where }: { where: { scoreType: string; month: string; userId: { value: string[] } } }) =>
      Promise.resolve(
        rows.filter(
          (row) =>
            row.scoreType === where.scoreType &&
            row.month === where.month &&
            where.userId.value.includes(row.userId),
        ),
      ),
  );

  return { lookup: new ScoreAdjustmentLookup({ find } as never), find };
}

const ROWS: Row[] = [
  {
    userId: 'a',
    scoreType: 'ATTENDANCE',
    month: '2026-09',
    criterion: 'UNAUTHORIZED_ABSENCE',
    adjustedDeduction: 0,
  },
  {
    userId: 'a',
    scoreType: 'ATTENDANCE',
    month: '2026-10',
    criterion: 'EXCESS_LATE',
    adjustedDeduction: 0,
  },
  {
    userId: 'a',
    scoreType: 'LEAVE',
    month: '2026-09',
    criterion: 'UNAPPROVED_LEAVE',
    adjustedDeduction: 0,
  },
  {
    userId: 'b',
    scoreType: 'ATTENDANCE',
    month: '2026-09',
    criterion: 'EXCESS_LATE',
    adjustedDeduction: 10,
    adjustedCount: 1,
  },
];

describe('reading a month’s overrides', () => {
  it('returns only that score, that month, and those people', async () => {
    const { lookup } = lookupOver(ROWS);

    const september = await lookup.overridesForOne('ATTENDANCE', '2026-09', 'a');

    // Not October's adjustment for the same person, and not their leave adjustment.
    expect([...september.entries()]).toEqual([
      ['UNAUTHORIZED_ABSENCE', { deduction: 0, count: null }],
    ]);
  });

  it('keeps each person’s overrides to themselves', async () => {
    const { lookup } = lookupOver(ROWS);

    const both = await lookup.overridesFor('ATTENDANCE', '2026-09', ['a', 'b']);

    expect([...(both.get('a')?.entries() ?? [])]).toEqual([
      ['UNAUTHORIZED_ABSENCE', { deduction: 0, count: null }],
    ]);
    // A corrected count travels with the points.
    expect([...(both.get('b')?.entries() ?? [])]).toEqual([
      ['EXCESS_LATE', { deduction: 10, count: 1 }],
    ]);
  });

  it('is empty for a month nobody adjusted, and asks nothing for nobody', async () => {
    const { find, lookup } = lookupOver(ROWS);

    expect((await lookup.overridesForOne('ATTENDANCE', '2026-11', 'a')).size).toBe(0);
    expect((await lookup.overridesFor('LEAVE', '2026-09', [])).size).toBe(0);
    // The empty workforce short-circuits; only the November lookup reached the database.
    expect(find).toHaveBeenCalledTimes(1);
  });
});
