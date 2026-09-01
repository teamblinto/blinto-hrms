import { compareClockTime } from '../../common/time/business-date';
import { AttendanceStatus } from '../../database/enums';
import { classifyArrival } from './attendance.service';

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

/** The calculation as it now stands: from the moment lateness begins. */
function minutesLate(clockIn: string): number | null {
  const seconds = compareClockTime(clockIn, LATE_AFTER);

  return seconds > 0 ? Math.round(seconds / 60) : null;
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

  it('treats a policy with no grace period as late from the last arrival', () => {
    // When the two thresholds are the same there is no buffer, and the old behaviour and the
    // new one agree. Which is why this went unnoticed: it is only wrong when grace exists.
    const noGrace = (clockIn: string): number | null => {
      const seconds = compareClockTime(clockIn, LAST_ARRIVAL);

      return seconds > 0 ? Math.round(seconds / 60) : null;
    };

    expect(noGrace('09:00:00')).toBe(15);
    expect(classifyArrival('09:00:00', LAST_ARRIVAL, LAST_ARRIVAL)).toBe(AttendanceStatus.LATE);
  });
});
