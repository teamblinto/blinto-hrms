import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';

import {
  addDays,
  businessDate,
  datesBetween,
  isoWeekday,
  leaveYearOf,
} from '../../common/time/business-date';
import {
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  HolidayEntity,
  LeaveAccrualProgressEntity,
  LeaveBalanceEntity,
  LeaveBalanceTransactionEntity,
  LeaveTypeEntity,
  UserEntity,
} from '../../database/entities';
import type { Environment } from '../../config/environment';
import { LeaveTransactionType, UserStatus } from '../../database/enums';
import type { AccrualRunSummary } from '@repo/types';
import { OrganizationSettingsService } from '../settings/organization-settings.service';

/** Applied when no attendance policy exists at all, matching the rest of the codebase. */
const FALLBACK_WORKING_DAYS = [1, 2, 3, 4, 5];

export type { AccrualRunSummary } from '@repo/types';

interface AdvanceInput {
  employee: Pick<UserEntity, 'id' | 'joinedOn' | 'status' | 'attendancePolicyId'>;
  leaveType: LeaveTypeEntity;
  rate: number;
  leaveYear: number;
  countThrough: string;
  leaveYearStartMonth: number;
  holidayDates: ReadonlySet<string>;
  versions: readonly AttendancePolicyVersionEntity[];
}

/**
 * Earns leave from the days the office was open.
 *
 * One rule, and everything here follows from it: a day counts because *the office worked*,
 * not because a particular person turned up. Attendance is never consulted. If the working
 * week is five days then a fortnight is ten counted days for everybody in it -- present,
 * absent, or on leave -- which is what makes this an entitlement for time employed rather
 * than a reward for attendance.
 *
 * Three properties are deliberate, and each one removes a class of support question:
 *
 * - **Idempotent.** Counting resumes from the day after `lastCountedDate`, so running twice
 *   in one day counts nothing twice.
 * - **Self-healing.** A night the job did not run is picked up by the next one, because the
 *   window is "everything not yet counted" rather than "yesterday".
 * - **Monotonic.** Credit is `floor(counted / rate) - alreadyCredited`, floored at zero.
 *   Raising the rate from 18 to 25 slows what comes next; it never reclaims a day somebody
 *   already holds, still less one they have already booked leave against.
 */
