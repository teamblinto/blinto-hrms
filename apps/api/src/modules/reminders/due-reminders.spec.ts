import { ReminderKind } from '../../database/enums';
import {
  CATCH_UP_MINUTES,
  formatClock,
  remindersDue,
  toMinutes,
  type DueRemindersInput,
} from './due-reminders';

/** Sunday to Thursday, which is this organisation's week: Friday and Saturday are the weekend. */
const WORKING_DAYS = [7, 1, 2, 3, 4];

const MONDAY = 1;
const FRIDAY = 5;

/** 08:30 to 17:30, with the default half-hour chase on each end. */
function at(clock: string, overrides: Partial<DueRemindersInput> = {}): DueRemindersInput {
  return {
    minutesNow: toMinutes(clock),
    weekday: MONDAY,
    workingDays: WORKING_DAYS,
    workStartTime: '08:30:00',
    workEndTime: '17:30:00',
    presence: 'NOT_STARTED',
    clockInGrace: 30,
    clockOutGrace: 30,
    ...overrides,
  };
}

describe('what to remind somebody of', () => {
  it('says nothing at all through most of the day', () => {
    // The ordinary answer, and worth pinning: this runs every minute against everybody, so
    // anything that fires loosely becomes several messages a day per person.
    expect(remindersDue(at('11:00'))).toEqual([]);
    expect(remindersDue(at('14:20', { presence: 'CLOCKED_IN' }))).toEqual([]);
  });

  it('tells somebody whose shift is starting and who has not clocked in', () => {
    expect(remindersDue(at('08:30'))).toEqual([ReminderKind.SHIFT_START]);
  });

  it('says nothing at the shift start to somebody who clocked in early', () => {
    /*
     * The reported bug. Somebody at their desk since ten past eight was told at half past
     * that their shift was starting and to clock in -- twenty minutes after they had.
     *
     * A reminder to do something already done is not a reminder. It is also the message that
     * teaches people the channel is noise, and then they mute it and miss the one that
     * mattered. `CLOCKED_OUT` counts too: they clocked in at some point today, which is what
     * the message would be asking for.
     */
    expect(remindersDue(at('08:30', { presence: 'CLOCKED_IN' }))).toEqual([]);
    expect(remindersDue(at('08:30', { presence: 'CLOCKED_OUT' }))).toEqual([]);

    // And still nothing when the pass catches up a minute or two later.
    expect(remindersDue(at('08:33', { presence: 'CLOCKED_IN' }))).toEqual([]);
  });

  it('chases somebody who has not clocked in, once the grace has passed', () => {
    expect(remindersDue(at('09:00'))).toEqual([ReminderKind.MISSING_CLOCK_IN]);
  });

  it('does not chase somebody who has already clocked in', () => {
    /*
     * The reminder that would do the most damage if it were wrong.
     *
     * Being told you have not clocked in when you are at your desk and did is the message
     * that makes a person mute the bot -- and then they miss the one that mattered. The
     * grace period exists precisely so that the clock-in can arrive during it.
     */
    expect(remindersDue(at('09:00', { presence: 'CLOCKED_IN' }))).toEqual([]);
    expect(remindersDue(at('09:00', { presence: 'CLOCKED_OUT' }))).toEqual([]);
  });

  it('reminds only the people still clocked in to clock out', () => {
    /*
     * The mirror of the morning, and the other half of what was reported: somebody who
     * clocked out at half four is not told at half five to clock out.
     *
     * Somebody who never came in has nothing to clock out of either. Both would be a message
     * about a day that is not theirs.
     */
    expect(remindersDue(at('17:30', { presence: 'CLOCKED_IN' }))).toEqual([ReminderKind.SHIFT_END]);
    expect(remindersDue(at('17:30', { presence: 'NOT_STARTED' }))).toEqual([]);
    expect(remindersDue(at('17:30', { presence: 'CLOCKED_OUT' }))).toEqual([]);

    // Nor chased half an hour later, for the same reason.
    expect(remindersDue(at('18:00', { presence: 'CLOCKED_OUT' }))).toEqual([]);
  });

  it('chases a session still open after the shift ended', () => {
    expect(remindersDue(at('18:00', { presence: 'CLOCKED_IN' }))).toEqual([
      ReminderKind.MISSING_CLOCK_OUT,
    ]);
  });

  it('follows the grace periods HR has set rather than a fixed thirty minutes', () => {
    // The setting is a judgement about the office -- how long a commute varies by -- and not
    // about the software, which is why it is stored and why this reads it.
    expect(remindersDue(at('08:45', { clockInGrace: 15 }))).toEqual([
      ReminderKind.MISSING_CLOCK_IN,
    ]);
    expect(remindersDue(at('08:45', { clockInGrace: 60 }))).toEqual([]);
    expect(remindersDue(at('09:30', { clockInGrace: 60 }))).toEqual([
      ReminderKind.MISSING_CLOCK_IN,
    ]);
  });
});

