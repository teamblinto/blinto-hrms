import { CATCH_UP_MINUTES, toMinutes } from './due-reminders';
import { isLeaveDigestDue, leaveDigestText, type LeaveToday } from './leave-digest';

function away(employeeName: string, leaveTypeName: string, dayFraction = 1): LeaveToday {
  return { employeeName, leaveTypeName, dayFraction };
}

describe('when the summary goes out', () => {
  const at = (clock: string): boolean =>
    isLeaveDigestDue({ minutesNow: toMinutes(clock), workStartTime: '08:30:00' });

  it('fires at the shift start', () => {
    // The moment "who is in today" is actually being asked, and read from the same policy
    // every reminder is -- so moving the shift moves the summary with it.
    expect(at('08:30')).toBe(true);
  });

  it('never fires before it', () => {
    expect(at('08:29')).toBe(false);
    expect(at('00:00')).toBe(false);
  });

  it('catches up on a minute the scheduler missed', () => {
    // A restart, a deploy, a slow query. Matching the current minute exactly would drop the
    // day's summary when one is missed, and nobody notices a message that never came.
    expect(at('08:33')).toBe(true);
  });

  it('gives up rather than arriving in the afternoon', () => {
    /*
     * Past the window the summary is no longer news: the group has spent the morning working
     * out who is missing, and a list arriving at two o'clock only teaches them to ignore the
     * channel.
     */
    const justPast = 8 * 60 + 30 + CATCH_UP_MINUTES + 1;

    expect(isLeaveDigestDue({ minutesNow: justPast, workStartTime: '08:30:00' })).toBe(false);
    expect(at('14:00')).toBe(false);
  });
});

describe('the message', () => {
  it('is one message, numbered, listing everybody away', () => {
    /*
     * One message rather than one per person, which is the whole point of a digest: three
     * notifications for three colleagues is three interruptions saying one thing.
     */
    const text = leaveDigestText(
      [away('Munna Rahman', 'Annual Leave'), away('Imran Hossain', 'Sick Leave')],
      'Tue, 8 Sep',
    );

    expect(text).toContain('On leave today (2)');
    expect(text).toContain('Tue, 8 Sep');
    // Sorted by name, so the same day always reads the same way rather than following
    // whatever order the database happened to return.
    expect(text.indexOf('Imran Hossain')).toBeLessThan(text.indexOf('Munna Rahman'));
    expect(text).toContain('1. <b>Imran Hossain</b> — Sick Leave');
    expect(text).toContain('2. <b>Munna Rahman</b> — Annual Leave');
    expect(text.split('\n')).toHaveLength(3);
  });

  it('does not count one person as a group', () => {
    // "(1)" beside a single name is a count nobody needed.
    expect(leaveDigestText([away('Munna Rahman', 'Annual Leave')], 'Tue, 8 Sep')).toContain(
      'On leave today</b>',
    );
  });

  it('marks a half day', () => {
    /*
     * Somebody away for the afternoon is available in the morning, and a group told only that
     * they are "on leave" would stop trying to reach them all day.
     */
    expect(leaveDigestText([away('Munna Rahman', 'Annual Leave', 0.5)], 'Tue, 8 Sep')).toContain(
      '<i>(half day)</i>',
    );
  });

  it('escapes a name, because the message is parsed as HTML', () => {
    // One malformed message is a message that does not arrive at all.
    expect(leaveDigestText([away('A & B <script>', 'Annual Leave')], 'Tue, 8 Sep')).toContain(
      'A &amp; B &lt;script&gt;',
    );
  });

  it('says nothing about attendance', () => {
    /*
     * The segregation the two feeds exist for, asserted rather than assumed. This message
     * goes to the leave group; clock-ins go to the attendance group, and neither channel
     * should ever carry the other's content.
     */
    const text = leaveDigestText([away('Munna Rahman', 'Annual Leave')], 'Tue, 8 Sep');

    expect(text).not.toMatch(/clocked (in|out)/i);
    expect(text).not.toMatch(/late/i);
  });
});
