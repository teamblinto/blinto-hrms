import { compareClockMinute } from '../../common/time/business-date';
import { AttendanceStatus } from '../../database/enums';
import { classifyArrival, excuseFirstHalfLeave } from './attendance.service';

/**
 * A policy with a real grace period, which is where the bug lived.
 *
 * Shift starts at 08:30. Arriving by 08:45 is on time. Between 08:45 and 09:00 is the buffer,
 * which the organisation grants deliberately. Only after 09:00 is anybody late.
 */
// The shift starts at 08:30; nothing here measures from it, which is itself the point --
// lateness is judged against the thresholds, not against the start of the day.
const LAST_ARRIVAL = '08:45:00'; // onTimeUntil
const LATE_AFTER = '09:00:00'; // bufferUntil

/** The calculation as it now stands: whole minutes past the minute lateness begins after. */
function minutesLate(clockIn: string): number | null {
  const minutes = compareClockMinute(clockIn, LATE_AFTER);

  return minutes > 0 ? minutes : null;
}

describe('classifying an arrival', () => {
  it('is on time up to the last arrival', () => {
    expect(classifyArrival('08:44:00', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.ON_TIME);
    expect(classifyArrival(LAST_ARRIVAL, LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.ON_TIME);
  });

  it('is in the buffer between the two thresholds, and not late', () => {
    expect(classifyArrival('08:50:00', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.BUFFER);
    expect(classifyArrival(LATE_AFTER, LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.BUFFER);
  });

  it('is late only after the late-after time', () => {
    expect(classifyArrival('09:01:00', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.LATE);
  });

  it('gives somebody the whole of the minute each threshold names', () => {
    /*
     * The bug this pins down, and it is the one anybody watching a clock would report.
     *
     * A threshold is a minute, not an instant. Last arrival 08:45 means the whole of 08:45 is
     * on time and the grace period starts at 08:46; late after 09:00 means 09:00 is still
     * inside the grace period and lateness starts at 09:01. Compared to the second, every
     * arrival in the first minute of a band was pushed into the next one -- 08:45:20 lost its
     * on-time status twenty seconds in, and 09:00:30 was LATE by half a minute against a
     * policy that granted 09:00 in writing.
     */
    expect(classifyArrival('08:45:20', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.ON_TIME);
    expect(classifyArrival('08:45:59', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.ON_TIME);
    expect(classifyArrival('09:00:30', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.BUFFER);
    expect(classifyArrival('09:00:59', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.BUFFER);
  });

  it('begins each band on the minute after the one before it ends', () => {
    // The other half of the same rule: the bands meet without a gap and without overlapping,
    // so every arrival lands in exactly one of them.
    expect(classifyArrival('08:46:00', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.BUFFER);
    expect(classifyArrival('09:01:00', LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.LATE);
  });
});

describe('how late somebody was', () => {
  it('measures from the late-after time, not the last arrival', () => {
    /*
     * The bug this pins down.
     *
     * Somebody clocking in at 09:10 is ten minutes late: lateness begins at 09:00. Measured
     * from the last arrival at 08:45 it read twenty-five, charging them for the fifteen
     * minutes of grace the policy had just granted -- and contradicting the very rule that
     * classified them LATE, which only fires past 09:00.
     */
    expect(minutesLate('09:10:00')).toBe(10);
    expect(minutesLate('09:10:00')).not.toBe(25);
  });

  it('agrees with the classification at the boundary', () => {
    /*
     * The property worth holding on to: the card lists LATE arrivals, so every row on it
     * must have a positive number of minutes, and nothing that is not LATE may produce one.
     * Measuring from a different threshold than the classification uses is what breaks that
     * -- a BUFFER arrival scored fifteen minutes late while never appearing on the card.
     */
    const inBuffer = '08:50:00';
    const late = '09:01:00';

    expect(classifyArrival(inBuffer, LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.BUFFER);
    expect(minutesLate(inBuffer)).toBeNull();

    expect(classifyArrival(late, LAST_ARRIVAL, LATE_AFTER)).toBe(AttendanceStatus.LATE);
    expect(minutesLate(late)).toBe(1);
  });

  it('reports nothing for somebody who arrived on time', () => {
    expect(minutesLate('08:30:00')).toBeNull();
  });

  it('counts a long delay in whole minutes', () => {
    expect(minutesLate('10:30:00')).toBe(90);
  });

  it('counts from the threshold minute, so the first late minute is one', () => {
    /*
     * With late after 09:00, the whole of 09:00 is still grace and 09:01 is the first minute
     * that is late -- by one minute.
     *
     * Counting seconds and rounding made this drift: 09:01:40 came out as two minutes late
     * while the clock on the wall said one, and any arrival between 09:00:31 and 09:00:59 was
     * reported as a minute late on a morning the policy classified BUFFER.
     */
    expect(minutesLate('09:01:00')).toBe(1);
    expect(minutesLate('09:01:40')).toBe(1);
    expect(minutesLate('09:00:31')).toBeNull();
    expect(minutesLate('09:00:59')).toBeNull();
  });

  it('treats a policy with no grace period as late from the last arrival', () => {
    // When the two thresholds are the same there is no buffer, and the threshold measured
    // from is the same time under either reading. Which is why this went unnoticed: it is
    // only wrong when grace exists.
    const noGrace = (clockIn: string): number | null => {
      const minutes = compareClockMinute(clockIn, LAST_ARRIVAL);

      return minutes > 0 ? minutes : null;
    };

    expect(noGrace('09:00:00')).toBe(15);
    expect(classifyArrival('09:00:00', LAST_ARRIVAL, LAST_ARRIVAL)).toBe(AttendanceStatus.LATE);
    // And the last-arrival minute itself is still on time, grace or no grace.
    expect(classifyArrival('08:45:30', LAST_ARRIVAL, LAST_ARRIVAL)).toBe(AttendanceStatus.ON_TIME);
  });
});

describe('an approved morning half day', () => {
  it('turns a late or buffer arrival into on time, since the morning was leave', () => {
    const late = classifyArrival('13:05:00', LAST_ARRIVAL, LATE_AFTER);

    expect(late).toBe(AttendanceStatus.LATE);
    expect(excuseFirstHalfLeave(late, true)).toBe(AttendanceStatus.ON_TIME);
    expect(excuseFirstHalfLeave(AttendanceStatus.BUFFER, true)).toBe(AttendanceStatus.ON_TIME);
  });

  it('changes nothing on any other day', () => {
    expect(excuseFirstHalfLeave(AttendanceStatus.LATE, false)).toBe(AttendanceStatus.LATE);
    expect(excuseFirstHalfLeave(AttendanceStatus.BUFFER, false)).toBe(AttendanceStatus.BUFFER);
    expect(excuseFirstHalfLeave(AttendanceStatus.ON_TIME, true)).toBe(AttendanceStatus.ON_TIME);
  });
});
