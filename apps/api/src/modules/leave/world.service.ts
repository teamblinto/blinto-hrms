import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { LeavePerson, LeaveReq, LeaveWorld, TrialPeriod } from '@repo/domain';
import { DataSource, type EntityManager, Not } from 'typeorm';

import {
  EmploymentTypeChangeEntity,
  HolidayEntity,
  LeaveBalanceAdjustmentEntity,
  LeaveCategoryEntity,
  LeaveCategoryMemberEntity,
  LeaveRequestEntity,
  LeaveRuleVersionEntity,
  LeaveYearBalanceEntity,
  UserEntity,
} from '../../database/entities';
import { fullNameOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';

/** The rule "another balance pays when one runs out" is new: 2026 stays as people saw it. */
const COVER_FROM_YEAR = 2027;

/** The domain world plus the rows it was built from. */
export interface World extends LeaveWorld {
  users: Map<string, UserEntity>;
  entities: Map<string, LeaveRequestEntity>;
  version: LeaveRuleVersionEntity;
  versions: Map<string, LeaveRuleVersionEntity>;
}

export const isActiveUser = (u: UserEntity): boolean => u.status === 'ACTIVE' && !u.isSystemAccount;

export const toReq = (
  e: LeaveRequestEntity,
  versions: Map<string, LeaveRuleVersionEntity>,
): LeaveReq => ({
  id: e.id,
  userId: e.userId,
  type: e.leaveType,
  from: e.startDate,
  to: e.endDate,
  half: e.half,
  urgency: e.urgency,
  status: e.status,
  appliedOn: e.appliedOn,
  seq: `${e.createdAt.toISOString()}|${e.id}`,
  hasCertificate: e.certificateFileId !== null || e.attachmentFileId !== null,
  excused: e.excusedAt !== null,
  rules: e.rulesVersionId ? (versions.get(e.rulesVersionId)?.rules ?? null) : null,
});

/** The latest rules version (version 1 is seeded by migration T8). */
export async function currentVersion(manager: EntityManager): Promise<LeaveRuleVersionEntity> {
  const [version] = await manager
    .getRepository(LeaveRuleVersionEntity)
    .find({ order: { version: 'DESC' }, take: 1 });

  if (!version) throw new Error('No leave rules version exists. Run the migrations.');
  return version;
}

/**
 * Loads everything the leave rules read, for the whole organisation, in one go.
 * shortcut: whole-org load per call; fine for < 50 people (SPEC §0.3), scope the queries if the org grows.
 */
@Injectable()
export class WorldService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly settings: OrganizationSettingsService,
  ) {}

  async load(manager: EntityManager = this.dataSource.manager): Promise<World> {
    // Sequential: inside a transaction the manager has a single connection.
    const today = await this.settings.today();
    const users = await manager.getRepository(UserEntity).find({ relations: { department: true } });
    const changes = await manager
      .getRepository(EmploymentTypeChangeEntity)
      .find({ where: { fromType: Not('FULL_TIME') } });
    const requests = await manager
      .getRepository(LeaveRequestEntity)
      .find({ where: { status: Not('DRAFT') }, order: { createdAt: 'ASC', id: 'ASC' } });
    const versions = await manager
      .getRepository(LeaveRuleVersionEntity)
      .find({ order: { version: 'ASC' } });
    const openings = await manager.getRepository(LeaveYearBalanceEntity).find();
    const categories = await manager
      .getRepository(LeaveCategoryEntity)
      .find({ order: { position: 'ASC' } });
    const members = await manager.getRepository(LeaveCategoryMemberEntity).find();
    const adjustments = await manager
      .getRepository(LeaveBalanceAdjustmentEntity)
      .find({ order: { changedAt: 'ASC' } });
    const holidays = await manager.getRepository(HolidayEntity).find({ where: { isActive: true } });
    const versionsById = new Map(versions.map((v) => [v.id, v]));
    const version = versions[versions.length - 1];
    if (!version) throw new Error('No leave rules version exists. Run the migrations.');
    const pastTrials = new Map<string, TrialPeriod[]>();
    for (const c of changes) {
      if (c.fromType === 'FULL_TIME') continue;
      pastTrials.set(c.userId, [
        ...(pastTrials.get(c.userId) ?? []),
        { type: c.fromType, since: c.previousSince, endsOn: c.previousEndsOn },
      ]);
    }

    const given = new Map<string, string[]>();
    for (const m of members) given.set(m.userId, [...(given.get(m.userId) ?? []), m.categoryCode]);

    return {
      coverFromYear: COVER_FROM_YEAR,
      today,
      rules: version.rules,
      notes: version.notes,
      categories,
      adjustments: adjustments.map((a) => ({
        id: a.id,
        userId: a.userId,
        type: a.categoryCode,
        before: a.beforeDays,
        after: a.afterDays,
        startsOn: a.startsOn,
        employmentType: a.employmentType,
        removed: a.removedAt !== null,
      })),
      holidays: new Map(holidays.map((h) => [h.holidayDate, h.name])),
      people: new Map(
        users.map((u): [string, LeavePerson] => [
          u.id,
          {
            id: u.id,
            name: fullNameOf(u),
            role: u.role,
            departmentId: u.departmentId,
            jobTitle: u.jobTitle,
            employmentType: u.employmentType,
            employmentTypeSince: u.employmentTypeSince,
            joinedOn: u.joinedOn,
            trialEndsOn: u.trialEndsOn,
            active: isActiveUser(u),
            pastTrials: pastTrials.get(u.id) ?? [],
            categories: given.get(u.id) ?? [],
          },
        ]),
      ),
      requests: requests.map((e) => toReq(e, versionsById)),
      openings: openings.map((o) => ({
        userId: o.userId,
        year: o.leaveYear,
        type: o.leaveType,
        entitledDays: o.entitledDays,
        openingUsedDays: o.openingUsedDays,
        carriedDays: o.carriedDays,
      })),
      users: new Map(users.map((u) => [u.id, u])),
      entities: new Map(requests.map((e) => [e.id, e])),
      version,
      versions: versionsById,
    };
  }
}
