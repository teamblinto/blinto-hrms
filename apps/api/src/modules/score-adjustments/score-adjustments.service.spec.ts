import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

import type { ScoreAdjustmentEntity } from '../../database/entities';
import { AuditAction } from '../audit/audit.service';
import { ScoreAdjustmentsService } from './score-adjustments.service';

const ADMIN = 'admin-1';
const EMPLOYEE = {
  id: 'emp-1',
  employeeId: 'EMP001',
  employeeCode: 'BLT-0001',
  firstName: 'John',
  lastName: 'Doe',
  avatarUrl: null,
  designation: null,
  department: null,
};

/** A month safely in the past, whatever day the suite runs. */
const MONTH = '2026-01';

/** John Doe's January: one unauthorised absence, so 80 as calculated. */
function attendanceScore(deduction = 20, adjusted = false) {
  return {
    employee: EMPLOYEE,
    month: MONTH,
    score: 100 - deduction,
    calculatedScore: 80,
    adjusted,
    criteria: [
      {
        criterion: 'EXCESS_LATE',
        calculatedDeduction: 0,
        deduction: 0,
        calculatedCount: 0,
        count: 0,
        pointsEach: 10,
        adjusted: false,
      },
      {
        criterion: 'UNAUTHORIZED_ABSENCE',
        calculatedDeduction: 20,
        deduction,
        calculatedCount: 1,
        count: 1,
        pointsEach: 20,
        adjusted,
      },
    ],
  };
}

function row(overrides: Partial<ScoreAdjustmentEntity> = {}): ScoreAdjustmentEntity {
  return {
    id: 'adj-1',
    userId: EMPLOYEE.id,
    user: EMPLOYEE,
    scoreType: 'ATTENDANCE',
    month: MONTH,
    criterion: 'UNAUTHORIZED_ABSENCE',
    originalDeduction: 20,
    adjustedDeduction: 0,
    originalCount: 1,
    adjustedCount: null,
    reason: 'Attendance information was incorrect.',
    adjustedById: ADMIN,
    adjustedBy: null,
    createdAt: new Date('2026-02-01T00:00:00Z'),
    updatedAt: new Date('2026-02-01T00:00:00Z'),
    ...overrides,
  } as ScoreAdjustmentEntity;
}

interface Setup {
  /** What `findOne` on the plain repository answers, in call order. */
  found?: (ScoreAdjustmentEntity | null)[];
  /** What the locked read inside a transaction answers. */
  locked?: ScoreAdjustmentEntity | null;
  saveFails?: Error;
  employeeMissing?: boolean;
}

function setup(options: Setup = {}) {
  const found = [...(options.found ?? [null, row()])];
  const txRepository = {
    create: vi.fn((values: object) => ({ ...values })),
    save: vi.fn((entity: object) =>
      options.saveFails
        ? Promise.reject(options.saveFails)
        : Promise.resolve({ id: 'adj-1', ...entity }),
    ),
    findOne: vi.fn(() => Promise.resolve(options.locked === undefined ? row() : options.locked)),
    delete: vi.fn(() => Promise.resolve({ affected: 1 })),
  };
  const manager = { getRepository: () => txRepository };
  const audit = { record: vi.fn(() => Promise.resolve()) };
  const attendance = {
    scoreFor: vi.fn(() => Promise.resolve(attendanceScore(0, true))),
  };
  const leaveScores = { scoreFor: vi.fn() };

  const service = new ScoreAdjustmentsService(
    {
      // Answers the queued values in order -- a queued null is "not found", not a default --
      // and a row once the queue runs out.
      findOne: vi.fn(() => Promise.resolve(found.length > 0 ? (found.shift() ?? null) : row())),
      findAndCount: vi.fn(() => Promise.resolve([[row()], 1])),
    } as never,
    {
      transaction: (work: (m: typeof manager) => Promise<unknown>) => work(manager),
    } as never,
    {
      getById: vi.fn(() =>
        options.employeeMissing
          ? Promise.reject(new NotFoundException('User not found.'))
          : Promise.resolve(EMPLOYEE),
      ),
    } as never,
    attendance as never,
    leaveScores as never,
    { timezone: () => Promise.resolve('Asia/Dhaka') } as never,
    audit as never,
  );

  return { service, txRepository, manager, audit, attendance };
}