@Injectable()
export class LeaveAccrualService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LeaveAccrualService.name);
  private readonly isTest: boolean;

  constructor(
    @InjectRepository(LeaveAccrualProgressEntity)
    private readonly progress: Repository<LeaveAccrualProgressEntity>,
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
    private readonly settings: OrganizationSettingsService,
    private readonly dataSource: DataSource,
    config: ConfigService<Environment, true>,
  ) {
    this.isTest = config.get('NODE_ENV', { infer: true }) === 'test';
  }

  /**
   * Brings earned leave up to date as soon as the application is up.
   *
   * The nightly cron alone is not enough, and the gap is not theoretical: a server that was
   * not running at one in the morning simply never accrues, which on a development machine
   * means never at all. Switching a leave type to earned, correcting a joining date, or
   * deploying at midday would all leave balances visibly wrong until the small hours.
   *
   * Safe to run on every boot precisely because the job is idempotent -- it credits only what
   * has not been credited yet, so restarting the API ten times in a row credits nothing ten
   * times. Deliberately not awaited by startup: accrual is not a reason for the API to be slow
   * to accept traffic, and a failure here must never stop it booting.
   */
  onApplicationBootstrap(): void {
    // The suite stubs the data source, so there are no real repositories to query and the
    // attempt would only log a failure that means nothing.
    if (this.isTest) {
      return;
    }

    void this.run()
      .then((summary) => {
        if (summary.credited > 0) {
          this.logger.log(
            `Startup accrual credited ${String(summary.credited)} day(s) across ${String(summary.advanced)} employee-year(s)`,
          );
        }

        if (summary.missingJoinedOn > 0) {
          this.logger.warn(
            `${String(summary.missingJoinedOn)} employee(s) have no joining date and are accruing nothing`,
          );
        }
      })
      .catch((error: unknown) => {
        // Logged rather than thrown: the nightly run and the next restart both retry, so a
        // transient failure here costs nothing but a line in the log.
        this.logger.error(
          'Startup accrual failed; the nightly run will retry',
          error instanceof Error ? error.stack : String(error),
        );
      });
  }

  /**
   * Every hour, on the hour.
   *
   * Once a day would be enough to credit the days themselves -- the window ends yesterday, so
   * a second run in the same day finds nothing new to count. The frequency is not about the
   * counting. It is about how long the application can be wrong after somebody changes
   * something that feeds it.
   *
   * A corrected joining date, a leave type switched to earned, a change of rate, a new
   * employee onboarded backdated: each of those changes what people have earned, and each was
   * invisible until the next run. At one run a day that meant up to twenty-four hours of
   * visibly wrong balances, and the only way to shorten the wait was for somebody to press a
   * button -- which is a person doing a machine's job.
   *
   * The hour also stops the schedule depending on a single moment. A daily 01:00 job only ever
   * fires on a server that happens to be alive at 01:00; a development machine is not, and a
   * server that restarts across that minute misses the day entirely. Hourly, any hour the
   * process is up brings everything current.
   *
   * Affordable because the run is bounded and mostly a no-op: once a day is counted, each
   * employee costs a progress lookup that finds nothing to do. It is idempotent, so the extra
   * runs credit nothing extra.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async runScheduled(): Promise<void> {
    const summary = await this.run();

    // Quiet when there was nothing to do, which at hourly is most of the time: a line an
    // hour saying "credited 0" would bury the ones that matter.
    if (summary.advanced > 0 || summary.credited > 0) {
      this.logger.log(
        `Accrual advanced ${String(summary.advanced)} employee-year(s) and credited ${String(summary.credited)} day(s)`,
      );
    }

    if (summary.credited > 0 && summary.missingJoinedOn > 0) {
      // Tied to a run that actually did something, for the same reason: this is a standing
      // condition, and repeating it hourly forever would train everybody to ignore it.
      this.logger.warn(
        `${String(summary.missingJoinedOn)} employee(s) have no joining date and are accruing nothing`,
      );
    }

    if (summary.failed > 0) {
      this.logger.warn(
        `${String(summary.failed)} employee(s) could not be accrued; the next run will retry them`,
      );
    }
  }

  /**
   * Advances every accruing leave type for every current employee.
   *
   * Public so it can be run directly -- after a joining date is corrected, say -- rather than
   * only on the schedule.
   */
  async run(): Promise<AccrualRunSummary> {
    const summary: AccrualRunSummary = {
      advanced: 0,
      credited: 0,
      missingJoinedOn: 0,
      failed: 0,
    };

    const types = await this.leaveTypes.find({
      where: { isActive: true, accrualWorkingDays: Not(IsNull()) },
    });

    if (types.length === 0) {
      return summary;
    }

    const settings = await this.settings.get();
    // Only completed days are counted, so the window ends yesterday.
    const countThrough = addDays(businessDate(settings.timezone), -1);

    /*
     * Suspended accounts are loaded too, and that is not an oversight.
     *
     * Accrual has to *pause* while somebody is suspended, which means those dates have to be
     * skipped rather than merely left uncounted. If the job ignored suspended people their
     * `lastCountedDate` would stay put, and the whole suspension would be counted the moment
     * the account came back -- the opposite of pausing. So they are processed, their window
     * moves forward, and nothing is added to the count.
     *
     * This reads the status as it stands now and applies it to the window, which is exactly
     * right on the normal one-day cadence. After an outage the current status is applied to
     * the whole gap; that is a deliberate approximation, and the alternative would be a
     * suspension history table this schema does not have.
     *
     * PENDING accounts are excluded because they are not employees yet, and offboarded ones
     * because the soft delete already hides them from an ordinary find.
     */
    const employees = await this.users.find({
      where: { status: In([UserStatus.ACTIVE, UserStatus.SUSPENDED]) },
      select: { id: true, joinedOn: true, status: true, attendancePolicyId: true },
    });

    /*
     * Counted once here rather than inside the leave-type loop below.
     *
     * Nothing can be accrued without a date to count from, and somebody missing one is
     * missing it for every leave type at once -- so tallying it per type would report two
     * problems where there is one, and the warning would grow every time HR added an
     * accruing type.
     */
    const eligible = employees.filter((employee) => employee.joinedOn !== null);
    summary.missingJoinedOn = employees.length - eligible.length;

    const holidayDates = new Set(
      (await this.holidays.find({ where: { isActive: true }, select: { holidayDate: true } })).map(
        (holiday) => holiday.holidayDate,
      ),
    );
    const defaultPolicyId =
      (await this.policies.findOne({ where: { isDefault: true, isActive: true } }))?.id ?? null;
    // Versions are fetched once per policy for the whole run. Counting resolves the version
    // per date, and a first run can span a year -- one query beats three hundred.
    const versionCache = new Map<string, AttendancePolicyVersionEntity[]>();

    for (const leaveType of types) {
      const rate = leaveType.accrualWorkingDays;

      // Narrowing for the type checker. The query already excluded nulls, and a rate of zero
      // or less would mean "a day per no days", which is not a policy.
      if (rate === null || rate <= 0) {
        continue;
      }

      for (const employee of eligible) {
        /*
         * One employee's failure must not stop everybody else's.
         *
         * Each person's count is independent, so a single unusable row -- a policy version
         * that cannot be resolved, a write that loses a race with a manual run -- should cost
         * that one person a night, not the whole organisation. The job is self-healing, so
         * whatever failed here is simply retried tomorrow with nothing lost.
         */
        try {
          const versions = await this.versionsFor(
            employee.attendancePolicyId ?? defaultPolicyId,
            versionCache,
          );
          const years = await this.yearsToProcess(
            employee.id,
            leaveType.id,
            countThrough,
            settings.leaveYearStartMonth,
          );

          for (const leaveYear of years) {
            const result = await this.advance({
              employee,
              leaveType,
              rate,
              leaveYear,
              countThrough,
              leaveYearStartMonth: settings.leaveYearStartMonth,
              holidayDates,
              versions,
            });

            if (result.advanced) {
              summary.advanced += 1;
            }

            summary.credited += result.credited;
          }
        } catch (error) {
          summary.failed += 1;
          this.logger.error(
            `Could not accrue ${leaveType.code} for user ${employee.id}`,
            error instanceof Error ? error.stack : String(error),
          );
        }
      }
    }

    return summary;
  }

  /**
   * Which leave years still need counting.
   *
   * Normally just the current one. The previous year is included while its row was never
   * counted through to its final day, which is what stops the last days of December being
   * lost when the job misses the turn of the year.
   *
   * Deliberately *not* every year since the employee joined. Earned days expire at the year
   * end, so opening a row for 2019 on a first run would credit days that lapsed long ago.
   */
  private async yearsToProcess(
    userId: string,
    leaveTypeId: string,
    countThrough: string,
    leaveYearStartMonth: number,
  ): Promise<number[]> {
    const current = leaveYearOf(countThrough, leaveYearStartMonth);
    const previous = await this.progress.findOne({
      where: { userId, leaveTypeId, leaveYear: current - 1 },
    });

    if (
      previous &&
      (previous.lastCountedDate === null ||
        previous.lastCountedDate < leaveYearEnd(current - 1, leaveYearStartMonth))
    ) {
      return [current - 1, current];
    }

    return [current];
  }

  /** Moves one employee's count forward for one leave type in one leave year. */
  private async advance(input: AdvanceInput): Promise<{ advanced: boolean; credited: number }> {
    const { employee, leaveType, rate, leaveYear, leaveYearStartMonth } = input;
    const nothing = { advanced: false, credited: 0 };

    if (!employee.joinedOn) {
      return nothing;
    }

    // A window never runs past the end of its own leave year, so any given count belongs to
    // exactly one year and one progress row.
    const windowEnd = minDate(input.countThrough, leaveYearEnd(leaveYear, leaveYearStartMonth));
    const yearStart = leaveYearStart(leaveYear, leaveYearStartMonth);
    /*
     * Counting starts at the joining date in the year somebody joined, and at the leave-year
     * start in every year after. One expression covers both: a joining date from an earlier
     * year is always before this year's start, so the start wins.
     */
    const countingFrom = employee.joinedOn > yearStart ? employee.joinedOn : yearStart;

    if (countingFrom > windowEnd) {
      // Joined later than the window reaches, or this leave year has not begun.
      return nothing;
    }

    const existing = await this.progress.findOne({
      where: { userId: employee.id, leaveTypeId: leaveType.id, leaveYear },
    });

    /*
     * A corrected joining date resets the count.
     *
     * Without this the stored `lastCountedDate` has already moved past the new date, so the
     * correction would never be applied. `creditedDays` is deliberately kept: a date moved
     * later reduces what is still owed without taking back what has already been given.
     */
    const stale = existing !== null && existing.countingFrom !== countingFrom;
    const countedBefore = existing === null || stale ? 0 : existing.countedWorkingDays;
    const creditedBefore = existing?.creditedDays ?? 0;
    const resumeFrom =
      existing === null || stale || existing.lastCountedDate === null
        ? countingFrom
        : maxDate(addDays(existing.lastCountedDate, 1), countingFrom);

    if (resumeFrom > windowEnd) {
      return nothing;
    }

    // Suspended: the window still moves forward, but none of it counts. That is the pause.
    const counted =
      employee.status === UserStatus.ACTIVE
        ? countOfficeWorkingDays(resumeFrom, windowEnd, input.versions, input.holidayDates)
        : 0;
    const countedTotal = countedBefore + counted;
    const credited = Math.max(0, Math.floor(countedTotal / rate) - creditedBefore);

    await this.dataSource.transaction(async (manager) => {
      const progress = manager.getRepository(LeaveAccrualProgressEntity);

      await progress.save(
        progress.create({
          ...(existing ? { id: existing.id } : {}),
          userId: employee.id,
          leaveTypeId: leaveType.id,
          leaveYear,
          countingFrom,
          lastCountedDate: windowEnd,
          countedWorkingDays: countedTotal,
          creditedDays: creditedBefore + credited,
        }),
      );

      if (credited === 0) {
        return;
      }

      /*
       * Written to the ledger as well as to the balance, because the ledger is what explains
       * a balance afterwards. `ALLOCATION` already existed for precisely this: days granted,
       * as opposed to reserved, used, or adjusted by hand.
       */
      const ledger = manager.getRepository(LeaveBalanceTransactionEntity);
      await ledger.save(
        ledger.create({
          userId: employee.id,
          leaveTypeId: leaveType.id,
          leaveYear,
          transactionType: LeaveTransactionType.ALLOCATION,
          amount: credited.toFixed(2),
          description: `Earned: 1 day per ${String(rate)} office working days`,
          // No actor. Nobody did this; the calendar did.
          createdById: null,
        }),
      );

      const balances = manager.getRepository(LeaveBalanceEntity);
      const balance = await balances.findOne({
        where: { userId: employee.id, leaveTypeId: leaveType.id, leaveYear },
      });

      if (balance) {
        await balances.increment({ id: balance.id }, 'allocatedDays', credited);

        return;
      }

      await balances.save(
        balances.create({
          userId: employee.id,
          leaveTypeId: leaveType.id,
          leaveYear,
          allocatedDays: credited.toFixed(2),
          carriedForwardDays: '0',
        }),
      );
    });

    return { advanced: counted > 0, credited };
  }

  /** Policy versions for one policy, loaded once per run. */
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

