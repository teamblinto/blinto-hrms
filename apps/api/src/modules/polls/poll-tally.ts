/** One option and how many people chose it. */
export interface PollTallyOption {
  id: string;
  label: string;
  displayOrder: number;
  votes: number;
}

export interface PollTallyRow extends PollTallyOption {
  /** Whole-number percentage of the votes cast. */
  share: number;
}

export interface PollTally {
  options: PollTallyRow[];
  totalVotes: number;
}

/**
 * Turns vote counts into the percentages a poll actually reports.
 *
 * Pure and separated from the queries that feed it, because the percentage is the whole
 * output of the feature: it is the number people quote in meetings, and the only one they
 * can check against nothing but their own arithmetic.
 *
 * Whole numbers, distributed by largest remainder rather than rounded independently. Rounding
 * each share on its own is what produces the 99% and 101% totals that make a result look
 * broken -- three options with a third of the vote each round to 33% and visibly lose a
 * point. Here the floors are handed out first and the leftover points go to the options with
 * the largest fractions, so the shares of a poll with any votes at all sum to exactly 100.
 *
 * Ties in that leftover are broken by the larger vote count and then by display order, so the
 * same counts always produce the same percentages: a result that shifted a point between two
 * equal options depending on row order would be impossible to explain to the person who
 * noticed.
 *
 * With no votes every share is zero rather than an even split. An untouched poll has measured
 * nothing, and showing four options at 25% would report a result nobody gave.
 */
export function tallyPoll(options: readonly PollTallyOption[]): PollTally {
  const ordered = [...options].sort((left, right) => left.displayOrder - right.displayOrder);
  const totalVotes = ordered.reduce((total, option) => total + option.votes, 0);

  if (totalVotes === 0) {
    return { options: ordered.map((option) => ({ ...option, share: 0 })), totalVotes: 0 };
  }

  const exact = ordered.map((option, index) => {
    const share = (option.votes / totalVotes) * 100;

    return { index, floor: Math.floor(share), remainder: share - Math.floor(share) };
  });

  let leftover = 100 - exact.reduce((total, entry) => total + entry.floor, 0);

  // The points that rounding down left over, given to the closest-to-rounding-up first.
  const byClaim = [...exact].sort((left, right) => {
    if (right.remainder !== left.remainder) {
      return right.remainder - left.remainder;
    }

    const votes = (ordered[right.index]?.votes ?? 0) - (ordered[left.index]?.votes ?? 0);

    return votes !== 0 ? votes : left.index - right.index;
  });

  const extra = new Set<number>();

  for (const entry of byClaim) {
    if (leftover <= 0) {
      break;
    }

    extra.add(entry.index);
    leftover -= 1;
  }

  return {
    options: ordered.map((option, index) => ({
      ...option,
      share: (exact[index]?.floor ?? 0) + (extra.has(index) ? 1 : 0),
    })),
    totalVotes,
  };
}
