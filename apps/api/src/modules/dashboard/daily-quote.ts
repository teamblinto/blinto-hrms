/**
 * Which quotation belongs to a given day.
 *
 * Derived from the date rather than stored, which is what makes it agree with itself: every
 * employee opening the dashboard on the same business date sees the same line, with no
 * "today's pick" row to write, no job to schedule, and no chance of two servers choosing
 * differently in the same minute. It also means the whole rotation is reproducible -- the
 * quotation for any past or future date can be worked out without having kept a record.
 *
 * Days since the Unix epoch, modulo the number of quotations. Consecutive days are therefore
 * consecutive entries, so the list is walked in order and repeats only once it has been
 * exhausted; with twenty quotations that is a cycle of twenty days.
 *
 * The date is a business date -- `YYYY-MM-DD` in the organisation's timezone -- so the line
 * changes at local midnight rather than at UTC midnight, which in Dhaka would be six in the
 * morning, halfway through people arriving.
 */
export function quoteIndexFor(date: string, count: number): number {
  if (count <= 0) {
    return -1;
  }

  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  const days = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);

  // `%` in JavaScript keeps the sign of the dividend, and dates before 1970 are negative.
  // Unreachable from a business date today, and one `+ count` is cheaper than the bug.
  return ((days % count) + count) % count;
}
