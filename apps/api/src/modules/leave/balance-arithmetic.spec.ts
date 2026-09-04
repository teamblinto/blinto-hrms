import { composeBalance, type BalanceInput } from './balance-arithmetic';

/** A granted type with fifteen days a year and nothing taken. */
function balance(overrides: Partial<BalanceInput> = {}): BalanceInput {
  return {
    defaultDays: 15,
    probationDefaultDays: null,
    qualifying: false,
    storedAllocated: null,
    carriedForward: 0,
    accrues: false,
    approvedDays: 0,
    pendingDays: 0,
    openingUsed: 0,
    adjustments: 0,
    ...overrides,
  };
}

describe('leave taken before this system existed', () => {
  it('counts as taken, and reduces what is left', () => {
    /*
     * The case this exists for: an organisation adopting the software in September, whose
     * staff have taken leave between January and then that no request here describes.
     *
     * Counted as taken rather than deducted from the allocation, because that is what it is
     * -- days off that happened. So the card reads "15 days, 5 taken, 10 left" and agrees
     * with the employee's own memory of the year, which an invisible deduction from the
     * entitlement would not.
     */
    const figures = composeBalance(balance({ openingUsed: 5 }));

    expect(figures.allocated).toBe(15);
    expect(figures.used).toBe(5);
    expect(figures.openingUsed).toBe(5);
    expect(figures.remaining).toBe(10);
  });

  it('adds to the days taken through the system, rather than replacing them', () => {
    // Five before, two since. Eight left of fifteen, and the breakdown can say where each
    // half came from -- which is what an employee questioning the figure needs.
    const figures = composeBalance(balance({ openingUsed: 5, approvedDays: 2 }));

    expect(figures.used).toBe(7);
    expect(figures.remaining).toBe(8);
  });

  it('leaves a pending request out of it', () => {
    // A request that may yet be refused must not read as though it had been taken.
    const figures = composeBalance(balance({ openingUsed: 3, pendingDays: 4 }));

    expect(figures.used).toBe(3);
    expect(figures.reserved).toBe(4);
    expect(figures.remaining).toBe(12);
  });

  it('is counted on an earned type too, where the allocation is credited rather than granted', () => {
    // Annual leave is earned, so the allocation comes from the accrual and not from a
    // default -- but days already taken are still days taken.
    const figures = composeBalance(
      balance({ accrues: true, storedAllocated: 6, openingUsed: 2, approvedDays: 1 }),
    );

    expect(figures.allocated).toBe(6);
    expect(figures.used).toBe(3);
    expect(figures.remaining).toBe(3);
  });
});

describe('the allowance for somebody still serving a qualifying period', () => {
  it('gives a probationer the reduced figure', () => {
    // Sick leave: three days on probation or an internship, the full allowance once
    // confirmed. Both numbers are the organisation's to set.
    const figures = composeBalance(
      balance({ defaultDays: 10, probationDefaultDays: 3, qualifying: true }),
    );

    expect(figures.allocated).toBe(3);
    expect(figures.remaining).toBe(3);
  });

  it('gives a confirmed employee the full figure', () => {
    const figures = composeBalance(
      balance({ defaultDays: 10, probationDefaultDays: 3, qualifying: false }),
    );

    expect(figures.allocated).toBe(10);
  });

  it('ignores the distinction on a type that makes none', () => {
    // Null is not zero: it means the type has one allowance for everybody, and reading it as
    // zero would leave every probationer with nothing on every other leave type.
    const figures = composeBalance(
      balance({ defaultDays: 10, probationDefaultDays: null, qualifying: true }),
    );

    expect(figures.allocated).toBe(10);
  });

  it('lets a figure written for this employee beat either default', () => {
    // Somebody set that number deliberately -- an adjustment, a carry-over, an accrual --
    // and a default must not silently override it.
    const figures = composeBalance(
      balance({
        defaultDays: 10,
        probationDefaultDays: 3,
        qualifying: true,
        storedAllocated: 7,
      }),
    );

    expect(figures.allocated).toBe(7);
  });
});

describe('an earned type has no flat grant', () => {
  it('starts at nothing rather than falling back to a default', () => {
    /*
     * The bug this pins down. Falling back to `defaultDays` handed everybody the same
     * entitlement the instant a balance was read, however long they had worked here -- so
     * somebody who joined in December held a full year of leave on their first day.
     */
    const figures = composeBalance(balance({ accrues: true, defaultDays: 15 }));

    expect(figures.allocated).toBe(0);
    expect(figures.remaining).toBe(0);
  });
});

describe('an adjustment', () => {
  it('changes the entitlement rather than the days taken', () => {
    // The distinction the opening figure exists alongside: an adjustment says "you are owed
    // two more days", where an opening figure says "you have already had five".
    const figures = composeBalance(balance({ adjustments: 2, openingUsed: 5 }));

    expect(figures.used).toBe(5);
    expect(figures.adjustments).toBe(2);
    expect(figures.remaining).toBe(12);
  });
});
