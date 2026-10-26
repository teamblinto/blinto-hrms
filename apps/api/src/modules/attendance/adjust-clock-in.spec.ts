import { BadRequestException, NotFoundException } from '@nestjs/common';

import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import {
  AttendanceRecordEntity,
  AttendanceSessionEntity,
  LeaveRequestDayEntity,
} from '../../database/entities';
import { AttendanceStatus } from '../../database/enums';
import { AuditAction } from '../audit/audit.service';
import { Permission } from '../rbac/permission';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { AdjustClockInDto } from './dto/attendance.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

const DHAKA = 'Asia/Dhaka';
const EMPLOYEE = 'emp-1';
const HR = 'hr-1';
/** On time until 09:00, within grace until 09:15, late after. */
const POLICY = { id: 'policy-v1', onTimeUntil: '09:00:00', bufferUntil: '09:15:00' };

type Row = Record<string, unknown>;

interface Setup {
  record?: Row | null;
  sessions?: Row[];
  employeeMissing?: boolean;
  policy?: typeof POLICY | null;
  /** The employee has approved leave for the first half of the adjusted date. */
  morningLeave?: boolean;
}

/** The service over an in-memory day: one record, its sessions, and nothing else. */
function setup(options: Setup = {}) {
  const records: Row[] =
    options.record === null || options.record === undefined ? [] : [options.record];
  const sessions: Row[] = options.sessions ?? [];

  const recordRepository = {
    findOne: vi.fn(({ where }: { where: Row }) =>
      Promise.resolve(
        records.find((row) => Object.entries(where).every(([key, value]) => row[key] === value)) ??
          null,
      ),
    ),
    findOneOrFail: vi.fn(({ where }: { where: Row }) =>
      Promise.resolve(records.find((row) => row.id === where.id)),
    ),
    create: vi.fn((values: Row) => ({ ...values })),
    save: vi.fn((values: Row) => {
      const saved = {
        id: 'record-new',
        firstClockInAt: null,
        lastClockOutAt: null,
        attendanceStatus: null,
        totalWorkSeconds: 0,
        requiresReview: false,
        note: null,
        ...values,
      };
      records.push(saved);
      return Promise.resolve(saved);
    }),
    update: vi.fn((where: Row, changes: Row) => {
      Object.assign(records.find((row) => row.id === where.id) ?? {}, changes);
      return Promise.resolve({ affected: 1 });
    }),
  };
  const sessionRepository = {
    findOne: vi.fn(() =>
      Promise.resolve(
        [...sessions].sort(
          (a, b) => (a.startedAt as Date).getTime() - (b.startedAt as Date).getTime(),
        )[0] ?? null,
      ),
    ),
    find: vi.fn(() => Promise.resolve(sessions)),
    update: vi.fn((where: Row, changes: Row) => {
      Object.assign(sessions.find((row) => row.id === where.id) ?? {}, changes);
      return Promise.resolve({ affected: 1 });
    }),
  };
  // No approved morning half day on the adjusted date unless a test says otherwise.
  const leaveDayRepository = {
    exists: vi.fn(() => Promise.resolve(options.morningLeave ?? false)),
  };
  const manager = {
    getRepository: (entity: unknown) =>
      entity === AttendanceSessionEntity
        ? sessionRepository
        : entity === LeaveRequestDayEntity
          ? leaveDayRepository
          : recordRepository,
  };
  const audit = { record: vi.fn(() => Promise.resolve()) };
  const users = {
    getById: vi.fn(() =>
      options.employeeMissing
        ? Promise.reject(new NotFoundException('User not found.'))
        : Promise.resolve({ id: EMPLOYEE }),
    ),
    resolvePolicyVersion: vi.fn(() =>
      Promise.resolve(options.policy === undefined ? POLICY : options.policy),
    ),
  };

  const service = new AttendanceService(
    recordRepository as never,
    sessionRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    users as never,
    { timezone: () => Promise.resolve(DHAKA) } as never,
    audit as never,
    {} as never,
    { transaction: (work: (m: typeof manager) => Promise<unknown>) => work(manager) } as never,
    {} as never,
  );

  return { audit, records, recordRepository, service, sessions };
}

/** A worked day: in at 09:40 (late), out at 18:00. */
function lateDay(): { record: Row; sessions: Row[] } {
  return {
    record: {
      id: 'record-1',
      userId: EMPLOYEE,
      attendanceDate: '2026-10-13',
      firstClockInAt: new Date('2026-10-13T03:40:00Z'),
      lastClockOutAt: new Date('2026-10-13T12:00:00Z'),
      attendanceStatus: AttendanceStatus.LATE,
      totalWorkSeconds: 8 * 3600 + 20 * 60,
      requiresReview: true,
      note: null,
    },
    sessions: [
      {
        id: 'session-1',
        attendanceRecordId: 'record-1',
        startedAt: new Date('2026-10-13T03:40:00Z'),
        endedAt: new Date('2026-10-13T12:00:00Z'),
      },
    ],
  };
}