const CREATE = {
  userId: EMPLOYEE.id,
  scoreType: 'ATTENDANCE' as const,
  month: MONTH,
  criterion: 'UNAUTHORIZED_ABSENCE' as const,
  adjustedDeduction: 0,
  reason: 'Attendance information was incorrect.',
};

describe('creating an adjustment', () => {
  it('records the calculated deduction beside the override, and answers with the new score', async () => {
    const { attendance, service, txRepository } = setup();

    const result = await service.create(CREATE, ADMIN);

    expect(txRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        originalDeduction: 20,
        adjustedDeduction: 0,
        adjustedById: ADMIN,
        criterion: 'UNAUTHORIZED_ABSENCE',
      }),
    );
    expect(result.adjustment).toMatchObject({ originalDeduction: 20, adjustedDeduction: 0 });
    expect(result.score).toMatchObject({ score: 100, calculatedScore: 80, adjusted: true });
    // The score is read from the attendance side: the records themselves are never written.
    expect(attendance.scoreFor).toHaveBeenCalledWith(EMPLOYEE.id, MONTH);
  });

  it('writes its audit entry in the same transaction', async () => {
    const { audit, manager, service } = setup();

    await service.create(CREATE, ADMIN);

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: ADMIN,
        action: AuditAction.SCORE_ADJUSTMENT_CREATED,
        entityType: 'score_adjustment',
        newValues: expect.objectContaining({
          originalDeduction: 20,
          adjustedDeduction: 0,
          reason: CREATE.reason,
        }) as object,
      }),
      manager,
    );
  });

  it('refuses a criterion that belongs to the other score', async () => {
    const { service, txRepository } = setup();

    await expect(
      service.create({ ...CREATE, scoreType: 'LEAVE', criterion: 'UNAUTHORIZED_ABSENCE' }, ADMIN),
    ).rejects.toMatchObject({
      response: { code: 'SCORE_CRITERION_INVALID' },
    });
    expect(txRepository.save).not.toHaveBeenCalled();
  });

  it('refuses a month that has not started', async () => {
    const { service } = setup();

    await expect(service.create({ ...CREATE, month: '2999-01' }, ADMIN)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses an employee who does not exist', async () => {
    const { service, txRepository } = setup({ employeeMissing: true });

    await expect(service.create(CREATE, ADMIN)).rejects.toBeInstanceOf(NotFoundException);
    expect(txRepository.save).not.toHaveBeenCalled();
  });

  it('refuses a second adjustment for the same criterion and month, naming the first', async () => {
    const { service, txRepository } = setup({ found: [row({ id: 'adj-existing' })] });

    await expect(service.create(CREATE, ADMIN)).rejects.toMatchObject({
      response: { code: 'SCORE_ADJUSTMENT_EXISTS', details: { existingId: ['adj-existing'] } },
    });
    expect(txRepository.save).not.toHaveBeenCalled();
  });

  it('turns a lost race on the unique key into the same conflict', async () => {
    const violation = new QueryFailedError(
      'INSERT',
      [],
      Object.assign(new Error('dup'), {
        code: '23505',
      }),
    );
    const { service } = setup({ saveFails: violation });

    await expect(service.create(CREATE, ADMIN)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('correcting a count', () => {
  it('stores the corrected count with the calculated one beside it', async () => {
    const { audit, service, txRepository } = setup();

    await service.create({ ...CREATE, adjustedCount: 0 }, ADMIN);

    expect(txRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ adjustedCount: 0, originalCount: 1, originalDeduction: 20 }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        newValues: expect.objectContaining({ adjustedCount: 0, originalCount: 1 }) as object,
      }),
      expect.anything(),
    );
  });

  it('leaves the count alone when only the points are adjusted', async () => {
    const { service, txRepository } = setup();

    await service.create(CREATE, ADMIN);

    expect(txRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ adjustedCount: null, originalCount: 1 }),
    );
  });
});

