import type { FindOperator } from 'typeorm';

import { LeaveRequestStatus } from '../../database/enums';
import { LeaveAnnouncementService } from './leave-announcement.service';

/**
 * Asia/Dhaka is UTC+6, and the seeded shift starts at 08:30, so 04:00Z is 10:00 local --
 * ninety minutes into the working day and comfortably inside the announce window.
 */
const MORNING = new Date('2026-09-15T04:00:00Z');
const BEFORE_SHIFT = new Date('2026-09-15T00:00:00Z');
const TODAY = '2026-09-15';

interface DayRow {
  leaveRequestId: string;
  leaveDate: string;
  dayFraction: string;
  status: LeaveRequestStatus;
  firstName: string;
  lastName: string;
  leaveTypeName: string;
}

function day(overrides: Partial<DayRow> = {}): DayRow {
  return {
    leaveRequestId: 'req-1',
    leaveDate: TODAY,
    dayFraction: '1',
    status: LeaveRequestStatus.APPROVED,
    firstName: 'Rafsan',
    lastName: 'Zahid',
    leaveTypeName: 'Annual Leave',
    ...overrides,
  };
}

/** The values an `In([...])` was built from. */
function valuesOf(operator: unknown): string[] {
  const value = (operator as FindOperator<string[]>).value;

  return Array.isArray(value) ? value : [];
}

function matches(where: Record<string, unknown>, row: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected && typeof expected === 'object' && 'value' in expected) {
      return valuesOf(expected).includes(row[key] as string);
    }

    return expected === row[key];
  });
}

interface Harness {
  service: LeaveAnnouncementService;
  sent: string[];
  announcements: { id: string; leaveRequestId: string; leaveDate: string; sentAt: Date | null }[];
  /** Fails every send, as a group the bot has been rate-limited out of would. */
  failNext: (permanent?: boolean) => void;
  disconnected: () => boolean;
}

