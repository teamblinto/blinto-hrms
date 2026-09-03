import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntitlementRunSummary } from '@repo/types';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';

import { DomainEvent, type EmploymentChangedEvent } from '../../common/domain-events';
import { businessDate, leaveYearOf } from '../../common/time/business-date';
import type { Environment } from '../../config/environment';
import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  HolidayEntity,
  LeaveBalanceEntity,
  LeaveBalanceTransactionEntity,
  LeaveEntitlementEntity,
  LeaveRequestEntity,
  LeaveTypeEntity,
  UserEntity,
} from '../../database/entities';
import {
  LeaveRequestStatus,
  LeaveRoundingPolicy,
  LeaveTransactionType,
  UserStatus,
} from '../../database/enums';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { countOfficeWorkingDays, leaveYearEnd, leaveYearStart } from './working-calendar';

export type { EntitlementRunSummary } from '@repo/types';

/** The employment facts entitlement is computed from. */
type Employment = Pick<UserEntity, 'joinedOn' | 'annualLeaveEligibleFrom'>;

/**
 * Turns a fraction of a day into a number of days, the organisation's way.
 *
 * 240 working days over a 14-day cycle is 17.142857, and whether that is 17, 17.5 or 18 is
 * worth real money to the person holding it. The requirement is explicit that the system must
 * not decide quietly, which is why the policy is stored, passed in here, and frozen onto the
 * entitlement row beside the answer it produced.
 */
export function applyRounding(value: number, policy: LeaveRoundingPolicy): number {
  switch (policy) {
    case LeaveRoundingPolicy.CEIL:
      return Math.ceil(value);
    case LeaveRoundingPolicy.NEAREST:
      return Math.round(value);
    case LeaveRoundingPolicy.HALF_DAY:
      // Down to the half day rather than to the nearest one: rounding 17.4 up to 17.5 would
      // grant part of a day nobody has worked toward.
      return Math.floor(value * 2) / 2;
    case LeaveRoundingPolicy.FLOOR:
    default:
      return Math.floor(value);
  }
}

/**
 * The first day somebody can earn annual leave, or null if they never can.
 *
 * Reads the date recorded on the employee rather than working it out from the type they are
 * on today, because the answer often depends on employment that has already ended. An intern
 * promoted to Full-Time is eligible from the end of the internship, and nothing about their
 * current type says so -- rederiving would count from the joining date and hand back every
 * month the internship carried nothing for.
 *
 * The date is set at each transition by `UsersService.resolveEmployment`, which is the only
 * place that decides it. Null means this employment earns no annual leave at all, which is
 * different from earning it from today.
 *
 * Accounts with no date recorded fall back to the joining date. Only rows predating the
 * column are in that position, and the backfill gave every one of them a value.
 */
export function eligibilityStartFor(employment: Employment): string | null {
  if (employment.annualLeaveEligibleFrom) {
    return employment.annualLeaveEligibleFrom;
  }

  return employment.joinedOn;
}

export interface EntitlementInput {
  eligibilityStart: string | null;
  yearStart: string;
  yearEnd: string;
  cycleWorkingDays: number;
  roundingPolicy: LeaveRoundingPolicy;
  /** Office working days between two dates, inclusive. */
  countWorkingDays: (from: string, to: string) => number;
}

export interface EntitlementResult {
  eligibleWorkingDays: number;
  entitledDays: number;
}

/**
 * One year's entitlement: the working days somebody is eligible for, over the cycle.
 *
 * Prorating falls out of the range rather than being a separate rule. Somebody eligible from
 * July is counted from July to December and receives that share; somebody eligible all year
 * is counted across the whole year and receives the lot. There is no "is this a part year"
 * branch, which is what keeps the mid-year joiner, the probationer, and the employee whose
 * probation ran past 31 December from each needing their own arithmetic.
 */
