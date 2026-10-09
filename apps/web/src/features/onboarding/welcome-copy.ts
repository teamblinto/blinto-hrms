/**
 * The line under the welcome greeting, matched to how far along somebody is.
 *
 * A first day and a last step want different things said: a welcome when nothing is done
 * yet, encouragement in the middle, and a nudge over the line at the end.
 */
export function welcomeMessage(done: number, total: number): string {
  const remaining = Math.max(total - done, 0);

  if (total === 0 || remaining === 0) {
    return 'You have done it all. Welcome to the team, properly this time!';
  }

  if (remaining === 1) {
    return 'Almost there! Just one step left and you are all settled in.';
  }

  if (done === 0) {
    return 'Today marks the start of something great. We are so glad you are here, so let’s get you settled in.';
  }

  return `Great start! You are ${String(Math.round((done / total) * 100))}% of the way there. Keep the momentum going.`;
}

/** A few words for the first weeks. */
const DAILY_WORDS = [
  'Every expert was once a beginner. Ask every question you have.',
  'Great things in business are never done by one person. They are done by a team.',
  'The best way to get started is to quit talking and begin doing.',
  'Small steps every day add up to big results.',
  'Curiosity is your superpower in your first weeks. Use it.',
  'Coming together is a beginning; working together is success.',
  'You were chosen for a reason. Bring your ideas.',
] as const;

/** One of {@link DAILY_WORDS} a day, the same all day, so a reload does not reshuffle it. */
export function wordsForToday(now: Date): string {
  const dayNumber = Math.floor(now.getTime() / 86_400_000);

  return DAILY_WORDS[dayNumber % DAILY_WORDS.length] ?? DAILY_WORDS[0];
}