describe('days nobody should be messaged on', () => {
  it('stays silent on a day this person does not work', () => {
    /*
     * Friday, under a Sunday-to-Thursday week.
     *
     * Read from the employee's own policy rather than from a weekend constant: the working
     * week is configurable, and a second opinion about which days are the weekend is exactly
     * what would message the whole office on their day off.
     */
    expect(remindersDue(at('08:30', { weekday: FRIDAY }))).toEqual([]);
    expect(remindersDue(at('09:00', { weekday: FRIDAY }))).toEqual([]);
  });

  it('stays silent for somebody on approved leave', () => {
    expect(remindersDue(at('08:30', { presence: 'ON_LEAVE' }))).toEqual([]);
    expect(remindersDue(at('09:00', { presence: 'ON_LEAVE' }))).toEqual([]);
  });

  it('still reminds somebody on leave who came in anyway', () => {
    // They clocked in, so they are at work whatever the leave record says -- and a session
    // left open is a day that gets closed automatically and lands in HR's review queue.
    expect(remindersDue(at('18:00', { presence: 'CLOCKED_IN' }))).toEqual([
      ReminderKind.MISSING_CLOCK_OUT,
    ]);
  });
});

describe('catching up on a minute that was missed', () => {
  it('still fires shortly after the moment passed', () => {
    /*
     * The scheduler runs every minute, and a minute can be missed: a restart, a deploy, a
     * slow query, a host that suspends. Matching the current minute exactly would drop the
     * day's reminders when that happens, invisibly -- nobody notices a message that never
     * came.
     */
    expect(remindersDue(at('08:33'))).toEqual([ReminderKind.SHIFT_START]);
    expect(remindersDue(at('09:04'))).toEqual([ReminderKind.MISSING_CLOCK_IN]);
  });

  it('gives up once the reminder would be wrong rather than late', () => {
    // Past the window, "your shift is starting" is no longer true, and a channel that says
    // untrue things about somebody's own morning is one they stop reading.
    const justPast = 8 * 60 + 30 + CATCH_UP_MINUTES + 1;

    expect(remindersDue(at('08:30', { minutesNow: justPast }))).toEqual([]);
  });

  it('never fires early', () => {
    expect(remindersDue(at('08:29'))).toEqual([]);
    expect(remindersDue(at('08:59'))).toEqual([]);
  });

  it('does not wrap a late shift past midnight into the next day', () => {
    /*
     * A shift ending at 23:45 with a half-hour chase would land at 00:15 -- on the next
     * business date, judged against a day whose presence has not been computed, and claiming
     * a delivery row belonging to another date. Skipping is the honest answer until the model
     * has night shifts in it.
     */
    const overnight = at('00:15', { presence: 'CLOCKED_IN', workEndTime: '23:45:00' });

    expect(remindersDue({ ...overnight, minutesNow: toMinutes('00:15') })).toEqual([]);
  });
});

describe('the shift times as somebody reads them', () => {
  it('writes a clock time the way the rest of the product does', () => {
    // The web app writes "8:30 am"; a reminder saying "08:30:00" would be the only place in
    // the product that talks like a database.
    expect(formatClock('08:30:00')).toBe('8:30 am');
    expect(formatClock('17:30:00')).toBe('5:30 pm');
    expect(formatClock('12:00:00')).toBe('12:00 pm');
    expect(formatClock('00:15:00')).toBe('12:15 am');
  });
});