export function calculateEntitlement(input: EntitlementInput): EntitlementResult {
  const none = { eligibleWorkingDays: 0, entitledDays: 0 };

  if (!input.eligibilityStart || input.cycleWorkingDays <= 0) {
    return none;
  }

  const from = input.eligibilityStart > input.yearStart ? input.eligibilityStart : input.yearStart;

  if (from > input.yearEnd) {
    // Eligible only from some later year -- a probation that runs past 31 December.
    return none;
  }

  const eligibleWorkingDays = input.countWorkingDays(from, input.yearEnd);

  return {
    eligibleWorkingDays,
    entitledDays: applyRounding(eligibleWorkingDays / input.cycleWorkingDays, input.roundingPolicy),
  };
}

/**
 * Grants annual leave as a per-year entitlement.
 *
 * Replaces an engine that credited a day each time a running count of working days crossed a
 * multiple of the cycle. That model could not express any of what was actually wanted: a
 * probationer earning nothing until June, an intern earning nothing at all, or a January that
 * hands somebody a full year at once. It also hard-coded the shape of the rule -- so many days
 * per one day of leave -- which is the thing the requirement rules out.
 *
 * What replaces it is one sum, applied per employee per leave type per calendar year:
 *
 *     entitlement = round(eligible working days in the year / cycle working days)
 *
 * Everything else is a question of which days are eligible, and that is decided by the
 * employee's type: from the joining date, from the day after probation ends, or never.
 *
 * Recomputed on every run rather than accumulated, which is what makes it correct after a
 * change instead of merely correct at the time. Correcting a joining date, finishing a
 * probation, moving somebody from Probation to Full-Time, or changing the cycle all take
 * effect on the next pass without anybody reconciling anything by hand.
 */