/** The first day of a leave year. 1 January with the default start month. */
export function leaveYearStart(leaveYear: number, startMonth: number): string {
  return `${String(leaveYear)}-${String(startMonth).padStart(2, '0')}-01`;
}

/** The last day of a leave year: the day before the next one begins. */
export function leaveYearEnd(leaveYear: number, startMonth: number): string {
  return addDays(leaveYearStart(leaveYear + 1, startMonth), -1);
}

function minDate(left: string, right: string): string {
  return left < right ? left : right;
}

function maxDate(left: string, right: string): string {
  return left > right ? left : right;
}

/**
 * The attendance policy version in force on a date.
 *
 * The same rule as `UsersService.resolvePolicyVersion`: a version covers a date while
 * `effectiveFrom <= date < effectiveTo`, so a boundary day belongs to the incoming version.
 * Resolved in memory here because counting a year asks this three hundred times over.
 *
 * Callers pass versions newest-first, so the first match is the one in force.
 */
export function policyVersionOn(
  versions: readonly AttendancePolicyVersionEntity[],
  date: string,
): AttendancePolicyVersionEntity | null {
  return (
    versions.find(
      (version) =>
        version.effectiveFrom <= date &&
        (version.effectiveTo === null || version.effectiveTo > date),
    ) ?? null
  );
}

/**
 * How many days in a range the office was open.
 *
 * A day counts when the policy version in force on *that date* calls its weekday a working
 * day and no holiday falls on it. Resolving per date is what keeps history stable: move the
 * working week in July and June still counts Saturdays off while August does not.
 */
export function countOfficeWorkingDays(
  from: string,
  to: string,
  versions: readonly AttendancePolicyVersionEntity[],
  holidayDates: ReadonlySet<string>,
): number {
  let count = 0;

  for (const date of datesBetween(from, to)) {
    if (holidayDates.has(date)) {
      continue;
    }

    const workingDays = policyVersionOn(versions, date)?.workingDays ?? FALLBACK_WORKING_DAYS;

    if (workingDays.includes(isoWeekday(date))) {
      count += 1;
    }
  }

  return count;
}
