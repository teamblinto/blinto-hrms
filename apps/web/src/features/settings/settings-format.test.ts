import { describe, expect, it } from 'vitest';

import { minuteAfter, sameMinute } from './settings-format';

describe('the minute after a threshold', () => {
  it('is where the next band begins, because a threshold includes its own minute', () => {
    // Last arrival 08:30 means 08:30 is on time, so grace starts at 08:31 -- not at 08:30,
    // which is how the bands used to be written and gave one minute to two of them.
    expect(minuteAfter('08:30')).toBe('08:31');
    expect(minuteAfter('08:45:00')).toBe('08:46');
  });

  it('rolls over the hour and the day rather than inventing a 24th hour', () => {
    expect(minuteAfter('08:59')).toBe('09:00');
    expect(minuteAfter('23:59')).toBe('00:00');
  });
});

describe('comparing two clock times', () => {
  it('ignores the seconds a policy stores and nobody set', () => {
    // Equal thresholds are a valid policy meaning no grace period at all, and it has to be
    // recognised through the seconds the API returns on one side and not the other.
    expect(sameMinute('09:30:00', '09:30')).toBe(true);
    expect(sameMinute('09:30:00', '09:45:00')).toBe(false);
  });
});