@Injectable()
export class LeaveEntitlementService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LeaveEntitlementService.name);
  private readonly isTest: boolean;

  constructor(
    @InjectRepository(LeaveEntitlementEntity)
    private readonly entitlements: Repository<LeaveEntitlementEntity>,
    @InjectRepository(LeaveTypeEntity)
    private readonly leaveTypes: Repository<LeaveTypeEntity>,
    @InjectRepository(HolidayEntity)
    private readonly holidays: Repository<HolidayEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(AttendancePolicyEntity)
    private readonly policies: Repository<AttendancePolicyEntity>,
    @InjectRepository(AttendancePolicyVersionEntity)
    private readonly policyVersions: Repository<AttendancePolicyVersionEntity>,
    @InjectRepository(LeaveRequestEntity)
    private readonly requests: Repository<LeaveRequestEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly dataSource: DataSource,
    config: ConfigService<Environment, true>,
  ) {
    this.isTest = config.get('NODE_ENV', { infer: true }) === 'test';
  }

  /** Brings entitlements up to date as soon as the application is up. */
  onApplicationBootstrap(): void {
    if (this.isTest) {
      return;
    }

    void this.run()
      .then((summary) => {
        if (summary.changed > 0) {
          this.logger.log(
            `Startup entitlement pass updated ${String(summary.changed)} employee-year(s)`,
          );
        }
      })
      .catch((error: unknown) => {
        this.logger.error(
          'Startup entitlement pass failed; the hourly run will retry',
          error instanceof Error ? error.stack : String(error),
        );
      });
  }

  /**
   * Hourly, so nothing waits on a person.
   *
   * The entitlement for a year does not change as the year passes -- it is computed from the
   * whole eligible range, future days included -- so this is not about accumulating anything.
   * It is about how long the figure can be wrong after something that feeds it changes: a
   * corrected joining date, a finished probation, a changed cycle, a new employee type. Once a
   * day, each of those was invisible for up to twenty-four hours.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async runScheduled(): Promise<void> {
    const summary = await this.run();

    if (summary.changed > 0) {
      this.logger.log(`Entitlement pass updated ${String(summary.changed)} employee-year(s)`);
    }

    if (summary.changed > 0 && summary.unresolved > 0) {
      this.logger.warn(
        `${String(summary.unresolved)} employee(s) have no joining date or an unfinished period and are entitled to nothing`,
      );
    }
  }

  /**
   * Recomputes one employee as soon as their employment changes, rather than on the hour.
   *
   * The hourly pass is the safety net; this is what makes the change visible. HR records
   * that somebody's probation ended in 2025 and the balance they are looking at is still
   * counted from the joining date until the next pass -- which reads as the edit not having
   * worked, and invites them to do it again.
   *
   * Failures are logged and swallowed on purpose. This is a consequence of an edit that has
   * already been saved and answered, so there is nobody left to tell, and the hourly run
   * will reach the same row within the hour.
   */
  @OnEvent(DomainEvent.EMPLOYMENT_CHANGED)
  async onEmploymentChanged({ userId }: EmploymentChangedEvent): Promise<void> {
    try {
      await this.run({ userId });
    } catch (error) {
      this.logger.error(
        `Could not recompute entitlement for user ${userId} after an employment change; the hourly run will retry`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * Recomputes the current leave year for every accruing leave type.
   *
   * Every employee by default, or one when the caller knows which -- the same work either
   * way, narrowed by the roster query, so a single edit does not sweep the organisation.
   */
  async run(options: { userId?: string } = {}): Promise<EntitlementRunSummary> {
    const summary: EntitlementRunSummary = { changed: 0, unresolved: 0, failed: 0 };

    const types = await this.leaveTypes.find({
      where: { isActive: true, accrualWorkingDays: Not(IsNull()) },
    });

    if (types.length === 0) {
      return summary;
    }

    const settings = await this.settings.get();
    const leaveYear = leaveYearOf(businessDate(settings.timezone), settings.leaveYearStartMonth);
    const yearStart = leaveYearStart(leaveYear, settings.leaveYearStartMonth);
    const yearEnd = leaveYearEnd(leaveYear, settings.leaveYearStartMonth);

    const employees = await this.users.find({
      where: {
        status: In([UserStatus.ACTIVE, UserStatus.SUSPENDED]),
        ...(options.userId ? { id: options.userId } : {}),
      },
      relations: { employeeType: true },
    });

    const holidayDates = new Set(
      (await this.holidays.find({ where: { isActive: true }, select: { holidayDate: true } })).map(
        (holiday) => holiday.holidayDate,
      ),
    );
    const defaultPolicyId =
      (await this.policies.findOne({ where: { isDefault: true, isActive: true } }))?.id ?? null;
    const versionCache = new Map<string, AttendancePolicyVersionEntity[]>();

    for (const leaveType of types) {
      const cycle = leaveType.accrualWorkingDays;

      if (cycle === null || cycle <= 0) {
        continue;
      }

      for (const employee of employees) {
        try {
          const versions = await this.versionsFor(
            employee.attendancePolicyId ?? defaultPolicyId,
            versionCache,
          );
          const eligibilityStart = eligibilityStartFor(employee);

          if (eligibilityStart === null) {
            summary.unresolved += 1;
          }

          const result = calculateEntitlement({
            eligibilityStart,
            yearStart,
            yearEnd,
            cycleWorkingDays: cycle,
            roundingPolicy: settings.leaveRoundingPolicy,
            countWorkingDays: (from, to) =>
              countOfficeWorkingDays(from, to, versions, holidayDates),
          });

          const changed = await this.persist({
            userId: employee.id,
            leaveTypeId: leaveType.id,
            leaveYear,
            eligibilityStart,
            cycle,
            roundingPolicy: settings.leaveRoundingPolicy,
            result,
          });

          if (changed) {
            summary.changed += 1;
          }
        } catch (error) {
          summary.failed += 1;
          this.logger.error(
            `Could not compute ${leaveType.code} entitlement for user ${employee.id}`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }
    }

    return summary;
  }

  /**
   * Writes the working, then brings the balance into line with it.
   *
   * The difference between the new entitlement and the old is posted to the ledger rather
   * than the balance being overwritten quietly, so a figure that moves because HR changed the
   * cycle is explainable afterwards rather than merely different.
   *
   * The one thing never done is reducing an entitlement below the days somebody has already
   * taken. A shortened cycle or a corrected type can lower the figure, and lowering it past
   * what is already spent would leave a negative balance and a person who has to give leave
   * back -- so it stops at what was used, and says so.
   */
  private async persist(input: {
    userId: string;
    leaveTypeId: string;
    leaveYear: number;
    eligibilityStart: string | null;
    cycle: number;
    roundingPolicy: LeaveRoundingPolicy;
    result: EntitlementResult;
  }): Promise<boolean> {
    const used = await this.approvedDays(input.userId, input.leaveTypeId, input.leaveYear);
    const target = Math.max(input.result.entitledDays, used);

    if (target > input.result.entitledDays) {
      this.logger.warn(
        `Entitlement for user ${input.userId} held at ${String(target)} day(s) already taken, above the computed ${String(input.result.entitledDays)}`,
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const entitlements = manager.getRepository(LeaveEntitlementEntity);
      const existing = await entitlements.findOne({
        where: {
          userId: input.userId,
          leaveTypeId: input.leaveTypeId,
          leaveYear: input.leaveYear,
        },
      });

      await entitlements.save(
        entitlements.create({
          ...(existing ? { id: existing.id } : {}),
          userId: input.userId,
          leaveTypeId: input.leaveTypeId,
          leaveYear: input.leaveYear,
          eligibilityStartDate: input.eligibilityStart,
          eligibleWorkingDays: input.result.eligibleWorkingDays,
          cycleWorkingDays: input.cycle,
          roundingPolicy: input.roundingPolicy,
          entitledDays: target.toFixed(2),
        }),
      );

      const balances = manager.getRepository(LeaveBalanceEntity);
      const balance = await balances.findOne({
        where: {
          userId: input.userId,
          leaveTypeId: input.leaveTypeId,
          leaveYear: input.leaveYear,
        },
      });
      const current = Number(balance?.allocatedDays ?? 0);
      const delta = target - current;

      if (delta === 0) {
        return false;
      }

      if (balance) {
        await balances.update({ id: balance.id }, { allocatedDays: target.toFixed(2) });
      } else {
        await balances.save(
          balances.create({
            userId: input.userId,
            leaveTypeId: input.leaveTypeId,
            leaveYear: input.leaveYear,
            allocatedDays: target.toFixed(2),
            carriedForwardDays: '0',
          }),
        );
      }

      const ledger = manager.getRepository(LeaveBalanceTransactionEntity);
      await ledger.save(
        ledger.create({
          userId: input.userId,
          leaveTypeId: input.leaveTypeId,
          leaveYear: input.leaveYear,
          transactionType: LeaveTransactionType.ALLOCATION,
          amount: delta.toFixed(2),
          description: `Entitlement for ${String(input.leaveYear)}: ${String(input.result.eligibleWorkingDays)} eligible working days / ${String(input.cycle)}, rounded ${input.roundingPolicy}`,
          createdById: null,
        }),
      );

      return true;
    });
  }

  /** Days already consumed by approved leave, which an entitlement must never fall below. */
  private async approvedDays(
    userId: string,
    leaveTypeId: string,
    leaveYear: number,
  ): Promise<number> {
    const approved = await this.requests.find({
      where: { userId, leaveTypeId, leaveYear, status: LeaveRequestStatus.APPROVED },
      select: { requestedDays: true },
    });

    return approved.reduce((total, request) => total + Number(request.requestedDays), 0);
  }

  private async versionsFor(
    policyId: string | null,
    cache: Map<string, AttendancePolicyVersionEntity[]>,
  ): Promise<AttendancePolicyVersionEntity[]> {
    if (!policyId) {
      return [];
    }

    const cached = cache.get(policyId);

    if (cached) {
      return cached;
    }

    const versions = await this.policyVersions.find({
      where: { policyId },
      order: { effectiveFrom: 'DESC', version: 'DESC' },
    });
    cache.set(policyId, versions);

    return versions;
  }
}
