import { BadRequestException, ConflictException } from '@nestjs/common';

import {
  assertCoherentDay,
  type AttendancePolicyInput,
  planPolicyChange,
} from './configuration.service';

describe('scheduling a policy change', () => {
  const TODAY = '2026-09-07';
  const inForce = { version: 3, effectiveFrom: '2026-09-01' };

  it('appends a version, keeping the one in force attached to the days it judged', () => {
    expect(planPolicyChange(inForce, '2026-09-08', TODAY)).toEqual({
      mode: 'NEW_VERSION',
      version: 4,
    });
  });

  it('lets a change start today, which is what makes it apply today', () => {
    /*
     * The reported bug behind this. A shift end typed into Settings did not become the time
     * the reminders used, because every change was pushed to a later date and the screen
     * then showed the future version as though it were current.
     *
     * Safe to allow: attendance records point at the version they were judged against, so
     * this morning's arrivals keep theirs.
     */
    expect(planPolicyChange(inForce, TODAY, TODAY)).toEqual({
      mode: 'NEW_VERSION',
      version: 4,
    });
  });

  it('rewrites a change that has not started yet, rather than queueing another behind it', () => {
    /*
     * Nothing has been judged against a version that has not started, so there is no history
     * to protect -- and refusing was a trap: the rule below wants a date after the latest
     * version's, so somebody who scheduled the wrong shift for tomorrow could not correct it
     * for tomorrow. They would have had to wait for their own mistake to take effect.
     */
    const pending = { version: 4, effectiveFrom: '2026-09-08' };

    expect(planPolicyChange(pending, '2026-09-08', TODAY)).toEqual({
      mode: 'REPLACE_PENDING',
      version: 4,
    });
    // Including moving it to a different date, or bringing it forward to today.
    expect(planPolicyChange(pending, '2026-09-20', TODAY).mode).toBe('REPLACE_PENDING');
    expect(planPolicyChange(pending, TODAY, TODAY).mode).toBe('REPLACE_PENDING');
  });

  it('refuses a date in the past, which could not do what it appears to', () => {
    // Those days were classified against the version in force at the time and every record
    // points at it, so a backdated change would quietly do nothing at all.
    expect(() => planPolicyChange(inForce, '2026-09-06', TODAY)).toThrow(ConflictException);
    expect(() => planPolicyChange(inForce, '2026-09-06', TODAY)).toThrow(
      /cannot start in the past/,
    );
  });

  it('refuses a date the version in force already covers', () => {
    // Two versions starting on the same day is not a policy anybody could read, and the one
    // in force has records pointing at it, so it cannot be rewritten either.
    expect(() => planPolicyChange({ version: 3, effectiveFrom: TODAY }, TODAY, TODAY)).toThrow(
      /must start after the current one/,
    );
  });

  it('numbers the first version 1 on a policy that has none', () => {
    expect(planPolicyChange(null, TODAY, TODAY)).toEqual({ mode: 'NEW_VERSION', version: 1 });
  });
});

/** A valid nine-to-six day, which each test then breaks in exactly one way. */
function policy(overrides: Partial<AttendancePolicyInput> = {}): AttendancePolicyInput {
  return {
    workStartTime: '09:00',
    workEndTime: '18:00',
    onTimeUntil: '09:00',
    bufferUntil: '09:15',
    workingDays: [1, 2, 3, 4, 5],
    breaks: [],
    effectiveFrom: '2026-09-01',
    ...overrides,
  };
}

describe('attendance policy coherence', () => {
  it('accepts an ordinary day', () => {
    expect(() => assertCoherentDay(policy())).not.toThrow();
  });

  it('rejects a shift that ends before it starts', () => {
    expect(() => assertCoherentDay(policy({ workEndTime: '08:00' }))).toThrow(BadRequestException);
  });

  it('rejects a grace period that ends before the on-time cutoff', () => {
    // Each field is a valid clock time, so only a cross-field check catches this.
    expect(() => assertCoherentDay(policy({ onTimeUntil: '09:30', bufferUntil: '09:05' }))).toThrow(
      /grace period must end at or after/,
    );
  });

  it('allows a grace period equal to the on-time cutoff, meaning no grace at all', () => {
    // A zero-length grace period is a real choice: late from the first minute.
    expect(() => assertCoherentDay(policy({ bufferUntil: '09:00' }))).not.toThrow();
  });

  it('rejects a grace period running to the end of the shift, which nobody could be late for', () => {
    expect(() => assertCoherentDay(policy({ bufferUntil: '18:00' }))).toThrow(
      /must end before the shift does/,
    );
  });

  it('compares times by clock position rather than as text', () => {
    // `'9:00' < '10:00'` is false as a string comparison, so an unpadded shift start would
    // pass a naive check and then classify the whole day wrongly.
    expect(() =>
      assertCoherentDay(
        policy({ workStartTime: '9:00', workEndTime: '10:00', bufferUntil: '9:15' }),
      ),
    ).not.toThrow();
  });

  it('rejects a break outside the working day', () => {
    expect(() =>
      assertCoherentDay(
        policy({ breaks: [{ name: 'Lunch', startTime: '19:00', endTime: '20:00' }] }),
      ),
    ).toThrow(/Lunch falls outside the working day/);
  });

  it('rejects a break that ends before it starts', () => {
    expect(() =>
      assertCoherentDay(
        policy({ breaks: [{ name: 'Lunch', startTime: '14:00', endTime: '13:00' }] }),
      ),
    ).toThrow(/Lunch must end after it starts/);
  });

  it('allows a slot nested inside another, which is a real arrangement', () => {
    // A prayer break during the lunch hour. Rejecting it would tell HR the schedule they
    // actually run is invalid, so overlap is permitted on purpose.
    expect(() =>
      assertCoherentDay(
        policy({
          breaks: [
            { name: 'Lunch', startTime: '13:00', endTime: '14:00' },
            { name: 'Prayer break', startTime: '13:15', endTime: '13:30' },
          ],
        }),
      ),
    ).not.toThrow();
  });

  it('accepts slots that touch end to end', () => {
    expect(() =>
      assertCoherentDay(
        policy({
          breaks: [
            { name: 'Lunch', startTime: '13:00', endTime: '14:00' },
            { name: 'Tea', startTime: '14:00', endTime: '14:15' },
          ],
        }),
      ),
    ).not.toThrow();
  });

  it('accepts a full break schedule inside the shift', () => {
    expect(() =>
      assertCoherentDay(
        policy({
          breaks: [
            { name: 'Breakfast', startTime: '09:30', endTime: '09:50' },
            { name: 'Lunch', startTime: '13:00', endTime: '14:00' },
            { name: 'Tea break', startTime: '16:00', endTime: '16:15' },
          ],
        }),
      ),
    ).not.toThrow();
  });
});