describe('adjusting a clock-in', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-14T06:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('moves the time, judges the day again, and keeps the hours true', async () => {
    const { records, service, sessions } = setup(lateDay());

    const day = await service.adjustClockIn(EMPLOYEE, '2026-10-13', '09:05', HR);

    // 09:05 in Dhaka is within the grace period.
    expect(day.attendanceStatus).toBe(AttendanceStatus.BUFFER);
    expect(day.firstClockInAt).toBe('2026-10-13T03:05:00.000Z');
    expect(sessions[0]?.startedAt).toEqual(new Date('2026-10-13T03:05:00Z'));
    // 09:05 to 18:00 is 8 h 55 min.
    expect(records[0]?.totalWorkSeconds).toBe(8 * 3600 + 55 * 60);
    expect(records[0]?.requiresReview).toBe(false);
  });

  it.each([
    ['08:55', AttendanceStatus.ON_TIME],
    ['09:15', AttendanceStatus.BUFFER],
    ['09:16', AttendanceStatus.LATE],
  ])('reads %s as %s by that day’s rules', async (time, status) => {
    const { service } = setup(lateDay());

    expect((await service.adjustClockIn(EMPLOYEE, '2026-10-13', time, HR)).attendanceStatus).toBe(
      status,
    );
  });

  it('does not call an arrival late on an approved morning half day', async () => {
    const { service } = setup({ ...lateDay(), morningLeave: true });

    expect(
      (await service.adjustClockIn(EMPLOYEE, '2026-10-13', '13:30', HR)).attendanceStatus,
    ).toBe(AttendanceStatus.ON_TIME);
  });

  it('gives an absent day its clock-in', async () => {
    const { records, service } = setup({ record: null });

    const day = await service.adjustClockIn(EMPLOYEE, '2026-10-13', '08:50', HR);

    expect(records).toHaveLength(1);
    expect(day).toMatchObject({ attendanceDate: '2026-10-13', attendanceStatus: 'ON_TIME' });
  });

  it('records the before and after in the audit log, with no reason asked', async () => {
    const { audit, service } = setup(lateDay());

    await service.adjustClockIn(EMPLOYEE, '2026-10-13', '09:05', HR);

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: HR,
        action: AuditAction.ATTENDANCE_CORRECTED,
        oldValues: expect.objectContaining({ attendanceStatus: 'LATE' }) as object,
        newValues: expect.objectContaining({
          firstClockInAt: '2026-10-13T03:05:00.000Z',
          attendanceStatus: 'BUFFER',
        }) as object,
      }),
      expect.anything(),
    );
  });

  it('refuses a clock-in after the first clock-out that day', async () => {
    const { service } = setup(lateDay());

    await expect(service.adjustClockIn(EMPLOYEE, '2026-10-13', '18:30', HR)).rejects.toThrow(
      /before the first clock-out that day, 18:00/,
    );
  });

  it('refuses a future day, and a time today that has not come', async () => {
    const { service } = setup();

    // Now is 12:00 in Dhaka on the 14th.
    await expect(service.adjustClockIn(EMPLOYEE, '2026-10-15', '09:00', HR)).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.adjustClockIn(EMPLOYEE, '2026-10-14', '13:00', HR)).rejects.toThrow(
      /not come yet/,
    );
  });

  it('refuses somebody who does not exist or was removed', async () => {
    const { service } = setup({ employeeMissing: true });

    await expect(service.adjustClockIn(EMPLOYEE, '2026-10-13', '09:00', HR)).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('who may adjust a clock-in, and what they send', () => {
  it('is whoever may correct attendance -- HR by default, and anybody granted it', () => {
    const handler: unknown = Object.getOwnPropertyDescriptor(
      AttendanceController.prototype,
      'adjustClockIn',
    )?.value;

    expect(Reflect.getMetadata(PERMISSIONS_KEY, handler as object)).toEqual([
      Permission.ATTENDANCE_CORRECT,
    ]);
  });

  it.each([
    ['09:05', true],
    ['23:59', true],
    ['9:05', false],
    ['24:00', false],
    ['09:60', false],
    ['', false],
  ])('takes %s as a time: %s', async (time, valid) => {
    const errors = await validate(plainToInstance(AdjustClockInDto, { time }));

    expect(errors.length === 0).toBe(valid);
  });

  it('asks for nothing but the time -- no reason', async () => {
    expect(await validate(plainToInstance(AdjustClockInDto, { time: '09:05' }))).toEqual([]);
  });
});

// Keeps the entity imports honest: the harness tells the two repositories apart by them.
void AttendanceRecordEntity;
