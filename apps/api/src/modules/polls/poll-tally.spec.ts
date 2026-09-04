import { tallyPoll, type PollTallyOption } from './poll-tally';

/** Options in the order they were written, which is the order they are shown. */
function options(...votes: number[]): PollTallyOption[] {
  return votes.map((count, index) => ({
    id: `option-${String(index + 1)}`,
    label: `Option ${String(index + 1)}`,
    displayOrder: index + 1,
    votes: count,
  }));
}

function shares(...votes: number[]): number[] {
  return tallyPoll(options(...votes)).options.map((option) => option.share);
}

describe('an untouched poll', () => {
  it('reports zero for every option rather than an even split', () => {
    /*
     * A poll nobody has voted in has measured nothing. Four options at 25% would report a
     * result that was never given, and it would look identical to a genuine four-way tie.
     */
    const tally = tallyPoll(options(0, 0, 0, 0));

    expect(tally.totalVotes).toBe(0);
    expect(tally.options.map((option) => option.share)).toEqual([0, 0, 0, 0]);
  });
});

describe('percentages', () => {
  it('are whole numbers of the votes cast', () => {
    const tally = tallyPoll(options(3, 1));

    expect(tally.totalVotes).toBe(4);
    expect(tally.options.map((option) => option.share)).toEqual([75, 25]);
  });

  it('sum to exactly 100 where independent rounding would lose a point', () => {
    /*
     * The case that makes a result look broken. A third each is 33.333%, which rounds down
     * to 33 three times over and reports a poll where 1% of the votes went missing.
     */
    expect(shares(1, 1, 1)).toEqual([34, 33, 33]);
    expect(shares(1, 1, 1).reduce((total, share) => total + share, 0)).toBe(100);
  });

  it('sum to exactly 100 across every distribution of a handful of votes', () => {
    // Stated as a sweep rather than a case, because "the numbers on screen add up" is the
    // one property a reader checks without being asked to.
    for (let first = 0; first <= 6; first += 1) {
      for (let second = 0; second <= 6; second += 1) {
        for (let third = 0; third <= 6; third += 1) {
          const cast = first + second + third;
          const total = shares(first, second, third).reduce((sum, share) => sum + share, 0);

          expect(total).toBe(cast === 0 ? 0 : 100);
        }
      }
    }
  });

  it('give the leftover point to the option closest to rounding up', () => {
    // Two thirds and one third: 66.67 and 33.33. The floors are 66 and 33, and the spare
    // point belongs to the option that lost the most to rounding.
    expect(shares(2, 1)).toEqual([67, 33]);
  });

  it('break an equal remainder in favour of the larger vote count', () => {
    /*
     * One, three and four of eight: 12.5%, 37.5% and 50%. The first two lose exactly half a
     * point each, so something has to choose between them, and the option more people
     * actually picked is the defensible answer.
     */
    expect(shares(1, 3, 4)).toEqual([12, 38, 50]);
  });

  it('do not depend on the order the counts arrive in', () => {
    /*
     * The tie-break falls back to display order, not to array position. A percentage that
     * moved a point between two equal options because a query returned them the other way
     * round would be impossible to explain to whoever noticed.
     */
    const forwards = tallyPoll(options(1, 1, 1));
    const backwards = tallyPoll([...options(1, 1, 1)].reverse());

    expect(backwards.options.map((option) => option.share)).toEqual(
      forwards.options.map((option) => option.share),
    );
    expect(backwards.options.map((option) => option.id)).toEqual([
      'option-1',
      'option-2',
      'option-3',
    ]);
  });
});

describe('option order', () => {
  it('follows how the poll was written, never the results', () => {
    /*
     * An option list that reshuffled as votes came in would make the leading answer the
     * easiest one to click, and the poll would end up measuring its own display order.
     */
    const tally = tallyPoll([
      { id: 'b', label: 'Second', displayOrder: 2, votes: 9 },
      { id: 'a', label: 'First', displayOrder: 1, votes: 1 },
    ]);

    expect(tally.options.map((option) => option.id)).toEqual(['a', 'b']);
    expect(tally.options.map((option) => option.share)).toEqual([10, 90]);
  });

  it('keeps an option nobody chose, at zero', () => {
    // Dropping it would misreport the question: "nobody wanted this" is a result.
    const tally = tallyPoll(options(5, 0));

    expect(tally.options.map((option) => option.share)).toEqual([100, 0]);
    expect(tally.options).toHaveLength(2);
  });
});