function harnessFor(days: DayRow[]): Harness {
  const announcements: Harness['announcements'] = [];
  const sent: string[] = [];
  let failure: { permanent: boolean } | null = null;
  let disconnected = false;
  let nextId = 0;

  const announcementRepo = {
    find: ({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(announcements.filter((row) => matches(where, row))),
    update: (where: Record<string, unknown>, patch: Record<string, unknown>) => {
      for (const row of announcements.filter((candidate) => matches(where, candidate))) {
        Object.assign(row, patch);
      }

      return Promise.resolve({});
    },
    delete: (where: Record<string, unknown>) => {
      for (const row of announcements.filter((candidate) => matches(where, candidate))) {
        announcements.splice(announcements.indexOf(row), 1);
      }

      return Promise.resolve({});
    },
    // The unique key on (request, date), which is what decides who sends.
    createQueryBuilder: () => {
      let values: { leaveRequestId: string; leaveDate: string };

      const builder = {
        insert: () => builder,
        values: (next: typeof values) => {
          values = next;

          return builder;
        },
        orIgnore: () => builder,
        execute: () => {
          const clash = announcements.some(
            (row) =>
              row.leaveRequestId === values.leaveRequestId && row.leaveDate === values.leaveDate,
          );

          if (clash) {
            return Promise.resolve({ identifiers: [] });
          }

          const id = `ann-${String(++nextId)}`;
          announcements.push({ ...values, id, sentAt: null });

          return Promise.resolve({ identifiers: [{ id }] });
        },
      };

      return builder;
    },
  };

  const leaveDayRepo = {
    find: ({ where }: { where: Record<string, unknown> }) => {
      // Two questions are asked of this table: today's approved leave, and every day of the
      // requests that turned up in the first.
      if (typeof where.leaveDate === 'string') {
        return Promise.resolve(
          days
            .filter((row) => row.leaveDate === where.leaveDate && row.status === 'APPROVED')
            .map((row) => ({
              leaveRequestId: row.leaveRequestId,
              leaveDate: row.leaveDate,
              dayFraction: row.dayFraction,
              leaveRequest: {
                leaveType: { name: row.leaveTypeName },
                user: { firstName: row.firstName, lastName: row.lastName },
              },
            })),
        );
      }

      return Promise.resolve(
        days.filter((row) => valuesOf(where.leaveRequestId).includes(row.leaveRequestId)),
      );
    },
  };

  const service = new LeaveAnnouncementService(
    announcementRepo as never,
    leaveDayRepo as never,
    {
      get: () => Promise.resolve({ timezone: 'Asia/Dhaka', telegramLeaveGroupChatId: '-100123' }),
      timezone: () => Promise.resolve('Asia/Dhaka'),
    } as never,
    {
      isConfigured: () => Promise.resolve(true),
      send: (_chat: string, text: string) => {
        if (failure) {
          const result = { ok: false as const, permanent: failure.permanent, reason: 'refused' };
          failure = null;

          return Promise.resolve(result);
        }

        sent.push(text);

        return Promise.resolve({ ok: true as const, messageId: `m${String(sent.length)}` });
      },
    } as never,
    {
      disconnectLeaveGroup: () => {
        disconnected = true;

        return Promise.resolve();
      },
    } as never,
    { resolvePolicyVersion: () => Promise.resolve({ workStartTime: '08:30' }) } as never,
    { get: () => 'production' } as never,
  );

  return {
    service,
    sent,
    announcements,
    failNext: (permanent = false) => {
      failure = { permanent };
    },
    disconnected: () => disconnected,
  };
}

describe('announcing leave to the group', () => {
  it('names who is away today, with the span of their leave', async () => {
    const { service, sent } = harnessFor([
      day(),
      day({ leaveRequestId: 'req-1', leaveDate: '2026-09-16' }),
      day({ leaveRequestId: 'req-1', leaveDate: '2026-09-17' }),
    ]);

    expect(await service.run(MORNING)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Rafsan Zahid');
    expect(sent[0]).toContain('15–17 Sept');
    expect(sent[0]).toContain('day 1 of 3');
  });

  it('says nothing the second time, however often the pass runs', async () => {
    // The whole point of claiming a row per person per day: passes every two hours, and a
    // group told once.
    const { service, sent } = harnessFor([day()]);

    expect(await service.run(MORNING)).toBe(true);
    expect(await service.run(MORNING)).toBe(false);
    expect(await service.run(MORNING)).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('announces a three-day leave on each of its three days', async () => {
    const days = [
      day({ leaveDate: '2026-09-15' }),
      day({ leaveDate: '2026-09-16' }),
      day({ leaveDate: '2026-09-17' }),
    ];
    const { service, sent } = harnessFor(days);

    // 04:00Z is 10:00 in Dhaka on each of the three mornings.
    await service.run(new Date('2026-09-15T04:00:00Z'));
    await service.run(new Date('2026-09-16T04:00:00Z'));
    await service.run(new Date('2026-09-17T04:00:00Z'));

    expect(sent).toHaveLength(3);
    expect(sent[0]).toContain('day 1 of 3');
    expect(sent[1]).toContain('day 2 of 3');
    expect(sent[2]).toContain('day 3 of 3');
    // Every one of them carries the span, so the third is not read as a fresh absence.
    expect(sent.every((text) => text.includes('15–17 Sept'))).toBe(true);
  });

  it('announces leave approved after the first pass, which the old digest could not', async () => {
    /*
     * The bug, stated as a test. The summary this replaces claimed the whole calendar date,
     * so once the morning's message had gone, somebody approved for today at eleven was
     * never announced at all.
     */
    const days = [day()];
    const { service, sent } = harnessFor(days);

    expect(await service.run(MORNING)).toBe(true);

    days.push(day({ leaveRequestId: 'req-2', firstName: 'Abu', lastName: 'Sayem' }));

    expect(await service.run(new Date('2026-09-15T06:00:00Z'))).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('Abu Sayem');
    // And the second message is about the newcomer alone.
    expect(sent[1]).not.toContain('Rafsan Zahid');
  });

  it('gives the day back when a send fails, so the next pass retries it', async () => {
    // Claiming before sending is what stops a double send; the cost is a claim whose send
    // then failed, which would be a day announced to nobody and remembered as done.
    const { service, sent, announcements, failNext, disconnected } = harnessFor([day()]);

    failNext();

    expect(await service.run(MORNING)).toBe(false);
    expect(announcements).toHaveLength(0);
    expect(disconnected()).toBe(false);

    expect(await service.run(MORNING)).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it('disconnects the group rather than refusing into it every two hours', async () => {
    const { service, announcements, failNext, disconnected } = harnessFor([day()]);

    failNext(true);

    expect(await service.run(MORNING)).toBe(false);
    expect(disconnected()).toBe(true);
    // Kept, not released: there is nothing left to retry into.
    expect(announcements).toHaveLength(1);
  });

  it('waits for the working day rather than posting at dawn', async () => {
    const { service, sent } = harnessFor([day()]);

    expect(await service.run(BEFORE_SHIFT)).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('says nothing about a weekend inside a leave, which is not a day off', async () => {
    // Stored with a zero fraction, so it never reaches the message -- and never claims a row
    // that would suppress a real day.
    const { service, sent } = harnessFor([day({ dayFraction: '0' })]);

    expect(await service.run(MORNING)).toBe(false);
    expect(sent).toHaveLength(0);
  });

  it('marks a half day, and counts everyone in one message', async () => {
    const { service, sent } = harnessFor([
      day({ dayFraction: '0.5' }),
      day({ leaveRequestId: 'req-2', firstName: 'Abu', lastName: 'Sayem' }),
    ]);

    expect(await service.run(MORNING)).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('On leave today (2)');
    expect(sent[0]).toContain('half day');
  });
});