describe('changing an adjustment', () => {
  it('locks the row, applies the change, and audits before and after', async () => {
    const { audit, service, txRepository } = setup({ found: [row(), row()] });

    await service.update('adj-1', { adjustedDeduction: 10, reason: 'Half was genuine.' }, ADMIN);

    expect(txRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ lock: { mode: 'pessimistic_write' } }),
    );
    expect(txRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ adjustedDeduction: 10, reason: 'Half was genuine.' }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.SCORE_ADJUSTMENT_UPDATED,
        oldValues: expect.objectContaining({ adjustedDeduction: 0 }) as object,
        newValues: expect.objectContaining({ adjustedDeduction: 10 }) as object,
      }),
      expect.anything(),
    );
  });

  it('keeps the deduction when only the reason changes', async () => {
    const { service, txRepository } = setup({ found: [row(), row()] });

    await service.update('adj-1', { reason: 'Better wording.' }, ADMIN);

    expect(txRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ adjustedDeduction: 0, reason: 'Better wording.' }),
    );
  });

  it('changes the count, and records what the records counted beside it', async () => {
    const { audit, service, txRepository } = setup({ found: [row(), row()] });

    await service.update(
      'adj-1',
      { adjustedDeduction: 0, adjustedCount: 0, reason: 'The absence was a site visit.' },
      ADMIN,
    );

    expect(txRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ adjustedCount: 0, originalCount: 1, adjustedDeduction: 0 }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        oldValues: expect.objectContaining({ adjustedCount: null }) as object,
        newValues: expect.objectContaining({ adjustedCount: 0, originalCount: 1 }) as object,
      }),
      expect.anything(),
    );
  });

  it('keeps a corrected count when only the reason changes', async () => {
    const { service, txRepository } = setup({
      found: [row({ adjustedCount: 0 }), row({ adjustedCount: 0 })],
      locked: row({ adjustedCount: 0 }),
    });

    await service.update('adj-1', { reason: 'Better wording.' }, ADMIN);

    expect(txRepository.save).toHaveBeenCalledWith(expect.objectContaining({ adjustedCount: 0 }));
  });

  it('returns the count to the calculation when asked to with null', async () => {
    const { service, txRepository } = setup({
      found: [row({ adjustedCount: 0 }), row()],
      locked: row({ adjustedCount: 0 }),
    });

    await service.update('adj-1', { adjustedCount: null, reason: 'Count was right.' }, ADMIN);

    expect(txRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({ adjustedCount: null }),
    );
  });

  it('answers 404 for an adjustment that does not exist', async () => {
    const { service } = setup({ found: [null] });

    await expect(service.update('missing', { reason: 'x y z' }, ADMIN)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('resetting an adjustment', () => {
  it('removes the override, keeps it in the audit trail, and answers with the calculated score', async () => {
    const { attendance, audit, service, txRepository } = setup();
    attendance.scoreFor.mockResolvedValueOnce(attendanceScore(20, false));

    const result = await service.remove('adj-1', ADMIN);

    expect(txRepository.delete).toHaveBeenCalledWith({ id: 'adj-1' });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AuditAction.SCORE_ADJUSTMENT_REMOVED,
        oldValues: expect.objectContaining({
          adjustedDeduction: 0,
          originalDeduction: 20,
        }) as object,
      }),
      expect.anything(),
    );
    expect(result.adjustment).toBeNull();
    expect(result.score).toMatchObject({ score: 80, calculatedScore: 80, adjusted: false });
  });

  it('answers 404 when it is already gone', async () => {
    const { service } = setup({ locked: null });

    await expect(service.remove('adj-1', ADMIN)).rejects.toBeInstanceOf(NotFoundException);
  });
});
