import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  ApproveLeaveRequestBody,
  LeaveBalance,
  LeaveConflictGroup,
  LeaveOutcome,
  LeavePreview,
  LeavePreviewQuery,
  LeaveRequestSummary,
  LeaveTeamConflictNotice,
  LeaveType,
  LeaveEntitlementBreakdown,
  LeaveRequest as LeaveRequestResponse,
  LeaveUsageSummary,
  ResolveTeamConflictBody,
  ResolveTeamConflictResult,
} from '@repo/types';
import { LEAVE_OUTCOME_VALUES, leaveApprovalScope, Permission } from '@repo/types';
import {
  And,
  Between,
  DataSource,
  ILike,
  In,
  IsNull,
  LessThan,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  Repository,
  type EntityManager,
  type FindOptionsWhere,
} from 'typeorm';

import {
  addDays,
  businessDate,
  datesBetween,
  isoWeekday,
  leaveYearOf,
} from '../../common/time/business-date';
import {
  EmployeeTypeEntity,
  HolidayEntity,
  LeaveBalanceEntity,
  LeaveBalanceTransactionEntity,
  LeaveRequestDayEntity,
  LeaveEntitlementEntity,
  LeaveRequestEntity,
  LeaveTypeEntity,
  TeamEntity,
  UserEntity,
} from '../../database/entities';
import {
  HalfDayPeriod,
  LeaveDurationType,
  LeavePolicyVerdict,
  LeaveProposalKind,
  LeaveRequestStatus,
  LeaveTransactionType,
  LeaveUrgency,
  NonWorkingReason,
} from '../../database/enums';
import { fullName } from '../users/user.mapper';
import {
  bulkRejectRefusal,
  capacityConflicts,
  chooseHalfDayFunding,
  clusterConflicts,
  type ConflictRow,
  type ConflictStatus,
  type DaySlot,
  deductionMessage,
  type FundingCandidate,
  isDecidable,
  lockStateOf,
  monthlyAllowance,
  monthlyAllowanceMessage,
  monthlyRoomDays,
  monthOfDate,
  nextMonth,
  overlappingDates,
  sumDays,
  type TeamRequest,
  toUnits,
} from './leave-rules';
import { PENALTY } from './leave-score';
import { AuditAction, AuditService } from '../audit/audit.service';
import { NotificationEvent } from '../notifications/notification-events';
import { decidesOwn, mayDecide, mayManage } from '../users/leave-approver';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { toLeaveType } from '../configuration/configuration.service';
import { toPersonSummary } from '../users/user.mapper';
import { composeBalance } from './balance-arithmetic';
import {
  cancellationOutcome,
  isCancellationPending,
  publishedLeaveStatus,
} from './cancellation-state';
import {
  type LeaveTypePolicy,
  noticeGiven,
  outOfPolicyReason,
  policyVerdict,
} from './leave-policy';
import { isCancellationProposed, isProposalPending, proposalOutcome } from './proposal-state';
import { leaveYearStart } from './working-calendar';
import { UsersService } from '../users/users.service';

/** Statuses that hold or consume balance, and so block an overlapping request. */
const ACTIVE_STATUSES = [LeaveRequestStatus.PENDING, LeaveRequestStatus.APPROVED];

/** The reason a bulk team-conflict rejection records when HR gives none. */
export const TEAM_CAPACITY_REJECTION_REASON =
  "Team leave capacity reached; another team member's leave was approved.";

/** The exact warning an employee is shown when a team-mate is already approved on their dates. */
export const TEAM_CONFLICT_WARNING =
  'One of your team members is already on leave on your selected date. Please coordinate with your team before submitting your request.';

/** Default window the team conflict view covers, in days from today. */
const CONFLICT_WINDOW_DAYS = 90;

/**
 * Serialises leave operations on one key for the rest of the transaction.
 *
 * Two keys, one per kind, so an employee's lock and a team's can never collide on a hash. A
 * transaction-scoped advisory lock is released by the commit or rollback itself, so there is
 * nothing to forget to unlock. It is what makes "read the balance, then write" safe: two
 * submissions by one person, or two approvals in one team, run one after the other instead of
 * both reading the state before either has written.
 *
 * Always taken before any row lock, users before teams, so two transactions can never wait on
 * each other in opposite orders.
 */
async function advisoryLock(
  manager: EntityManager,
  kind: 'leave-user' | 'leave-team',
  key: string,
): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [kind, key]);
}

/** A refusal the evaluation found, with the HTTP shape it is raised as. */
interface Blocker {
  code: string;
  message: string;
  status: 'BAD_REQUEST' | 'CONFLICT' | 'FORBIDDEN' | 'NOT_FOUND';
}

function raise(blocker: Blocker): never {
  const body = { code: blocker.code, message: blocker.message };

  switch (blocker.status) {
    case 'BAD_REQUEST':
      throw new BadRequestException(body);
    case 'FORBIDDEN':
      throw new ForbiddenException(body);
    case 'NOT_FOUND':
      throw new NotFoundException(body);
    case 'CONFLICT':
      throw new ConflictException(body);
  }
}

/** One date of a request, as the rules want it. */
function slotOf(
  day: { leaveDate: string; dayFraction: string | number },
  halfDayPeriod: HalfDayPeriod | null,
): DaySlot {
  return { leaveDate: day.leaveDate, dayFraction: Number(day.dayFraction), halfDayPeriod };
}

/** Refuses anything but `OPEN`, with the reason the employee or HR is shown. */
function assertOpen(request: LeaveRequestEntity, today: string, action: string): void {
  const state = lockStateOf(request.startDate, request.endDate, today);

  if (state === 'OPEN') {
    return;
  }

  throw new ConflictException({
    code: state === 'HISTORICAL' ? 'LEAVE_HISTORICAL' : 'LEAVE_IN_PROGRESS',
    message:
      state === 'HISTORICAL'
        ? `This leave is in the past, so it can no longer be ${action}. It stays in the history as it is.`
        : `This leave has already started, so it can no longer be ${action}: the days already taken cannot be changed.`,
  });
}

/** Refuses a decision on a request whose every date has passed. */
function assertDecidable(request: LeaveRequestEntity, today: string): void {
  if (isDecidable(lockStateOf(request.startDate, request.endDate, today))) {
    return;
  }

  throw new ConflictException({
    code: 'LEAVE_HISTORICAL',
    message:
      'Every date of this request has passed, so it can no longer be approved or rejected. It stays in the history as it is.',
  });
}

/**
 * The notice policy a leave type carries, as the pure rules want it.
 *
 * A two-line adapter rather than passing the whole entity into `leave-policy.ts`, so the
 * arithmetic stays testable against three plain numbers and knows nothing about TypeORM.
 */
function policyOf(leaveType: LeaveTypeEntity): LeaveTypePolicy {
  return { autoApproval: leaveType.autoApproval, policyTiers: leaveType.policyTiers ?? [] };
}

/** Where a request stands against the policy, and why, in the one shape both callers store. */
interface PolicyAssessment {
  verdict: LeavePolicyVerdict;
  reason: string | null;
}

/** A draft, which has been filed with nobody and so has nothing to be measured against yet. */
const NOT_ASSESSED: PolicyAssessment = {
  verdict: LeavePolicyVerdict.NOT_ASSESSED,
  reason: null,
};

/** Fields an owner may change while a request is still a draft or pending. */
export interface UpdateLeaveRequestInput {
  leaveTypeId?: string;
  startDate?: string;
  endDate?: string;
  reason?: string;
  urgency?: LeaveUrgency;
  durationType?: LeaveDurationType;
  halfDayPeriod?: HalfDayPeriod | null;
}

export interface CreateLeaveRequestInput {
  userId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  reason: string;
  urgency?: LeaveUrgency;
  /** Defaults to a full day per working date. */
  durationType?: LeaveDurationType;
  halfDayPeriod?: HalfDayPeriod | null;
  /** False leaves the request as a draft, which holds no balance. */
  submit: boolean;
}

/** What a request would be, before or as it is filed. */
interface RequestShape {
  userId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  durationType: LeaveDurationType;
  halfDayPeriod: HalfDayPeriod | null;
}

/**
 * Everything the rules say about a request, gathered once.
 *
 * Submission, a draft being sent, an edit and the form's preview all build this through
 * {@link LeaveService.evaluate}, which is what keeps the four from disagreeing about the same
 * dates.
 */
interface Evaluation {
  leaveType: LeaveTypeEntity | null;
  leaveYear: number;
  days: { leaveDate: string; dayFraction: number; nonWorkingReason: NonWorkingReason | null }[];
  slots: DaySlot[];
  requestedDays: number;
  /** Who pays: the requested type, or for a half day the chosen funder. Null if nobody can. */
  charged: { id: string; name: string; code: string } | null;
  passedOver: string[];
  allFunders: string[];
  balance: { leaveTypeName: string; availableDays: number; afterDays: number } | null;
  monthly: LeavePreview['monthlyAllowance'];
  assessment: PolicyAssessment;
  teamConflict: LeaveTeamConflictNotice | null;
  /** Refusals that apply to a draft too: the shape of the request itself. */
  structural: Blocker[];
  /** Refusals that apply only once it is filed: balance and allowance. */
  filing: Blocker[];
}

export interface ListLeaveRequestsOptions {
  userId?: string | undefined;
  /**
   * The people whose requests the caller may see at all, or undefined for everybody.
   *
   * Applied on top of `userId`, not instead of it: a manager asking for one report gets that
   * report, and asking for somebody else's gets nothing rather than a refusal, which is the
   * same shape the list has always had for an employee reading their own.
   */
  visibleUserIds?: readonly string[] | undefined;
  /**
   * Everybody's requests but this person's, and none of anybody's drafts.
   *
   * The shape of the "employee leaves" page: what the people you oversee asked for, kept
   * apart from your own, which have a page of their own. Drafts are left out because a
   * draft was never asked for -- nobody was told about it, and it is not history yet.
   */
  othersThan?: string | undefined;
  /** A name fragment, matched case-insensitively against first and last names. */
  search?: string | undefined;
  status?: LeaveRequestStatus | undefined;
  /**
   * A finer answer than `status`, and the one the history's cards are built from.
   *
   * Given, it replaces `status` entirely rather than narrowing it: the two would otherwise
   * be able to contradict each other, and an outcome already names a status.
   */
  outcome?: LeaveOutcome | undefined;
  /**
   * When the request was filed, as a half-open window: `filedFrom` inclusive, `filedTo`
   * exclusive.
   *
   * Separate from `from`/`to`, which are about the absence itself. Two consecutive windows
   * can be asked for without a request falling into both or into neither, which is what an
   * export of one day of a sectioned history needs.
   */
  filedFrom?: string | undefined;
  filedTo?: string | undefined;
  leaveTypeId?: string | undefined;
  /** Inclusive window, matched by overlap. Either end stands on its own. */
  from?: string | undefined;
  to?: string | undefined;
  page: number;
  pageSize: number;
}

/**
 * The rows one outcome covers.
 *
 * Stated once, here, because the same rule has to decide which requests a card counts and
 * which requests clicking it lists -- and a card whose number disagrees with the rows it
 * opens is worse than no card.
 *
 * Both of the pairs are told apart by a column that is already there. Approved leave carries
 * `autoApproved`, which says whether the policy let it through or a person agreed to it. And
 * `reviewedAt` is set the moment anything is decided, the policy's own approvals included, so
 * on a cancelled row it answers "had this ever been granted": a request cancelled before
 * anybody ruled on it was withdrawn, and one cancelled afterwards was leave somebody had
 * already been told they were having.
 */
export function outcomeWhere(outcome: LeaveOutcome): FindOptionsWhere<LeaveRequestEntity> {
  switch (outcome) {
    case 'PENDING':
      return { status: LeaveRequestStatus.PENDING };
    case 'AUTO_APPROVED':
      return { status: LeaveRequestStatus.APPROVED, autoApproved: true };
    case 'APPROVED':
      return { status: LeaveRequestStatus.APPROVED, autoApproved: false };
    case 'REJECTED':
      return { status: LeaveRequestStatus.REJECTED };
    case 'CANCELLED':
      return { status: LeaveRequestStatus.CANCELLED, reviewedAt: Not(IsNull()) };
    case 'WITHDRAWN':
      return { status: LeaveRequestStatus.CANCELLED, reviewedAt: IsNull() };
  }
}

/**
 * The half-open window on when a request was filed, as a `where` fragment.
 *
 * Half-open -- `from` inclusive, `to` exclusive -- so that "yesterday" and "today" can be
 * asked for one after the other with no request in both and none in the gap between them,
 * which is exactly what an export of one day's card has to promise.
 */
function filedWhen(
  from: string | undefined,
  to: string | undefined,
): FindOptionsWhere<LeaveRequestEntity> {
  if (from && to) {
    return { appliedAt: And(MoreThanOrEqual(new Date(from)), LessThan(new Date(to))) };
  }

  if (from) {
    return { appliedAt: MoreThanOrEqual(new Date(from)) };
  }

  if (to) {
    return { appliedAt: LessThan(new Date(to)) };
  }

  return {};
}

const REQUEST_RELATIONS = {
  // The manager rides along so a screen can say who oversees the leave without asking again,
  // and the team so it can say which team's capacity the leave counts against.
  user: {
    department: true,
    designation: true,
    team: true,
    manager: { department: true, designation: true },
  },
  leaveType: true,
  chargedLeaveType: true,
  projectedChargedLeaveType: true,
  reviewedBy: { department: true, designation: true },
  cancellationReviewedBy: { department: true, designation: true },
  handoverMarkedBy: { department: true, designation: true },
  proposedBy: { department: true, designation: true },
  capacityOverrideBy: { department: true, designation: true },
  days: true,
} as const;

/**
 * Leave requests, balances, and the approval workflow.
 *
 * Balances are never stored as a running total. `leave_balances` holds only what was
 * granted; days held and days consumed are derived from the requests themselves, and
 * every movement is also written to `leave_balance_transactions` so that any balance can
 * be explained by the operations that produced it. Each status change and the ledger row
 * it implies are written in one transaction.
 */
/**
 * Whoever is acting on somebody else's request: who they are, and what they may do.
 *
 * The permissions travel with the id because "may this person decide this" is no longer a
 * question the guard can finish answering. The guard lets through anybody who may approve
 * *something*; which requests those are depends on the organisation chart, and only the
 * service can see that.
 */
export interface LeaveApprover {
  id: string;
  permissions: readonly Permission[];
}

@Injectable()
export class LeaveService {
  constructor(
    @InjectRepository(LeaveRequestEntity)
    private readonly requests: Repository<LeaveRequestEntity>,
    @InjectRepository(LeaveBalanceEntity)
    private readonly balances: Repository<LeaveBalanceEntity>,
    @InjectRepository(LeaveBalanceTransactionEntity)
    private readonly ledger: Repository<LeaveBalanceTransactionEntity>,
    @InjectRepository(LeaveTypeEntity)
    private readonly leaveTypes: Repository<LeaveTypeEntity>,
    @InjectRepository(HolidayEntity)
    private readonly holidays: Repository<HolidayEntity>,
    @InjectRepository(EmployeeTypeEntity)
    private readonly employeeTypes: Repository<EmployeeTypeEntity>,
    @InjectRepository(LeaveEntitlementEntity)
    private readonly entitlements: Repository<LeaveEntitlementEntity>,
    private readonly users: UsersService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * A user's balance for every active leave type in a leave year.
   *
   * Returns a row per type even when no balance was ever opened, so the dashboard shows
   * a complete card rather than silently omitting an entitlement nobody has used yet.
   */
  async balancesFor(
    userId: string,
    leaveYear?: number,
    /**
     * Read through this transaction, when the caller holds one.
     *
     * Submission and approval read the balance after taking the employee's lock and must see
     * exactly what that lock protects, including anything written earlier in the same
     * transaction.
     */
    manager?: EntityManager,
  ): Promise<LeaveBalance[]> {
    const year = leaveYear ?? (await this.currentLeaveYear());
    const requestRepository = manager ? manager.getRepository(LeaveRequestEntity) : this.requests;
    const ledgerRepository = manager
      ? manager.getRepository(LeaveBalanceTransactionEntity)
      : this.ledger;
    const today = businessDate(await this.settings.timezone());
    const allowed = await this.allowedLeaveTypeIds(userId);
    const allTypes = await this.leaveTypes.find({
      where: { isActive: true },
      order: { displayOrder: 'ASC' },
    });
    /*
     * A balance is only shown for leave the employee could actually take.
     *
     * A probationer seeing an Annual Leave card reading zero would be told, wrongly, that
     * they have run out -- when the truth is that the type is not open to them at all.
     */
    const types = allTypes.filter((type) => !allowed || allowed.has(type.id));
    /*
     * A restricted employee is one still serving a qualifying period.
     *
     * `allowed` is non-null exactly when their employee type limits which leave they may
     * apply for, which today is Probation and Intern -- the same rule that leaves them with
     * sick leave alone. Reusing it here is what keeps the reduced allowance and the
     * restricted list from ever describing different people.
     */
    const qualifying = allowed !== null;
    const stored = await this.balances.find({ where: { userId, leaveYear: year } });

    // Days consumed and days held are read from the requests themselves rather than by
    // netting ledger rows against each other. A reservation released on approval and the
    // days then charged are two separate ledger movements, so summing them by type would
    // report a request as both reserved and used. The requests are the unambiguous
    // source for the breakdown; the ledger remains the record of how it got there.
    //
    // Read by the balance that pays -- `chargedLeaveTypeId` -- not by the type asked for, so a
    // half day of casual leave paid from annual leave reduces annual leave. A pending request
    // whose every date has passed can no longer be decided, so it holds nothing.
    const requests = (
      await requestRepository.find({
        where: { userId, leaveYear: year, status: In(ACTIVE_STATUSES) },
        select: { chargedLeaveTypeId: true, status: true, requestedDays: true, endDate: true },
      })
    ).filter(
      (request) => request.status !== LeaveRequestStatus.PENDING || request.endDate >= today,
    );
    const adjustments = await ledgerRepository.find({
      where: { userId, leaveYear: year, transactionType: LeaveTransactionType.ADJUSTMENT },
    });
    // How far the accrual job has counted, for the types that earn rather than being granted.
    // Read here so one balance request answers both "how many days" and "how close to the
    // next one", which is what stops a number that grows on its own looking arbitrary.
    const entitlementRows = await this.entitlements.find({ where: { userId, leaveYear: year } });

    const storedByType = new Map(stored.map((balance) => [balance.leaveTypeId, balance]));
    const entitlementByType = new Map(entitlementRows.map((row) => [row.leaveTypeId, row]));

    return types.map((type) => {
      const balance = storedByType.get(type.id);
      const accrualRate = type.accrualWorkingDays;
      const accrues = accrualRate !== null && accrualRate > 0;

      const daysWith = (status: LeaveRequestStatus): number =>
        sumDays(
          requests
            .filter(
              (request) => request.chargedLeaveTypeId === type.id && request.status === status,
            )
            .map((request) => Number(request.requestedDays)),
        );

      // The arithmetic is `composeBalance`, which is pure and tested on its own: which
      // allocation applies, what counts as taken, and what is therefore left.
      const figures = composeBalance({
        defaultDays: Number(type.defaultDays),
        probationDefaultDays:
          type.probationDefaultDays === null ? null : Number(type.probationDefaultDays),
        qualifying,
        accruedDays: Number(balance?.allocatedDays ?? 0),
        manualAllocated:
          balance?.manualAllocatedDays == null ? null : Number(balance.manualAllocatedDays),
        carriedForward: Number(balance?.carriedForwardDays ?? 0),
        accrues,
        approvedDays: daysWith(LeaveRequestStatus.APPROVED),
        pendingDays: daysWith(LeaveRequestStatus.PENDING),
        openingUsed: Number(balance?.openingUsedDays ?? 0),
        adjustments: adjustments
          .filter((entry) => entry.leaveTypeId === type.id)
          .reduce((total, entry) => total + Number(entry.amount), 0),
      });

      return {
        leaveTypeId: type.id,
        leaveTypeName: type.name,
        leaveTypeCode: type.code,
        color: type.color,
        leaveYear: year,
        ...figures,
        entitlement: accrues
          ? toEntitlementBreakdown(accrualRate, entitlementByType.get(type.id) ?? null)
          : null,
      };
    });
  }

  /**
   * The leave types this employee may apply for, or null when they may apply for any.
   *
   * Null rather than "every id" on purpose: the unrestricted case is the common one, and a
   * set built from the whole table would have to be rebuilt every time a leave type was
   * added. Null says "do not filter", which is both cheaper and what the empty join table
   * actually means.
   *
   * The restriction lives on the employee *type*, so a probationer is limited because their
   * employment says so, not because anything here knows what probation is. Widening it to
   * include unpaid leave is a row, not a release.
   */
  private async allowedLeaveTypeIds(userId: string): Promise<ReadonlySet<string> | null> {
    const user = await this.users.getById(userId);

    if (!user.employeeTypeId) {
      return null;
    }

    const employeeType = await this.employeeTypes.findOne({
      where: { id: user.employeeTypeId },
      relations: { allowedLeaveTypes: true },
    });

    if (!employeeType || employeeType.allowedLeaveTypes.length === 0) {
      return null;
    }

    return new Set(employeeType.allowedLeaveTypes.map((type) => type.id));
  }

  /**
   * The leave types this employee may actually apply for.
   *
   * The request form asks this rather than the configuration list, which is every type the
   * organisation has. Offering a probationer a choice the server will refuse is worse than
   * not offering it: they fill the form in before finding out.
   */
  async availableLeaveTypes(userId: string): Promise<LeaveType[]> {
    const allowed = await this.allowedLeaveTypeIds(userId);
    const types = await this.leaveTypes.find({
      where: { isActive: true },
      order: { displayOrder: 'ASC', name: 'ASC' },
    });

    return types.filter((type) => !allowed || allowed.has(type.id)).map(toLeaveType);
  }

  async findOne(id: string): Promise<LeaveRequestResponse> {
    const request = await this.requests.findOne({ where: { id }, relations: REQUEST_RELATIONS });

    if (!request) {
      throw new NotFoundException('Leave request not found.');
    }

    return toLeaveRequestResponse(request, await this.today());
  }

  /** Today in the organisation's timezone, which every lock and allowance is judged by. */
  private async today(): Promise<string> {
    return businessDate(await this.settings.timezone());
  }

  /**
   * Leave requests, filtered and paged. The history screens and the CSV export both read it.
   *
   * The date filter is an overlap rather than a containment: a request counts as being in the
   * window when it starts on or before the end of it and ends on or after the beginning. A
   * leave running 28 August to 3 September belongs to September as much as to August, and
   * matching on the start date alone would hide precisely the requests that cross the
   * boundary somebody is asking about.
   */
  async list(
    options: ListLeaveRequestsOptions,
  ): Promise<{ items: LeaveRequestResponse[]; total: number }> {
    const visible = options.visibleUserIds;

    // A caller who may see nobody's requests gets an empty page, not an unfiltered one:
    // `In([])` is read by some drivers as no constraint at all.
    if (visible?.length === 0) {
      return { items: [], total: 0 };
    }

    // A named person outside the visible set is nothing to show, not a way round the set.
    if (visible && options.userId && !visible.includes(options.userId)) {
      return { items: [], total: 0 };
    }

    const others = options.othersThan;

    // The reader's own row is never on the "others" page, even when they ask for it by id.
    if (others && options.userId === others) {
      return { items: [], total: 0 };
    }

    const base: FindOptionsWhere<LeaveRequestEntity> = {
      ...(options.userId
        ? { userId: options.userId }
        : visible
          ? { userId: In(visible.filter((id) => id !== others)) }
          : others
            ? { userId: Not(others) }
            : {}),
      ...(options.outcome
        ? outcomeWhere(options.outcome)
        : options.status
          ? { status: options.status }
          : others
            ? { status: Not(LeaveRequestStatus.DRAFT) }
            : {}),
      ...(options.leaveTypeId ? { leaveTypeId: options.leaveTypeId } : {}),
      ...(options.to ? { startDate: LessThanOrEqual(options.to) } : {}),
      ...(options.from ? { endDate: MoreThanOrEqual(options.from) } : {}),
      ...filedWhen(options.filedFrom, options.filedTo),
    };

    // A name search is an OR across two columns, which TypeORM expresses as two `where`
    // objects sharing the rest of the filter.
    const search = options.search?.trim();
    const where: FindOptionsWhere<LeaveRequestEntity> | FindOptionsWhere<LeaveRequestEntity>[] =
      search
        ? [
            { ...base, user: { firstName: ILike(`%${search}%`) } },
            { ...base, user: { lastName: ILike(`%${search}%`) } },
          ]
        : base;

    const [items, total] = await this.requests.findAndCount({
      where,
      relations: REQUEST_RELATIONS,
      /*
       * Most recently filed first.
       *
       * Not the queue's order, which puts emergencies at the top: that belongs to `pending`,
       * where the list is work waiting to be done and urgency decides what to look at first.
       * And not by the leave's own dates either: a history is opened after "somebody just
       * asked for leave", and the request just filed has to be the first row whatever dates
       * it is for -- sorted by start date, a sick day filed today for tomorrow sat on page
       * two beneath a holiday filed last week for December.
       */
      order: { createdAt: 'DESC', startDate: 'DESC' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    });

    const today = await this.today();

    return { items: items.map((item) => toLeaveRequestResponse(item, today)), total };
  }

  /**
   * How the same filtered history breaks down, for the cards that sit above it.
   *
   * Counted here rather than on the page the client is showing, which is the whole reason it
   * exists: a card saying "3 pending" above a list paged twenty at a time has to mean three
   * in total. Each outcome is counted with the caller's own filters applied except the
   * outcome itself, so the numbers say what clicking each card would produce.
   *
   * Six counts rather than one grouped query, because the filter can be a name search -- an
   * OR across two columns expressed as two `where` objects -- and counting each outcome
   * through exactly the same builder the list uses is what stops a card disagreeing with the
   * rows it opens.
   */
  async summary(options: ListLeaveRequestsOptions): Promise<LeaveRequestSummary> {
    const counts = await Promise.all(
      LEAVE_OUTCOME_VALUES.map(async (outcome) => {
        const { total } = await this.list({ ...options, outcome, page: 1, pageSize: 1 });

        return [outcome, total] as const;
      }),
    );

    const byOutcome = Object.fromEntries(counts) as LeaveRequestSummary['byOutcome'];

    return {
      total: Object.values(byOutcome).reduce((sum, count) => sum + count, 0),
      byOutcome,
    };
  }

  /**
   * The approval queue for one reviewer, holding only what they may actually decide.
   *
   * Two things narrow it, and both exist for the same reason: a row offering Approve and
   * Decline that the server will refuse reads as a task waiting to be done, and the only way
   * to discover otherwise is to click and be told no.
   *
   * The first is scope. HR and administrators see the whole organisation; a team lead sees
   * their own members and nobody else. The second is the reviewer's own request, which every
   * decision path refuses -- nobody signs off their own absence. Excluded rather than shown
   * disabled, because it is not this person's queue item at all: it belongs to whoever
   * reviews it, and they see it in theirs. The requester still sees it on their own Leaves
   * page, where it is their pending request rather than a decision.
   */
  async pending(actor: LeaveApprover, limit = 20): Promise<LeaveRequestResponse[]> {
    const mine = await this.queueScope(actor);

    if (!mine) {
      return [];
    }

    const today = await this.today();
    const items = await this.requests.find({
      /*
       * Two things need a decision, and they belong in one queue.
       *
       * A request waiting to be approved, and an approved leave whose cancellation is waiting
       * to be ruled on. Keeping the second in a queue of its own would mean a decision nobody
       * was looking at -- and the employee is waiting on it either way, since their days stay
       * spent until it is answered.
       */
      //
      // A pending request whose every date has passed is not in the queue: it can no longer be
      // decided, so offering Approve and Decline on it would be a task nobody can complete.
      where: [
        { status: LeaveRequestStatus.PENDING, endDate: MoreThanOrEqual(today), ...mine },
        {
          status: LeaveRequestStatus.APPROVED,
          cancellationRequestedAt: Not(IsNull()),
          cancellationReviewedAt: IsNull(),
          ...mine,
        },
      ],
      relations: REQUEST_RELATIONS,
      order: { urgency: 'ASC', createdAt: 'ASC' },
      take: limit,
    });

    return items.map((item) => toLeaveRequestResponse(item, today));
  }

  /**
   * Approved leave this person oversees: their reports', and, for HR, that of anybody with no
   * manager named.
   *
   * The list a manager works from. Leave that approved itself never passed through their
   * queue, so without this it would exist only as a bell notification and a row on somebody
   * else's Leaves page -- and the handover question, which is theirs to answer, would have
   * nowhere to be asked. Recent past included, because a handover is often confirmed after
   * the leave rather than before it.
   */
  async overseen(actor: LeaveApprover, limit = 50): Promise<LeaveRequestResponse[]> {
    const people = await this.overseenIds(actor);

    if (people.length === 0) {
      return [];
    }

    const mine = { userId: In(people) };
    const timezone = await this.settings.timezone();
    // Thirty days back: long enough to answer last month's handover, short enough that the
    // list is this season's leave rather than a history.
    const since = addDays(businessDate(timezone), -30);

    const items = await this.requests.find({
      where: { status: LeaveRequestStatus.APPROVED, endDate: MoreThanOrEqual(since), ...mine },
      relations: REQUEST_RELATIONS,
      order: { startDate: 'ASC' },
      take: limit,
    });

    const today = businessDate(timezone);

    return items.map((item) => toLeaveRequestResponse(item, today));
  }

  /**
   * Whose requests this person may read on the history page, or null for everybody's.
   *
   * Null is `leave:read:any`: HR and the administrators see the whole organisation. Anybody
   * else sees the people they oversee, plus themselves -- a manager's own history is theirs
   * whatever else they hold. Somebody who oversees nobody gets an empty list, and the list
   * endpoint turns that into an empty page rather than everybody's.
   */
  async visibleUserIds(actor: LeaveApprover): Promise<string[] | null> {
    if (actor.permissions.includes(Permission.LEAVE_READ_ANY)) {
      return null;
    }

    return [...new Set([actor.id, ...(await this.overseenIds(actor))])];
  }

  /** Whether this actor oversees this employee's leave, for a read the guard cannot judge. */
  async oversees(actor: LeaveApprover, employeeId: string): Promise<boolean> {
    return mayManage(actor.id, employeeId, await this.users.managerIdOf(employeeId));
  }

  /**
   * The people whose leave this actor oversees: their reports, and nobody else.
   *
   * *Not* the whole organisation for HR, and not the unmanaged either. Holding the approval
   * capability does not make somebody anybody's manager, and the handover, the suggested
   * dates and the manager's cancellation are a manager's alone. The list, the history page
   * and the oversight rule all read this one answer so they cannot disagree about who that is.
   */
  private async overseenIds(actor: LeaveApprover): Promise<string[]> {
    if (leaveApprovalScope(actor.permissions) === 'NONE') {
      return [];
    }

    return this.users.reportIdsOf(actor.id);
  }

  /**
   * How many requests this reviewer can actually act on.
   *
   * Counted the same way the queue is filtered, so the metric above the table and the rows in
   * it cannot disagree. "Pending leaves: 2" over a single row looks like a bug even when both
   * numbers are defensible on their own.
   */
  async countPending(actor: LeaveApprover): Promise<number> {
    const mine = await this.queueScope(actor);

    if (!mine) {
      return 0;
    }

    // Both branches of the queue above, or the badge would undercount the cancellations
    // sitting in it -- and a count that disagrees with the rows reads as a bug in both.
    return this.requests.countBy([
      { status: LeaveRequestStatus.PENDING, endDate: MoreThanOrEqual(await this.today()), ...mine },
      {
        status: LeaveRequestStatus.APPROVED,
        cancellationRequestedAt: Not(IsNull()),
        cancellationReviewedAt: IsNull(),
        ...mine,
      },
    ]);
  }

  /**
   * What the rules say about a request, without filing anything.
   *
   * The request form shows this as the employee fills it in: how many days, which balance
   * pays (and so, for a half day, whether casual or annual leave), what the monthly cap
   * leaves, whether the notice policy is met and what that costs, and who in their team is
   * already away. Submission evaluates the same way inside its transaction, so what the form
   * promised and what the server enforces are one calculation.
   */
  async preview(userId: string, query: LeavePreviewQuery): Promise<LeavePreview> {
    const durationType = query.durationType ?? LeaveDurationType.FULL_DAY;
    const evaluation = await this.evaluate(
      {
        userId,
        leaveTypeId: query.leaveTypeId,
        startDate: query.startDate,
        endDate: durationType === LeaveDurationType.HALF_DAY ? query.startDate : query.endDate,
        durationType,
        halfDayPeriod: query.halfDayPeriod ?? null,
      },
      { appliedOn: await this.today() },
    );

    return {
      requestedDays: evaluation.requestedDays,
      durationType,
      halfDayPeriod:
        durationType === LeaveDurationType.HALF_DAY ? (query.halfDayPeriod ?? null) : null,
      chargedLeaveType: evaluation.charged,
      deductionMessage: deductionMessage({
        halfDay: durationType === LeaveDurationType.HALF_DAY,
        requestedTypeName: evaluation.leaveType?.name ?? 'this leave type',
        charged: evaluation.charged ? { leaveTypeName: evaluation.charged.name } : null,
        requestedDays: evaluation.requestedDays,
        passedOver: evaluation.passedOver,
        allFunders: evaluation.allFunders,
      }),
      balance: evaluation.balance,
      monthlyAllowance: evaluation.monthly,
      policy: {
        verdict: evaluation.assessment.verdict,
        reason: evaluation.assessment.reason,
        scoreImpact:
          evaluation.assessment.verdict === LeavePolicyVerdict.OUT_OF_POLICY
            ? PENALTY.outOfPolicyRequest
            : 0,
      },
      teamConflict: evaluation.teamConflict,
      blockers: [...evaluation.structural, ...evaluation.filing].map(({ code, message }) => ({
        code,
        message,
      })),
    };
  }

  /**
   * Creates a request, either as a draft or submitted.
   *
   * Submitted, it always waits for HR. Nothing is approved here whatever the notice policy
   * says: the verdict is recorded so HR can see it and the score can read it, and the request
   * goes to the queue. Submitting reserves the days -- against the balance that will pay --
   * so a second request cannot be filed against balance the first one is already holding.
   *
   * Every check and the insert run inside one transaction holding the employee's lock, so two
   * submissions sent at once are evaluated one after the other: the second sees the first's
   * reservation and its share of the monthly allowance, instead of both passing on a balance
   * read before either was written.
   */
  async create(input: CreateLeaveRequestInput): Promise<LeaveRequestResponse> {
    const durationType = input.durationType ?? LeaveDurationType.FULL_DAY;
    const shape: RequestShape = {
      userId: input.userId,
      leaveTypeId: input.leaveTypeId,
      startDate: input.startDate,
      endDate: durationType === LeaveDurationType.HALF_DAY ? input.startDate : input.endDate,
      durationType,
      halfDayPeriod:
        durationType === LeaveDurationType.HALF_DAY ? (input.halfDayPeriod ?? null) : null,
    };

    if (
      durationType === LeaveDurationType.HALF_DAY &&
      input.endDate &&
      input.endDate !== input.startDate
    ) {
      throw new BadRequestException({
        code: 'LEAVE_HALF_DAY_SINGLE_DATE',
        message: 'A half day covers a single date. Choose the same start and end date.',
      });
    }

    let filed: Evaluation | null = null;

    const id = await this.dataSource.transaction(async (manager) => {
      await advisoryLock(manager, 'leave-user', input.userId);

      const today = await this.today();
      const evaluation = await this.evaluate(shape, { appliedOn: today, manager });

      for (const blocker of input.submit
        ? [...evaluation.structural, ...evaluation.filing]
        : evaluation.structural) {
        raise(blocker);
      }

      const leaveType = evaluation.leaveType;

      // Unreachable: a missing type is a structural blocker and was raised above.
      if (!leaveType) {
        throw new NotFoundException('Leave type not found or no longer available.');
      }

      const assessment = input.submit ? evaluation.assessment : NOT_ASSESSED;
      const charged = evaluation.charged?.id ?? leaveType.id;
      const user = await manager.getRepository(UserEntity).findOneByOrFail({ id: input.userId });

      const requests = manager.getRepository(LeaveRequestEntity);
      const request = await requests.save(
        requests.create({
          userId: input.userId,
          leaveTypeId: leaveType.id,
          chargedLeaveTypeId: charged,
          projectedChargedLeaveTypeId: input.submit ? charged : null,
          leaveYear: evaluation.leaveYear,
          startDate: shape.startDate,
          endDate: shape.endDate,
          durationType: shape.durationType,
          halfDayPeriod: shape.halfDayPeriod,
          requestedDays: evaluation.requestedDays.toFixed(2),
          urgency: input.urgency ?? LeaveUrgency.REGULAR,
          reason: input.reason,
          status: input.submit ? LeaveRequestStatus.PENDING : LeaveRequestStatus.DRAFT,
          appliedAt: input.submit ? new Date() : null,
          policyVerdict: assessment.verdict,
          outOfPolicyReason: assessment.reason,
          autoApproved: false,
          teamId: user.teamId,
        }),
      );

      await this.saveDays(manager, request.id, evaluation.days);

      if (input.submit) {
        filed = evaluation;
        await this.writeLedger(
          manager,
          request,
          LeaveTransactionType.RESERVED,
          -evaluation.requestedDays,
          charged,
        );
        await this.audit.record(
          {
            actorUserId: input.userId,
            action: AuditAction.LEAVE_SUBMITTED,
            entityType: 'leave_request',
            entityId: request.id,
            newValues: {
              requestedDays: evaluation.requestedDays,
              startDate: shape.startDate,
              endDate: shape.endDate,
              durationType: shape.durationType,
              halfDayPeriod: shape.halfDayPeriod,
              projectedChargedLeaveTypeId: charged,
              policyVerdict: assessment.verdict,
              teamConflict: evaluation.teamConflict
                ? {
                    approved: evaluation.teamConflict.approved.length,
                    pending: evaluation.teamConflict.pending.length,
                  }
                : null,
            },
          },
          manager,
        );
      }

      return request.id;
    });

    const response = await this.findOne(id);

    if (filed) {
      // A draft holds nothing and has been shown to nobody, so there is nothing to announce.
      this.announceSubmission(response, (filed as Evaluation).teamConflict);
    }

    return response;
  }

  /**
   * Edits a request that has not been decided yet.
   *
   * Only the owner, only while it is a draft or still pending, and only while none of it has
   * happened: an edit to leave that has started would rewrite days already taken. A pending
   * request is holding days, so the reservation is released and rewritten at the new amount
   * -- and against the new paying balance -- inside the same transaction, under the
   * employee's lock, with the same checks a fresh submission gets.
   */
  async update(
    id: string,
    input: UpdateLeaveRequestInput,
    actorUserId: string,
  ): Promise<LeaveRequestResponse> {
    await this.dataSource.transaction(async (manager) => {
      await advisoryLock(manager, 'leave-user', actorUserId);

      const request = await this.lockForTransition(manager, id, [
        LeaveRequestStatus.DRAFT,
        LeaveRequestStatus.PENDING,
      ]);

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('You may only edit your own request.');
      }

      const today = await this.today();
      const wasPending = request.status === LeaveRequestStatus.PENDING;

      if (wasPending) {
        assertOpen(request, today, 'edited');
      }

      const durationType = input.durationType ?? request.durationType;
      const startDate = input.startDate ?? request.startDate;
      const shape: RequestShape = {
        userId: request.userId,
        leaveTypeId: input.leaveTypeId ?? request.leaveTypeId,
        startDate,
        endDate:
          durationType === LeaveDurationType.HALF_DAY
            ? startDate
            : (input.endDate ?? request.endDate),
        durationType,
        halfDayPeriod:
          durationType === LeaveDurationType.HALF_DAY
            ? input.halfDayPeriod === undefined
              ? request.halfDayPeriod
              : input.halfDayPeriod
            : null,
      };

      /*
       * Notice is counted from when they first applied, not from today, or an edit would
       * shrink the warning they actually gave. The approval path is never re-routed: a
       * pending request stays pending whatever the new dates say.
       */
      const evaluation = await this.evaluate(shape, {
        appliedOn: wasPending
          ? businessDate(await this.settings.timezone(), request.appliedAt ?? new Date())
          : today,
        manager,
        excludeRequestId: id,
      });

      for (const blocker of wasPending
        ? [...evaluation.structural, ...evaluation.filing]
        : evaluation.structural) {
        raise(blocker);
      }

      const charged = evaluation.charged?.id ?? shape.leaveTypeId;

      if (wasPending) {
        // Released against whatever was paying before, which may not be what pays now.
        await this.writeLedger(
          manager,
          request,
          LeaveTransactionType.REVERSAL,
          Number(request.requestedDays),
        );
      }

      await manager.getRepository(LeaveRequestDayEntity).delete({ leaveRequestId: id });
      await this.saveDays(manager, id, evaluation.days);

      const assessment = wasPending ? evaluation.assessment : NOT_ASSESSED;

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          leaveTypeId: shape.leaveTypeId,
          chargedLeaveTypeId: charged,
          ...(wasPending ? { projectedChargedLeaveTypeId: charged } : {}),
          leaveYear: evaluation.leaveYear,
          startDate: shape.startDate,
          endDate: shape.endDate,
          durationType: shape.durationType,
          halfDayPeriod: shape.halfDayPeriod,
          requestedDays: evaluation.requestedDays.toFixed(2),
          policyVerdict: assessment.verdict,
          outOfPolicyReason: assessment.reason,
          ...(input.reason === undefined ? {} : { reason: input.reason }),
          ...(input.urgency === undefined ? {} : { urgency: input.urgency }),
        },
      );

      if (wasPending) {
        await this.writeLedger(
          manager,
          { ...request, leaveYear: evaluation.leaveYear },
          LeaveTransactionType.RESERVED,
          -evaluation.requestedDays,
          charged,
        );
      }

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_UPDATED,
          entityType: 'leave_request',
          entityId: id,
          oldValues: {
            startDate: request.startDate,
            endDate: request.endDate,
            durationType: request.durationType,
            requestedDays: Number(request.requestedDays),
            chargedLeaveTypeId: request.chargedLeaveTypeId,
          },
          newValues: {
            startDate: shape.startDate,
            endDate: shape.endDate,
            durationType: shape.durationType,
            requestedDays: evaluation.requestedDays,
            chargedLeaveTypeId: charged,
          },
        },
        manager,
      );
    });

    return this.findOne(id);
  }

  /**
   * Moves a draft to pending. Never to approved: every request waits for HR.
   *
   * Notice is counted from today rather than from the day the draft was written, which is the
   * only honest reading: a draft saved a month ago and sent this afternoon told nobody
   * anything until this afternoon.
   */
  async submit(id: string, actorUserId: string): Promise<LeaveRequestResponse> {
    let filed: Evaluation | null = null;

    await this.dataSource.transaction(async (manager) => {
      await advisoryLock(manager, 'leave-user', actorUserId);

      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.DRAFT]);

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('You may only submit your own request.');
      }

      const today = await this.today();

      // A draft can sit unsent until its start date has passed, so the rule that blocks
      // filing backdated leave has to be re-checked at the moment it is submitted.
      if (request.startDate < today) {
        throw new BadRequestException({
          code: 'LEAVE_START_IN_PAST',
          message: 'This draft starts in the past. Update the dates before submitting it.',
        });
      }

      const evaluation = await this.evaluate(
        {
          userId: request.userId,
          leaveTypeId: request.leaveTypeId,
          startDate: request.startDate,
          endDate: request.endDate,
          durationType: request.durationType,
          halfDayPeriod: request.halfDayPeriod,
        },
        { appliedOn: today, manager, excludeRequestId: id },
      );

      for (const blocker of [...evaluation.structural, ...evaluation.filing]) {
        raise(blocker);
      }

      const charged = evaluation.charged?.id ?? request.leaveTypeId;
      const user = await manager.getRepository(UserEntity).findOneByOrFail({ id: request.userId });

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          status: LeaveRequestStatus.PENDING,
          appliedAt: new Date(),
          chargedLeaveTypeId: charged,
          projectedChargedLeaveTypeId: charged,
          policyVerdict: evaluation.assessment.verdict,
          outOfPolicyReason: evaluation.assessment.reason,
          autoApproved: false,
          reviewedAt: null,
          teamId: user.teamId,
        },
      );

      await this.writeLedger(
        manager,
        request,
        LeaveTransactionType.RESERVED,
        -Number(request.requestedDays),
        charged,
      );
      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_SUBMITTED,
          entityType: 'leave_request',
          entityId: id,
          newValues: {
            policyVerdict: evaluation.assessment.verdict,
            projectedChargedLeaveTypeId: charged,
          },
        },
        manager,
      );

      filed = evaluation;
    });

    const response = await this.findOne(id);
    this.announceSubmission(response, (filed as Evaluation | null)?.teamConflict ?? null);

    return response;
  }

  /**
   * Approves a pending request: the reservation is released and the days are consumed, once.
   *
   * HR and administrators decide; never the requester. Everything that could have moved since
   * the request was filed is checked again here, because this is the moment the days are
   * actually spent:
   *
   * - **The balance**, against approved leave only -- a second request still in the queue
   *   must not block this one.
   * - **Which balance pays a half day.** Chosen again now; if casual leave has run out since,
   *   the half day comes out of annual leave instead, the final source is recorded, and the
   *   employee is told it changed.
   * - **Team capacity.** If another member of the employee's team already holds approved leave
   *   overlapping these dates, approval needs an explicit exception from HR, with a reason.
   *
   * The employee's lock and their team's lock are taken first, so two approvals that would
   * each fit on their own -- two half days against the last day of casual leave, or two
   * team-mates on one date -- run one after the other and the second sees the first.
   * Approving twice is impossible: the row lock means the second attempt finds the request
   * already approved and is refused before anything is written.
   */
  async approve(
    id: string,
    actor: LeaveApprover,
    options: ApproveLeaveRequestBody = {},
  ): Promise<LeaveRequestResponse> {
    const actorUserId = actor.id;
    const override = options.overrideTeamCapacity === true;
    const overrideReason = options.overrideReason?.trim() ?? '';

    if (override && !overrideReason) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'A reason is required to approve past the team capacity rule.',
        details: {
          overrideReason: ['A reason is required to approve past the team capacity rule.'],
        },
      });
    }

    const owner = await this.requests.findOne({
      where: { id },
      select: { id: true, userId: true },
    });

    if (!owner) {
      throw new NotFoundException('Leave request not found.');
    }

    let deductionChange: { from: string; to: string } | null = null;

    await this.dataSource.transaction(async (manager) => {
      await advisoryLock(manager, 'leave-user', owner.userId);
      const team = await this.activeTeamOf(manager, owner.userId);

      if (team) {
        await advisoryLock(manager, 'leave-team', team.id);
      }

      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.PENDING]);
      await this.assertMayDecide(request, actor);

      const today = await this.today();
      assertDecidable(request, today);

      const leaveType = await manager
        .getRepository(LeaveTypeEntity)
        .findOneByOrFail({ id: request.leaveTypeId });
      const slots = await this.slotsOf(manager, request);
      const days = Number(request.requestedDays);

      // The monthly cap, on approved leave alone: the reservation this request made at
      // submission is its own, and only a change of configuration could have broken it since.
      if (leaveType.monthlyLimitDays !== null) {
        const existing = await this.monthlySlots(manager, request.userId, leaveType.id, slots, {
          approvedOnly: true,
          excludeRequestId: id,
          today,
        });
        const breach = monthlyAllowance(Number(leaveType.monthlyLimitDays), existing, slots).find(
          (line) => line.exceeded,
        );

        if (breach) {
          throw new ConflictException({
            code: 'LEAVE_MONTHLY_LIMIT_EXCEEDED',
            message: monthlyAllowanceMessage(leaveType.name, breach),
          });
        }
      }

      let charged = request.chargedLeaveTypeId;

      if (request.durationType === LeaveDurationType.HALF_DAY) {
        const funding = await this.fundingFor(manager, request.userId, request.leaveYear, slots, {
          countPending: false,
          excludeRequestId: id,
          today,
        });
        const chosen = chooseHalfDayFunding(funding);

        if (!chosen) {
          throw new ConflictException({
            code: 'INSUFFICIENT_LEAVE_BALANCE',
            message: `Neither ${funding.map((candidate) => candidate.leaveTypeName).join(' nor ') || 'leave balance'} has half a day left, so this half day cannot be approved.`,
          });
        }

        charged = chosen.leaveTypeId;
      } else {
        await this.assertSufficientBalance(
          request.userId,
          charged,
          request.leaveYear,
          days,
          false,
          0,
          manager,
        );
      }

      if (team) {
        const conflicts = await this.capacityConflictsFor(manager, request, slots, team.id);

        if (conflicts.length > 0 && !override) {
          const names = conflicts.map((conflict) => conflict.employeeName).join(', ');
          const dates = [...new Set(conflicts.flatMap((conflict) => conflict.dates))].sort();

          throw new ConflictException({
            code: 'TEAM_CAPACITY_REACHED',
            message: `${names} from ${team.name} already ${conflicts.length === 1 ? 'has' : 'have'} approved leave on ${dates.join(', ')}. Only one member of a team may be on approved leave at a time unless you authorise an exception.`,
            details: {
              teamId: team.id,
              teamName: team.name,
              dates,
              conflictingRequestIds: conflicts.map((conflict) => conflict.requestId),
            },
          });
        }

        if (conflicts.length > 0) {
          const now = new Date();

          await manager.getRepository(LeaveRequestEntity).update(
            { id },
            {
              capacityOverrideById: actorUserId,
              capacityOverrideAt: now,
              capacityOverrideReason: overrideReason.slice(0, 200),
            },
          );
          await this.audit.record(
            {
              actorUserId,
              action: AuditAction.LEAVE_TEAM_CAPACITY_OVERRIDDEN,
              entityType: 'leave_request',
              entityId: id,
              newValues: {
                teamId: team.id,
                teamName: team.name,
                dates: [...new Set(conflicts.flatMap((conflict) => conflict.dates))].sort(),
                conflictingRequestIds: conflicts.map((conflict) => conflict.requestId),
                reason: overrideReason,
                decision: 'APPROVED',
              },
            },
            manager,
          );
        }
      }

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          status: LeaveRequestStatus.APPROVED,
          chargedLeaveTypeId: charged,
          reviewedById: actorUserId,
          reviewedAt: new Date(),
          reviewComment: null,
          teamId: team?.id ?? null,
        },
      );

      // Release the hold where it was written, then charge the days where they now fall, so
      // the ledger reads as what happened even when the paying balance changed in between.
      await this.writeLedger(manager, request, LeaveTransactionType.REVERSAL, days);
      await this.writeLedger(manager, request, LeaveTransactionType.USED, -days, charged);

      const projected = request.projectedChargedLeaveTypeId ?? request.chargedLeaveTypeId;

      if (projected !== charged) {
        const names = await manager
          .getRepository(LeaveTypeEntity)
          .find({ where: { id: In([projected, charged]) }, select: { id: true, name: true } });
        const nameOf = (typeId: string): string =>
          names.find((row) => row.id === typeId)?.name ?? 'another leave type';

        deductionChange = { from: nameOf(projected), to: nameOf(charged) };
      }

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_APPROVED,
          entityType: 'leave_request',
          entityId: id,
          newValues: {
            days,
            durationType: request.durationType,
            chargedLeaveTypeId: charged,
            projectedChargedLeaveTypeId: projected,
            capacityOverride: override ? overrideReason : null,
          },
        },
        manager,
      );
    });

    const response = await this.findOne(id);
    const change = deductionChange as { from: string; to: string } | null;

    this.emitDecided(
      response,
      actorUserId,
      true,
      undefined,
      change
        ? `Deducted from ${change.to} instead of ${change.from}: there was no longer half a day of ${change.from} to pay for it.`
        : null,
    );

    return response;
  }

  /**
   * Rejects a pending request and returns the reserved days. A reason is required.
   *
   * Nothing is deducted and no point is lost *because* of a rejection: the reservation is
   * released, and the request's notice verdict -- fixed when it was filed -- is all the score
   * ever reads from it.
   */
  async reject(id: string, actor: LeaveApprover, comment: string): Promise<LeaveRequestResponse> {
    if (!comment.trim()) {
      throw new BadRequestException('A reason is required when rejecting a request.');
    }

    const actorUserId = actor.id;

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.PENDING]);
      await this.assertMayDecide(request, actor);
      assertDecidable(request, await this.today());

      await this.rejectLocked(manager, request, actorUserId, comment);
    });

    const response = await this.findOne(id);
    this.emitDecided(response, actorUserId, false, comment);

    return response;
  }

  /** The rejection itself, for a pending row the caller has already locked and checked. */
  private async rejectLocked(
    manager: EntityManager,
    request: LeaveRequestEntity,
    actorUserId: string,
    comment: string,
  ): Promise<void> {
    await manager.getRepository(LeaveRequestEntity).update(
      { id: request.id },
      {
        status: LeaveRequestStatus.REJECTED,
        reviewedById: actorUserId,
        reviewedAt: new Date(),
        reviewComment: comment.slice(0, 200),
      },
    );

    await this.writeLedger(
      manager,
      request,
      LeaveTransactionType.REVERSAL,
      Number(request.requestedDays),
    );
    await this.audit.record(
      {
        actorUserId,
        action: AuditAction.LEAVE_REJECTED,
        entityType: 'leave_request',
        entityId: request.id,
        newValues: { comment },
      },
      manager,
    );
  }

  /**
   * Takes back your own leave, and returns whatever it was holding. Exactly once.
   *
   * Approved leave included, and no permission is needed: giving days back is the employee's
   * own call, and their manager and HR are told rather than asked. Only the employee may do
   * it -- HR cancelling somebody's approved leave goes through {@link proposeCancellation},
   * which needs the employee's agreement.
   *
   * Only while none of it has happened. Leave that has started or finished is history: giving
   * back its days would refund leave that was taken. A draft can always be discarded, since it
   * never held anything.
   *
   * Cancelling twice cannot refund twice: the row lock means the second attempt finds the
   * request already cancelled and is refused before the ledger is touched.
   */
  async cancel(id: string, actorUserId: string): Promise<LeaveRequestResponse> {
    let wasApproved = false;

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [
        LeaveRequestStatus.DRAFT,
        LeaveRequestStatus.PENDING,
        LeaveRequestStatus.APPROVED,
      ]);

      wasApproved = request.status === LeaveRequestStatus.APPROVED;

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('You may only cancel your own request.');
      }

      if (request.status !== LeaveRequestStatus.DRAFT) {
        assertOpen(request, await this.today(), 'cancelled');
      }

      const cancelledAt = new Date();

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          status: LeaveRequestStatus.CANCELLED,
          cancelledAt,
          /*
           * A proposed change dies with the leave.
           *
           * Leaving it open would put "your manager suggested different dates" on a leave
           * that no longer exists, and the accept button would try to move a cancellation.
           */
          ...(isProposalPending(request)
            ? { proposalDecidedAt: cancelledAt, proposalAccepted: false }
            : {}),
        },
      );

      // A draft never held anything, so there is nothing to give back.
      if (request.status !== LeaveRequestStatus.DRAFT) {
        await this.writeLedger(
          manager,
          request,
          LeaveTransactionType.REVERSAL,
          Number(request.requestedDays),
        );
      }

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_CANCELLED,
          entityType: 'leave_request',
          entityId: id,
          oldValues: { status: request.status },
          newValues: {
            refundedDays:
              request.status === LeaveRequestStatus.DRAFT ? 0 : Number(request.requestedDays),
            chargedLeaveTypeId: request.chargedLeaveTypeId,
          },
        },
        manager,
      );
    });

    const response = await this.findOne(id);

    // Withdrawing takes something out of the approval queue, so the queue's owners hear
    // about it -- but only if it had reached them, which a draft never did.
    if (response.employee.id === actorUserId && response.appliedAt) {
      this.events.emit(NotificationEvent.LEAVE_CANCELLED, {
        requestId: response.id,
        userId: response.employee.id,
        employeeName: response.employee.fullName,
        leaveTypeName: response.leaveTypeName,
        startDate: response.startDate,
        endDate: response.endDate,
        wasApproved,
      });
    }

    return response;
  }

  /**
   * Handover tracking is disabled.
   *
   * It used to cost ten points on the leave score until a manager confirmed it. Nothing is
   * recorded and nothing is deducted for it now, and this refuses rather than storing an
   * answer nobody reads.
   */
  setHandover(): Promise<LeaveRequestResponse> {
    return Promise.reject(
      new BadRequestException({
        code: 'LEAVE_HANDOVER_DISABLED',
        message: 'Handover tracking is disabled, so there is nothing to record.',
      }),
    );
  }

  /**
   * Proposes different dates for leave that has already been granted.
   *
   * A question rather than an edit, and that is the whole design. The manager can see what
   * the absence costs the work in a way the notice policy cannot, so they need a way to say
   * "not that week" -- but moving somebody's days off without asking is not a decision a
   * calendar should make on their behalf. Nothing changes until the employee answers.
   *
   * The days stay spent against the original dates while the question is open, because that
   * is still the approved leave. They move only when the answer is yes.
   */
  async proposeChange(
    id: string,
    actor: LeaveApprover,
    input: { startDate: string; endDate: string; note?: string },
  ): Promise<LeaveRequestResponse> {
    if (input.endDate < input.startDate) {
      throw new BadRequestException('The end date cannot fall before the start date.');
    }

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.APPROVED]);
      await this.assertMayManage(request, actor);

      if (actor.id === request.userId) {
        throw new ForbiddenException(
          'This is your own leave. Cancel it and file it again for the dates you want.',
        );
      }

      if (input.startDate === request.startDate && input.endDate === request.endDate) {
        throw new BadRequestException({
          code: 'LEAVE_PROPOSAL_UNCHANGED',
          message: 'Those are the dates already approved. Suggest different ones.',
        });
      }

      const settings = await this.settings.get();
      assertOpen(request, businessDate(settings.timezone), 'moved');

      if (
        request.durationType === LeaveDurationType.HALF_DAY &&
        input.startDate !== input.endDate
      ) {
        throw new BadRequestException({
          code: 'LEAVE_HALF_DAY_SINGLE_DATE',
          message: 'This is a half day, so it can only be moved to a single date.',
        });
      }

      if (input.startDate < businessDate(settings.timezone)) {
        throw new BadRequestException({
          code: 'LEAVE_START_IN_PAST',
          message: 'Leave cannot be moved into the past. Choose today or a later date.',
        });
      }

      if (leaveYearOf(input.endDate, settings.leaveYearStartMonth) !== request.leaveYear) {
        throw new BadRequestException(
          'A request cannot be moved into another leave year. Cancel it and file it again.',
        );
      }

      // Checked now as well as on acceptance, so a manager is told immediately rather than
      // the employee discovering the clash when they say yes.
      await this.assertNoOwnOverlap(
        manager,
        request.userId,
        await this.slotsFor(
          request.userId,
          input.startDate,
          input.endDate,
          request.durationType,
          request.halfDayPeriod,
        ),
        id,
      );

      /*
       * A fresh proposal clears the last answer.
       *
       * A manager turned down once may ask again with different dates, and leaving the old
       * "declined" attached would show a refusal against a question just re-asked. The audit
       * trail keeps every attempt; the row keeps the current one.
       */
      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          proposalKind: LeaveProposalKind.CHANGE,
          proposedStartDate: input.startDate,
          proposedEndDate: input.endDate,
          proposedNote: input.note?.trim() ? input.note.trim() : null,
          proposedById: actor.id,
          proposedAt: new Date(),
          proposalDecidedAt: null,
          proposalAccepted: null,
        },
      );

      await this.audit.record(
        {
          actorUserId: actor.id,
          action: AuditAction.LEAVE_CHANGE_PROPOSED,
          entityType: 'leave_request',
          entityId: id,
          oldValues: { startDate: request.startDate, endDate: request.endDate },
          newValues: { startDate: input.startDate, endDate: input.endDate },
        },
        manager,
      );
    });

    const response = await this.findOne(id);

    this.events.emit(NotificationEvent.LEAVE_CHANGE_PROPOSED, {
      requestId: response.id,
      userId: response.employee.id,
      proposerId: actor.id,
      proposerName: response.proposal?.proposedBy?.fullName ?? '',
      leaveTypeName: response.leaveTypeName,
      kind: 'CHANGE',
      startDate: response.proposal?.startDate ?? response.startDate,
      endDate: response.proposal?.endDate ?? response.endDate,
      note: response.proposal?.note ?? null,
    });

    return response;
  }

  /**
   * HR asks for leave that has already been granted to be called off.
   *
   * A question rather than a decision, and that is the whole design: somebody is being asked
   * to give up days off they had already been told they were having, and that is theirs to
   * agree to. The leave stays approved, and the days stay spent, until they do. A reason is
   * required because the question is the reason -- there is nothing else in it for the
   * employee to weigh.
   *
   * The employee's own cancellation is a different thing and needs nobody's agreement.
   */
  async proposeCancellation(
    id: string,
    actor: LeaveApprover,
    reason: string,
  ): Promise<LeaveRequestResponse> {
    if (!reason.trim()) {
      throw new BadRequestException(
        'A reason is required when asking somebody to cancel their leave.',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.APPROVED]);

      if (request.userId === actor.id) {
        throw new ForbiddenException('Cancel your own leave from your Leaves page.');
      }

      await this.assertMayDecide(request, actor);
      // Asking to cancel leave that has started would ask the employee to give back days
      // already taken, which no answer of theirs can undo.
      assertOpen(request, await this.today(), 'cancelled');

      // A fresh question clears the last answer, as a fresh suggestion of dates does.
      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          proposalKind: LeaveProposalKind.CANCEL,
          proposedStartDate: null,
          proposedEndDate: null,
          proposedNote: reason.trim(),
          proposedById: actor.id,
          proposedAt: new Date(),
          proposalDecidedAt: null,
          proposalAccepted: null,
        },
      );

      await this.audit.record(
        {
          actorUserId: actor.id,
          action: AuditAction.LEAVE_CANCELLATION_PROPOSED,
          entityType: 'leave_request',
          entityId: id,
          newValues: { reason: reason.trim(), days: Number(request.requestedDays) },
        },
        manager,
      );
    });

    const response = await this.findOne(id);

    this.events.emit(NotificationEvent.LEAVE_CHANGE_PROPOSED, {
      requestId: response.id,
      userId: response.employee.id,
      proposerId: actor.id,
      proposerName: response.proposal?.proposedBy?.fullName ?? '',
      leaveTypeName: response.leaveTypeName,
      kind: 'CANCEL',
      startDate: response.startDate,
      endDate: response.endDate,
      note: response.proposal?.note ?? null,
    });

    return response;
  }

  /**
   * The employee's answer to what their manager asked: other dates, or a cancellation.
   *
   * Accepting new dates rewrites the dates, the day rows and the ledger in one transaction,
   * at the new working-day count -- a leave moved onto a week with a public holiday in it
   * costs a day less, and the balance has to say so. Agreeing to a cancellation calls the
   * leave off and gives every day back. Declining either leaves the approved leave exactly
   * as it was, and records that they were asked.
   *
   * The policy verdict is not re-assessed. The employee gave the notice they gave; being
   * asked to move afterwards is not something they did, and charging them for their manager's
   * suggestion would be the wrong way round.
   */
  async respondToProposal(
    id: string,
    actorUserId: string,
    accepted: boolean,
  ): Promise<LeaveRequestResponse> {
    let kind: 'CHANGE' | 'CANCEL' = 'CHANGE';
    let proposerId: string | null = null;

    await this.dataSource.transaction(async (manager) => {
      // Accepting new dates is a fresh claim on the balance, the monthly cap and the team's
      // capacity, so it takes the same locks an approval does, in the same order.
      await advisoryLock(manager, 'leave-user', actorUserId);
      const team = accepted ? await this.activeTeamOf(manager, actorUserId) : null;

      if (team) {
        await advisoryLock(manager, 'leave-team', team.id);
      }

      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.APPROVED]);

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('Only the employee whose leave it is may answer this.');
      }

      if (!isProposalPending(request)) {
        throw new ConflictException({
          code: 'LEAVE_PROPOSAL_NOT_PENDING',
          message: 'There is no question from your manager waiting for your answer on this leave.',
        });
      }

      const cancelling = isCancellationProposed(request);
      kind = cancelling ? 'CANCEL' : 'CHANGE';
      proposerId = request.proposedById;

      const decidedAt = new Date();
      const requests = manager.getRepository(LeaveRequestEntity);

      if (!accepted) {
        await requests.update({ id }, { proposalDecidedAt: decidedAt, proposalAccepted: false });

        await this.audit.record(
          {
            actorUserId,
            action: cancelling
              ? AuditAction.LEAVE_CANCELLATION_DECLINED
              : AuditAction.LEAVE_CHANGE_DECLINED,
            entityType: 'leave_request',
            entityId: id,
          },
          manager,
        );

        return;
      }

      // Agreeing to a cancellation or to new dates both rewrite the leave, so neither is
      // possible once any of it has happened. Declining (above) changes nothing and stays open.
      assertOpen(request, await this.today(), cancelling ? 'cancelled' : 'moved');

      if (cancelling) {
        /*
         * Written through the cancellation columns, not around them.
         *
         * The leave is shown as "cancelled by your manager, because ..." from the same fields
         * that carry any other cancellation, so every screen that already renders one renders
         * this one without knowing it exists. The manager is the reviewer -- it was their
         * decision -- and the employee's agreement is the proposal's own outcome.
         */
        await requests.update(
          { id },
          {
            status: LeaveRequestStatus.CANCELLED,
            cancelledAt: decidedAt,
            cancellationRequestedAt: request.proposedAt ?? decidedAt,
            cancellationReason: request.proposedNote,
            cancellationReviewedById: request.proposedById,
            cancellationReviewedAt: decidedAt,
            cancellationReviewComment: request.proposedNote,
            proposalDecidedAt: decidedAt,
            proposalAccepted: true,
          },
        );

        await this.writeLedger(
          manager,
          request,
          LeaveTransactionType.REVERSAL,
          Number(request.requestedDays),
        );

        await this.audit.record(
          {
            actorUserId,
            action: AuditAction.LEAVE_CANCELLED_BY_MANAGER,
            entityType: 'leave_request',
            entityId: id,
            newValues: {
              reason: request.proposedNote,
              days: Number(request.requestedDays),
              askedBy: request.proposedById,
            },
          },
          manager,
        );

        return;
      }

      const startDate = request.proposedStartDate ?? request.startDate;
      const endDate = request.proposedEndDate ?? request.endDate;

      const days = await this.expandDays(
        request.userId,
        startDate,
        endDate,
        request.durationType,
        request.halfDayPeriod,
      );
      const slots = days.map((day) => ({ ...day, halfDayPeriod: request.halfDayPeriod }));
      const requestedDays = sumDays(days.map((day) => day.dayFraction));

      if (requestedDays <= 0) {
        throw new BadRequestException(
          'Those dates contain no working days. Ask your manager to suggest different ones.',
        );
      }

      await this.assertNoOwnOverlap(manager, request.userId, slots, id);

      const today = await this.today();
      const leaveType = await manager
        .getRepository(LeaveTypeEntity)
        .findOneByOrFail({ id: request.leaveTypeId });

      if (leaveType.monthlyLimitDays !== null) {
        const existing = await this.monthlySlots(manager, request.userId, leaveType.id, slots, {
          approvedOnly: false,
          excludeRequestId: id,
          today,
        });
        const breach = monthlyAllowance(Number(leaveType.monthlyLimitDays), existing, slots).find(
          (line) => line.exceeded,
        );

        if (breach) {
          throw new ConflictException({
            code: 'LEAVE_MONTHLY_LIMIT_EXCEEDED',
            message: monthlyAllowanceMessage(leaveType.name, breach),
          });
        }
      }

      /*
       * The move is a new approval on new dates, so the team rule applies to it. It is the
       * employee answering, not HR, so there is no exception to give: a clash means the
       * suggestion cannot be accepted as it stands.
       */
      if (team) {
        const conflicts = await this.capacityConflictsFor(manager, request, slots, team.id);

        if (conflicts.length > 0) {
          throw new ConflictException({
            code: 'TEAM_CAPACITY_REACHED',
            message: `${conflicts.map((conflict) => conflict.employeeName).join(', ')} from ${team.name} already has approved leave on those dates, so the suggested dates cannot be accepted. Ask for different ones.`,
          });
        }
      }

      /*
       * The days already spent come back, and the new count is charged.
       *
       * The balance check counts this leave's own days as available, since they are exactly
       * what is being given back: a leave that used the whole allowance must be movable
       * without appearing to exceed it. `countPending` is false for the same reason it is on
       * approval -- this leave is approved, so approved leave is what it competes with.
       */
      await this.assertSufficientBalance(
        request.userId,
        request.chargedLeaveTypeId,
        request.leaveYear,
        requestedDays,
        false,
        0,
        manager,
        Number(request.requestedDays),
      );
      await this.writeLedger(
        manager,
        request,
        LeaveTransactionType.REVERSAL,
        Number(request.requestedDays),
      );

      await manager.getRepository(LeaveRequestDayEntity).delete({ leaveRequestId: id });
      await this.saveDays(manager, id, days);

      await requests.update(
        { id },
        {
          startDate,
          endDate,
          requestedDays: requestedDays.toFixed(2),
          proposalDecidedAt: decidedAt,
          proposalAccepted: true,
        },
      );

      await this.writeLedger(manager, request, LeaveTransactionType.USED, -requestedDays);

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_CHANGE_ACCEPTED,
          entityType: 'leave_request',
          entityId: id,
          oldValues: {
            startDate: request.startDate,
            endDate: request.endDate,
            requestedDays: Number(request.requestedDays),
          },
          newValues: { startDate, endDate, requestedDays },
        },
        manager,
      );
    });

    const response = await this.findOne(id);

    this.events.emit(NotificationEvent.LEAVE_CHANGE_ANSWERED, {
      requestId: response.id,
      userId: response.employee.id,
      employeeName: response.employee.fullName,
      proposerId: proposerId ?? '',
      leaveTypeName: response.leaveTypeName,
      kind,
      startDate: response.startDate,
      endDate: response.endDate,
      accepted,
    });

    return response;
  }

  /** Grants or corrects an entitlement. Written to the ledger, never as an overwrite. */
  async adjustBalance(
    userId: string,
    leaveTypeId: string,
    days: number,
    description: string,
    actorUserId: string,
  ): Promise<LeaveBalance[]> {
    const leaveYear = await this.currentLeaveYear();

    /*
     * An earned type's figure belongs to the system, not to a person.
     *
     * The whole point of earning is that the number follows from the days the office was open
     * and the date somebody joined -- so an adjustment here would be exactly the thing it
     * replaces: a manager typing in how much leave a colleague has. It is refused for HR and
     * administrators alike, because both were named as unable to set it.
     *
     * The correction path is the input, not the output. Nearly every real error here is a
     * wrong joining date, and fixing that resets the count and recounts from the right day.
     */
    const leaveType = await this.leaveTypes.findOne({ where: { id: leaveTypeId } });

    if (leaveType?.accrualWorkingDays !== null && leaveType?.accrualWorkingDays !== undefined) {
      throw new ForbiddenException({
        code: 'LEAVE_TYPE_IS_EARNED',
        message: `${leaveType.name} is earned from office working days, so its balance cannot be set by hand. Correct the employee's joining date, or change the rate in Settings.`,
      });
    }

    // A negative adjustment must not take the entitlement below zero.
    //
    // Nothing downstream reads a negative balance as meaningful: requests are refused against
    // it either way, and the dashboard shows "-335 of 15 days remaining", which is not a
    // number anybody can act on. The realistic cause is a slip -- `-365` for `-3.65`, or a
    // second click on a correction already applied -- and the ledger is append-only, so the
    // wrong figure is what an employee sees until somebody notices and posts the reverse.
    // Refusing it names the floor instead, which is both safer and more useful.
    if (days < 0) {
      const current = await this.balancesFor(userId, leaveYear);
      const balance = current.find((entry) => entry.leaveTypeId === leaveTypeId);
      const remaining = balance?.remaining ?? 0;

      if (remaining + days < 0) {
        throw new ConflictException(
          `That would leave ${String(remaining + days)} days. Only ${String(remaining)} day(s) of ${
            balance?.leaveTypeName ?? 'that leave type'
          } remain, so at most ${String(remaining)} can be removed.`,
        );
      }
    }

    await this.dataSource.transaction(async (manager) => {
      const ledger = manager.getRepository(LeaveBalanceTransactionEntity);
      await ledger.save(
        ledger.create({
          userId,
          leaveTypeId,
          leaveYear,
          transactionType: LeaveTransactionType.ADJUSTMENT,
          amount: days.toFixed(2),
          description,
          createdById: actorUserId,
        }),
      );

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_BALANCE_ADJUSTED,
          entityType: 'leave_balance',
          entityId: userId,
          newValues: { leaveTypeId, days, description },
        },
        manager,
      );
    });

    return this.balancesFor(userId, leaveYear);
  }

  /**
   * Records leave somebody had already taken before this system existed.
   *
   * Set rather than added to, and that is the important difference from an adjustment. An
   * administrator entering "five days of sick leave already taken" is stating a fact about
   * the year, and stating it twice must not mean ten. So this writes the figure, is safe to
   * repeat, and a correction is simply the right number -- where the ledger, being
   * append-only, would have needed a compensating entry nobody would think to post.
   *
   * It counts as used rather than reducing the allocation, because that is what it is: days
   * off that happened. The employee's own card then reads "taken 5" and agrees with their
   * memory of the year, which an invisible deduction from the entitlement would not.
   *
   * Allowed on an earned type, unlike an adjustment. Refusing one there is right, because an
   * earned entitlement follows from the office's working days and must not be typed in --
   * but the leave somebody *took* is not an entitlement, it is history, and history is
   * exactly what this system was not present for.
   */
  async setOpeningUsed(
    userId: string,
    leaveTypeId: string,
    days: number,
    actorUserId: string,
    leaveYear?: number,
  ): Promise<LeaveBalance[]> {
    const year = leaveYear ?? (await this.currentLeaveYear());
    const leaveType = await this.leaveTypes.findOne({ where: { id: leaveTypeId } });

    if (!leaveType) {
      throw new NotFoundException('That leave type does not exist.');
    }

    // The user has to exist, or a typed id would create a balance row for nobody and the
    // figure would sit in the table unattached to any employee.
    await this.users.getById(userId);

    await this.dataSource.transaction(async (manager) => {
      const balances = manager.getRepository(LeaveBalanceEntity);
      const existing = await balances.findOne({ where: { userId, leaveTypeId, leaveYear: year } });

      if (existing) {
        await balances.update({ id: existing.id }, { openingUsedDays: days.toFixed(2) });
      } else {
        /*
         * No balance row yet, which is the ordinary case.
         *
         * Rows are written when an entitlement is accrued, and a leave type that is simply
         * granted at its default has none until something happens. The allocation is left at
         * zero because nothing here is entitled to set it: for a granted type the allowance
         * is the leave type's own figure and no row is consulted for it, and for an earned
         * type the accrual owns the column and credits it on its next pass. Freezing today's
         * default into the row instead would stop the figure following the setting.
         */
        await balances.save(
          balances.create({
            userId,
            leaveTypeId,
            leaveYear: year,
            allocatedDays: '0',
            carriedForwardDays: '0',
            openingUsedDays: days.toFixed(2),
          }),
        );
      }

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_BALANCE_ADJUSTED,
          entityType: 'leave_balance',
          entityId: userId,
          newValues: { leaveTypeId, leaveYear: year, openingUsedDays: days, via: 'opening' },
        },
        manager,
      );
    });

    return this.balancesFor(userId, year);
  }

  /**
   * Sets an employee's leave allowance by hand, or hands it back to the rule.
   *
   * The third of three controls over one card, and the distinction is worth keeping straight
   * because the wrong one produces a figure nobody can explain afterwards:
   *
   * - an **adjustment** corrects an entitlement by a few days and is HR's, recorded in the
   *   ledger so the correction and its reason survive;
   * - an **opening figure** states what somebody had already taken before this system;
   * - this **replaces the allowance itself** -- what they are entitled to this year, whatever
   *   the leave type grants or the accrual has credited.
   *
   * `null` clears it, which is what makes the override reversible: without a way back, an
   * allowance set once would stop following the leave type for ever and nothing on the screen
   * would say why. Zero is a different answer and is kept -- an allowance of no days.
   *
   * A figure rather than an increment, so saving twice is the same as saving once.
   */
  async setAllocation(
    userId: string,
    leaveTypeId: string,
    days: number | null,
    actorUserId: string,
    leaveYear?: number,
  ): Promise<LeaveBalance[]> {
    const year = leaveYear ?? (await this.currentLeaveYear());

    if (!(await this.leaveTypes.existsBy({ id: leaveTypeId }))) {
      throw new NotFoundException('That leave type does not exist.');
    }

    // The user has to exist, or a mistyped id would leave an allowance in the table attached
    // to nobody, where nothing would ever surface it again.
    await this.users.getById(userId);

    const stored = days === null ? null : days.toFixed(2);

    await this.dataSource.transaction(async (manager) => {
      const balances = manager.getRepository(LeaveBalanceEntity);
      const existing = await balances.findOne({ where: { userId, leaveTypeId, leaveYear: year } });

      if (existing) {
        await balances.update({ id: existing.id }, { manualAllocatedDays: stored });
      } else if (stored !== null) {
        /*
         * Only worth a row when there is something to remember. Clearing an override that was
         * never set would otherwise write a row saying nothing, for every leave type somebody
         * happened to open the dialog on.
         *
         * `allocated_days` stays at zero: it belongs to the accrual, and for a granted type
         * nothing reads it at all.
         */
        await balances.save(
          balances.create({
            userId,
            leaveTypeId,
            leaveYear: year,
            allocatedDays: '0',
            carriedForwardDays: '0',
            manualAllocatedDays: stored,
          }),
        );
      }

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_ALLOCATION_SET,
          entityType: 'leave_balance',
          entityId: userId,
          oldValues: {
            manualAllocatedDays:
              existing?.manualAllocatedDays == null ? null : Number(existing.manualAllocatedDays),
          },
          newValues: { leaveTypeId, leaveYear: year, manualAllocatedDays: days },
        },
        manager,
      );
    });

    return this.balancesFor(userId, year);
  }

  /**
   * Asks to cancel leave that has already been approved.
   *
   * Nothing moves on the balance yet, and that is the whole point: the days stay spent until
   * somebody with the authority to release them says so. Letting the ask itself free the days
   * would make the approval a formality that could be skipped by never coming back for it.
   *
   * Only while none of the leave has happened: once it has started or finished it is history,
   * and its days cannot be given back through any ordinary workflow.
   */
  async requestCancellation(
    id: string,
    actorUserId: string,
    reason?: string,
  ): Promise<LeaveRequestResponse> {
    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.APPROVED]);

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('You may only cancel your own leave.');
      }

      if (isCancellationPending(request)) {
        throw new ConflictException({
          code: 'LEAVE_CANCELLATION_ALREADY_REQUESTED',
          message: 'You have already asked to cancel this leave. HR has not decided yet.',
        });
      }

      assertOpen(request, await this.today(), 'cancelled');

      /*
       * A fresh ask clears the last decision.
       *
       * Somebody refused once may ask again -- circumstances change -- and leaving the old
       * refusal attached would show them a "no" against a question they have just re-asked.
       * The audit trail keeps every attempt; the row keeps the current one.
       */
      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          cancellationRequestedAt: new Date(),
          cancellationReason: reason?.trim() ? reason.trim() : null,
          cancellationReviewedById: null,
          cancellationReviewedAt: null,
          cancellationReviewComment: null,
        },
      );

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_CANCELLATION_REQUESTED,
          entityType: 'leave_request',
          entityId: id,
          newValues: { reason: reason?.trim() ?? null, days: Number(request.requestedDays) },
        },
        manager,
      );
    });

    const response = await this.findOne(id);

    this.events.emit(NotificationEvent.LEAVE_CANCELLATION_REQUESTED, {
      requestId: response.id,
      userId: response.employee.id,
      employeeName: response.employee.fullName,
      leaveTypeName: response.leaveTypeName,
      startDate: response.startDate,
      endDate: response.endDate,
      requestedDays: response.requestedDays,
      reason: response.cancellation?.reason ?? null,
    });

    return response;
  }

  /**
   * Allows the cancellation: the leave is cancelled and its days come back.
   *
   * This is the moment the balance moves, which is why it is also the moment the ledger gets
   * its reversal -- the entry and the effect are the same event, so a balance can always be
   * explained by the rows that produced it.
   */
  async approveCancellation(
    id: string,
    actor: LeaveApprover,
    comment?: string,
  ): Promise<LeaveRequestResponse> {
    const actorUserId = actor.id;

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.APPROVED]);
      this.assertCancellationPending(request);
      await this.assertMayDecide(request, actor);
      // Allowing it gives days back, which is refused for leave already taken. Refusing it
      // changes nothing, so an old ask can always be answered that way.
      assertOpen(request, await this.today(), 'cancelled');

      const decidedAt = new Date();

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          status: LeaveRequestStatus.CANCELLED,
          cancelledAt: decidedAt,
          cancellationReviewedById: actorUserId,
          cancellationReviewedAt: decidedAt,
          cancellationReviewComment: comment?.trim() ? comment.trim() : null,
        },
      );

      await this.writeLedger(
        manager,
        request,
        LeaveTransactionType.REVERSAL,
        Number(request.requestedDays),
      );

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_CANCELLATION_APPROVED,
          entityType: 'leave_request',
          entityId: id,
          newValues: { days: Number(request.requestedDays), comment: comment ?? null },
        },
        manager,
      );
    });

    const response = await this.findOne(id);
    this.emitCancellationDecided(response, actorUserId, true, comment);

    return response;
  }

  /**
   * Refuses the cancellation. The leave stands and the days stay spent.
   *
   * A reason is required, exactly as it is for refusing the leave itself: somebody is being
   * told they must still take days off they have asked to give back, and "no" without a
   * reason is the answer that generates the conversation this field exists to hold.
   */
  async rejectCancellation(
    id: string,
    actor: LeaveApprover,
    comment: string,
  ): Promise<LeaveRequestResponse> {
    if (!comment.trim()) {
      throw new BadRequestException('A reason is required when refusing a cancellation.');
    }

    const actorUserId = actor.id;

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.APPROVED]);
      this.assertCancellationPending(request);
      await this.assertMayDecide(request, actor);

      // The status is untouched: it was approved before the ask and it is approved after the
      // refusal. Only the record of the decision changes.
      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          cancellationReviewedById: actorUserId,
          cancellationReviewedAt: new Date(),
          cancellationReviewComment: comment.trim(),
        },
      );

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_CANCELLATION_REJECTED,
          entityType: 'leave_request',
          entityId: id,
          newValues: { comment },
        },
        manager,
      );
    });

    const response = await this.findOne(id);
    this.emitCancellationDecided(response, actorUserId, false, comment);

    return response;
  }

  private assertCancellationPending(request: LeaveRequestEntity): void {
    if (!isCancellationPending(request)) {
      throw new ConflictException({
        code: 'LEAVE_CANCELLATION_NOT_PENDING',
        message: 'There is no cancellation waiting for a decision on this leave.',
      });
    }
  }

  private emitCancellationDecided(
    request: LeaveRequestResponse,
    reviewerId: string,
    approved: boolean,
    comment?: string,
  ): void {
    this.events.emit(NotificationEvent.LEAVE_CANCELLATION_DECIDED, {
      requestId: request.id,
      userId: request.employee.id,
      leaveTypeName: request.leaveTypeName,
      startDate: request.startDate,
      endDate: request.endDate,
      approved,
      reviewerId,
      reviewerName: request.cancellation?.reviewedBy?.fullName ?? '',
      comment: comment ?? null,
    });
  }

  /**
   * An employee's leave year, added up so they never have to.
   *
   * Counted from the day rows of their requests: full days and half days taken, what was
   * consumed from each balance -- by the balance that actually paid, so a half day of casual
   * leave paid from annual leave counts as annual leave -- and what pending requests would
   * consume if approved, kept separate. Rejected and cancelled requests are listed so the
   * history is complete, but never counted.
   */
  async usage(userId: string, leaveYear?: number): Promise<LeaveUsageSummary> {
    const year = leaveYear ?? (await this.currentLeaveYear());
    const today = await this.today();
    const requests = await this.requests.find({
      where: {
        userId,
        leaveYear: year,
        status: In([
          LeaveRequestStatus.PENDING,
          LeaveRequestStatus.APPROVED,
          LeaveRequestStatus.REJECTED,
          LeaveRequestStatus.CANCELLED,
        ]),
        appliedAt: Not(IsNull()),
      },
      relations: { leaveType: true, chargedLeaveType: true, days: true },
      order: { startDate: 'DESC' },
    });

    const records: LeaveUsageSummary['records'] = [];
    const consumed = new Map<string, number>();
    const pending = new Map<string, number>();
    const types = new Map<string, LeaveTypeEntity>();
    let fullDayCount = 0;
    let halfDayCount = 0;

    for (const request of requests) {
      const charged = request.chargedLeaveType ?? request.leaveType;
      const expired = request.status === LeaveRequestStatus.PENDING && request.endDate < today;
      types.set(charged.id, charged);

      for (const day of request.days) {
        const amount = Number(day.dayFraction);

        if (amount <= 0) {
          continue;
        }

        records.push({
          requestId: request.id,
          date: day.leaveDate,
          leaveTypeName: request.leaveType.name,
          durationType: request.durationType,
          halfDayPeriod: request.halfDayPeriod,
          chargedLeaveTypeName: charged.name,
          amount,
          status: request.status,
        });

        if (request.status === LeaveRequestStatus.APPROVED) {
          consumed.set(charged.id, (consumed.get(charged.id) ?? 0) + toUnits(amount));

          if (toUnits(amount) >= toUnits(1)) {
            fullDayCount += 1;
          } else {
            halfDayCount += 1;
          }
        } else if (request.status === LeaveRequestStatus.PENDING && !expired) {
          pending.set(charged.id, (pending.get(charged.id) ?? 0) + toUnits(amount));
        }
      }
    }

    // Every type the employee can see a balance for, so "0 consumed" is shown rather than
    // a type silently missing from the summary.
    for (const balance of await this.balancesFor(userId, year)) {
      if (!types.has(balance.leaveTypeId)) {
        const type = await this.leaveTypes.findOneBy({ id: balance.leaveTypeId });

        if (type) {
          types.set(type.id, type);
        }
      }
    }

    const fromUnitsOf = (units: number | undefined): number => (units ?? 0) / 100;

    return {
      leaveYear: year,
      fullDayCount,
      halfDayCount,
      consumedDays: fromUnitsOf([...consumed.values()].reduce((a, b) => a + b, 0)),
      pendingDays: fromUnitsOf([...pending.values()].reduce((a, b) => a + b, 0)),
      byType: [...types.values()]
        .sort((left, right) => left.displayOrder - right.displayOrder)
        .map((type) => ({
          leaveTypeId: type.id,
          leaveTypeName: type.name,
          leaveTypeCode: type.code,
          color: type.color,
          consumedDays: fromUnitsOf(consumed.get(type.id)),
          pendingDays: fromUnitsOf(pending.get(type.id)),
        })),
      records: records.sort(
        (left, right) =>
          right.date.localeCompare(left.date) || left.requestId.localeCompare(right.requestId),
      ),
    };
  }

  /**
   * Overlapping requests from the same team, grouped, for HR.
   *
   * One query over the day rows in the window -- joined to their requests and to each
   * employee's *current* team -- then grouped in memory by the pure rules: two or more
   * pending or approved requests from one active team overlapping on a date, with
   * consecutive dates holding the same requests merged into one range. HR never has to know
   * who is in which team to see a clash. Rejected and cancelled requests on those dates come
   * along for context and are never counted.
   *
   * Defaults to today and the following ninety days, the span a decision is still useful
   * for; past dates can be asked for and are read-only.
   */
  async teamConflicts(options: {
    from?: string | undefined;
    to?: string | undefined;
    teamId?: string | undefined;
    requestId?: string | undefined;
  }): Promise<LeaveConflictGroup[]> {
    const today = await this.today();
    const from = options.from ?? today;
    const to = options.to ?? addDays(from, CONFLICT_WINDOW_DAYS);

    const query = this.dataSource
      .getRepository(LeaveRequestDayEntity)
      .createQueryBuilder('day')
      .innerJoin('day.leaveRequest', 'request')
      .innerJoin('request.user', 'member')
      .innerJoin(TeamEntity, 'team', 'team.id = member.team_id AND team.is_active = true')
      .select([
        // As text: a raw `date` column comes back from the driver as a JS Date, and every
        // comparison here is between `YYYY-MM-DD` strings.
        'day.leave_date::text AS "leaveDate"',
        'day.day_fraction AS "dayFraction"',
        'request.id AS "requestId"',
        'request.user_id AS "userId"',
        'request.status AS "status"',
        'request.half_day_period AS "halfDayPeriod"',
        'request.end_date::text AS "endDate"',
        'team.id AS "teamId"',
      ])
      .where('day.leave_date BETWEEN :from AND :to', { from, to })
      .andWhere('day.day_fraction > 0')
      .andWhere('request.status IN (:...statuses)', {
        statuses: [
          LeaveRequestStatus.PENDING,
          LeaveRequestStatus.APPROVED,
          LeaveRequestStatus.REJECTED,
          LeaveRequestStatus.CANCELLED,
        ],
      })
      .andWhere('request.applied_at IS NOT NULL');

    if (options.teamId) {
      query.andWhere('team.id = :teamId', { teamId: options.teamId });
    }

    const raw = await query.getRawMany<{
      leaveDate: string;
      dayFraction: string;
      requestId: string;
      userId: string;
      status: LeaveRequestStatus;
      halfDayPeriod: HalfDayPeriod | null;
      endDate: string;
      teamId: string;
    }>();

    const rows: ConflictRow[] = raw
      // A pending request whose every date has passed can no longer be decided; it is not
      // part of anything HR could act on.
      .filter((row) => row.status !== LeaveRequestStatus.PENDING || row.endDate >= today)
      .map((row) => ({
        requestId: row.requestId,
        userId: row.userId,
        teamId: row.teamId,
        status: row.status as ConflictStatus,
        slot: slotOf(row, row.halfDayPeriod),
      }));

    let clusters = clusterConflicts(rows);

    if (options.requestId) {
      const id = options.requestId;
      clusters = clusters.filter(
        (cluster) => cluster.activeRequestIds.includes(id) || cluster.closedRequestIds.includes(id),
      );
    }

    if (clusters.length === 0) {
      return [];
    }

    const ids = [
      ...new Set(clusters.flatMap((c) => [...c.activeRequestIds, ...c.closedRequestIds])),
    ];
    const [requests, teams] = await Promise.all([
      this.requests.find({
        where: { id: In(ids) },
        relations: { user: { department: true, designation: true }, leaveType: true },
      }),
      this.dataSource
        .getRepository(TeamEntity)
        .find({ where: { id: In([...new Set(clusters.map((c) => c.teamId))]) } }),
    ]);
    const byId = new Map(requests.map((request) => [request.id, request]));
    const teamName = new Map(teams.map((team) => [team.id, team.name]));

    return clusters.map((cluster) => {
      const entries = [...cluster.activeRequestIds, ...cluster.closedRequestIds]
        .map((id) => byId.get(id))
        .filter((request): request is LeaveRequestEntity => request !== undefined)
        .map((request) => ({
          requestId: request.id,
          employee: toPersonSummary(request.user),
          leaveTypeName: request.leaveType.name,
          durationType: request.durationType,
          halfDayPeriod: request.halfDayPeriod,
          status: request.status,
          startDate: request.startDate,
          endDate: request.endDate,
          requestedDays: Number(request.requestedDays),
          lockState: lockStateOf(request.startDate, request.endDate, today),
          capacityOverride: request.capacityOverrideAt !== null,
        }))
        // Approved first, so the request already holding the team's place is the first row.
        .sort((left, right) => statusRank(left.status) - statusRank(right.status));

      const active = entries.filter(
        (entry) =>
          entry.status === LeaveRequestStatus.PENDING ||
          entry.status === LeaveRequestStatus.APPROVED,
      );

      return {
        key: `${cluster.teamId}:${cluster.dates[0] ?? ''}:${cluster.activeRequestIds.join(',')}`,
        teamId: cluster.teamId,
        teamName: teamName.get(cluster.teamId) ?? 'Team',
        startDate: cluster.dates[0] ?? from,
        endDate: cluster.dates.at(-1) ?? from,
        dates: cluster.dates,
        pendingCount: active.filter((entry) => entry.status === LeaveRequestStatus.PENDING).length,
        approvedCount: active.filter((entry) => entry.status === LeaveRequestStatus.APPROVED)
          .length,
        closedCount: entries.length - active.length,
        capacityExceeded: cluster.capacityExceeded,
        hasOverride: entries.some((entry) => entry.capacityOverride),
        requests: entries,
      };
    });
  }

  /**
   * "One member already on leave": keep one approved request and reject the team's other
   * overlapping pending ones, together.
   *
   * HR chooses everything. The request to keep must already be approved -- HR approves the
   * one they want first, then uses this -- and the requests to reject are exactly the ones
   * the confirmation dialog listed. Each is checked against every safeguard before anything
   * is written: pending, from somebody else in the same team, not wholly in the past, and
   * overlapping the kept leave. If any fails, nothing changes and HR is told which and why.
   * An approved request is never rejected by this, nor anything from another team or on
   * other dates.
   *
   * Atomic: one transaction under the team's lock, rows locked in a fixed order, every
   * rejection, ledger release and audit line committing together. Notifications go out only
   * after the commit, so a retry that finds the requests already rejected is refused and
   * sends nothing twice.
   */
  async resolveTeamConflict(
    actor: LeaveApprover,
    body: ResolveTeamConflictBody,
  ): Promise<ResolveTeamConflictResult> {
    const rejectIds = [...new Set(body.rejectRequestIds)];
    const reason = body.reason?.trim()
      ? body.reason.trim().slice(0, 200)
      : TEAM_CAPACITY_REJECTION_REASON;

    if (rejectIds.length === 0) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Choose at least one conflicting request to reject.',
      });
    }

    const retainedOwner = await this.requests.findOne({
      where: { id: body.retainedRequestId },
      select: { id: true, userId: true },
    });

    if (!retainedOwner) {
      throw new NotFoundException('The request to keep was not found.');
    }

    let team: { id: string; name: string } | null = null;

    await this.dataSource.transaction(async (manager) => {
      team = await this.activeTeamOf(manager, retainedOwner.userId);

      if (!team) {
        throw new ConflictException({
          code: 'TEAM_CONFLICT_NO_TEAM',
          message: 'The employee whose leave is being kept is not in an active team.',
        });
      }

      await advisoryLock(manager, 'leave-team', team.id);

      const requests = manager.getRepository(LeaveRequestEntity);
      const retained = await requests.findOne({
        where: { id: body.retainedRequestId },
        lock: { mode: 'pessimistic_write' },
      });

      if (retained?.status !== LeaveRequestStatus.APPROVED) {
        throw new ConflictException({
          code: 'TEAM_CONFLICT_RETAINED_NOT_APPROVED',
          message:
            'Approve the request you want to keep first. This action only rejects the others once one team member’s leave is approved.',
        });
      }

      // A fixed order, so two of these on overlapping sets can never wait on each other.
      const locked: LeaveRequestEntity[] = [];

      for (const id of [...rejectIds].sort()) {
        const row = await requests.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });

        if (!row) {
          throw new NotFoundException(`Leave request ${id} was not found.`);
        }

        locked.push(row);
      }

      const today = await this.today();
      const users = await manager
        .getRepository(UserEntity)
        .find({
          where: { id: In([retained.userId, ...locked.map((row) => row.userId)]) },
          relations: { team: true },
        });
      const teamOf = (userId: string): string | null => {
        const user = users.find((candidate) => candidate.id === userId);

        return user?.team?.isActive ? user.team.id : null;
      };
      const asCandidate = async (row: LeaveRequestEntity) => ({
        requestId: row.id,
        userId: row.userId,
        teamId: teamOf(row.userId),
        status: row.status,
        lockState: lockStateOf(row.startDate, row.endDate, today),
        slots: await this.slotsOf(manager, row),
      });

      const keep = await asCandidate(retained);
      const refusals: { requestId: string; reason: string }[] = [];

      for (const row of locked) {
        const refusal = bulkRejectRefusal(keep, await asCandidate(row));

        if (refusal) {
          refusals.push({ requestId: row.id, reason: refusal });
          continue;
        }

        try {
          await this.assertMayDecide(row, actor);
        } catch (error) {
          refusals.push({
            requestId: row.id,
            reason: error instanceof ForbiddenException ? error.message : 'You may not decide it.',
          });
        }
      }

      if (refusals.length > 0) {
        throw new ConflictException({
          code: 'TEAM_CONFLICT_REFUSED',
          message:
            `Nothing was rejected: ${String(refusals.length)} of the selected request(s) cannot be rejected as part of this conflict. ${refusals[0]?.reason ?? ''}`.trim(),
          details: { refusals },
        });
      }

      for (const row of locked) {
        await this.rejectLocked(manager, row, actor.id, reason);
      }

      await this.audit.record(
        {
          actorUserId: actor.id,
          action: AuditAction.LEAVE_TEAM_CONFLICT_RESOLVED,
          entityType: 'leave_request',
          entityId: retained.id,
          newValues: {
            teamId: team.id,
            teamName: team.name,
            retainedRequestId: retained.id,
            rejectedRequestIds: locked.map((row) => row.id),
            dates: [
              ...new Set(
                keep.slots.filter((slot) => slot.dayFraction > 0).map((slot) => slot.leaveDate),
              ),
            ],
            reason,
          },
        },
        manager,
      );
    });

    const retained = await this.findOne(body.retainedRequestId);
    const rejected = await Promise.all(rejectIds.map((id) => this.findOne(id)));

    for (const request of rejected) {
      this.emitDecided(request, actor.id, false, reason);
    }

    return { retained, rejected };
  }

  async currentLeaveYear(): Promise<number> {
    const settings = await this.settings.get();
    const today = new Date().toLocaleDateString('en-CA', { timeZone: settings.timezone });

    return leaveYearOf(today, settings.leaveYearStartMonth);
  }

  /**
   * Expands a range into one row per calendar date, marking which are chargeable.
   *
   * Weekends come from the attendance policy and holidays from the holiday table, so
   * neither is assumed. Non-working days are kept with a zero fraction rather than
   * dropped, which is what lets the interface explain why 1-7 July costs five days. A half
   * day is one date at 0.5 -- or at zero, with the reason, if that date is not a working day.
   */
  private async expandDays(
    userId: string,
    startDate: string,
    endDate: string,
    durationType: LeaveDurationType = LeaveDurationType.FULL_DAY,
    halfDayPeriod: HalfDayPeriod | null = null,
  ): Promise<
    { leaveDate: string; dayFraction: number; nonWorkingReason: NonWorkingReason | null }[]
  > {
    const user = await this.users.getById(userId);
    const policyVersion = await this.users.resolvePolicyVersion(user, startDate);
    const workingDays = policyVersion?.workingDays ?? [1, 2, 3, 4, 5];
    const holidayRows = await this.holidays.find({ where: { isActive: true } });
    const holidayDates = new Set(holidayRows.map((holiday) => holiday.holidayDate));
    const half = durationType === LeaveDurationType.HALF_DAY && halfDayPeriod !== null;
    const dates = half ? [startDate] : datesBetween(startDate, endDate);

    return dates.map((leaveDate) => {
      if (holidayDates.has(leaveDate)) {
        return { leaveDate, dayFraction: 0, nonWorkingReason: NonWorkingReason.HOLIDAY };
      }

      if (!workingDays.includes(isoWeekday(leaveDate))) {
        return { leaveDate, dayFraction: 0, nonWorkingReason: NonWorkingReason.WEEKEND };
      }

      return { leaveDate, dayFraction: half ? 0.5 : 1, nonWorkingReason: null };
    });
  }

  /** A prospective request's dates as slots, for an overlap check before anything is saved. */
  private async slotsFor(
    userId: string,
    startDate: string,
    endDate: string,
    durationType: LeaveDurationType,
    halfDayPeriod: HalfDayPeriod | null,
  ): Promise<DaySlot[]> {
    return (await this.expandDays(userId, startDate, endDate, durationType, halfDayPeriod)).map(
      (day) => slotOf(day, halfDayPeriod),
    );
  }

  /** A saved request's chargeable dates, read through the caller's transaction. */
  private async slotsOf(manager: EntityManager, request: LeaveRequestEntity): Promise<DaySlot[]> {
    const days = await manager
      .getRepository(LeaveRequestDayEntity)
      .find({ where: { leaveRequestId: request.id } });

    return days.map((day) => slotOf(day, request.halfDayPeriod));
  }

  private async saveDays(
    manager: EntityManager,
    leaveRequestId: string,
    days: { leaveDate: string; dayFraction: number; nonWorkingReason: NonWorkingReason | null }[],
  ): Promise<void> {
    const repository = manager.getRepository(LeaveRequestDayEntity);

    await repository.save(
      days.map((day) =>
        repository.create({
          leaveRequestId,
          leaveDate: day.leaveDate,
          dayFraction: day.dayFraction.toFixed(2),
          nonWorkingReason: day.nonWorkingReason,
        }),
      ),
    );
  }

  /**
   * Measures a request against every rule, and gathers what the form and the server need.
   *
   * Structural refusals are about the request itself and apply to a draft too: the dates, the
   * leave type, a half day's shape, and overlap with the employee's own leave. Filing refusals
   * apply once it is submitted: the monthly allowance and the balance. Team conflicts are never
   * a refusal here -- submission stays possible, and the conflict is shown to the employee and
   * carried to HR.
   *
   * Pass the transaction when one is held, so everything is read as the employee's lock sees
   * it.
   */
  private async evaluate(
    shape: RequestShape,
    options: { appliedOn: string; manager?: EntityManager; excludeRequestId?: string },
  ): Promise<Evaluation> {
    const manager = options.manager ?? this.dataSource.manager;
    const settings = await this.settings.get();
    const today = businessDate(settings.timezone);
    const structural: Blocker[] = [];
    const filing: Blocker[] = [];
    const half = shape.durationType === LeaveDurationType.HALF_DAY;
    const leaveYear = leaveYearOf(shape.startDate, settings.leaveYearStartMonth);

    const empty: Evaluation = {
      leaveType: null,
      leaveYear,
      days: [],
      slots: [],
      requestedDays: 0,
      charged: null,
      passedOver: [],
      allFunders: [],
      balance: null,
      monthly: null,
      assessment: NOT_ASSESSED,
      teamConflict: null,
      structural,
      filing,
    };

    if (shape.endDate < shape.startDate) {
      structural.push({
        code: 'LEAVE_INVALID_RANGE',
        message: 'The end date cannot fall before the start date.',
        status: 'BAD_REQUEST',
      });

      return empty;
    }

    // Leave is applied for, not recorded after the fact. "Today" is the organisation's date,
    // so a request filed late in the evening in Dhaka is not refused for being yesterday in UTC.
    if (shape.startDate < today) {
      structural.push({
        code: 'LEAVE_START_IN_PAST',
        message: 'Leave cannot start before today. Choose today or a later date.',
        status: 'BAD_REQUEST',
      });
    }

    if (leaveYearOf(shape.endDate, settings.leaveYearStartMonth) !== leaveYear) {
      structural.push({
        code: 'LEAVE_SPANS_YEARS',
        message: 'A request cannot span two leave years. Please file one request per year.',
        status: 'BAD_REQUEST',
      });
    }

    const leaveType = await manager
      .getRepository(LeaveTypeEntity)
      .findOne({ where: { id: shape.leaveTypeId, isActive: true } });

    if (!leaveType) {
      structural.push({
        code: 'LEAVE_TYPE_NOT_FOUND',
        message: 'Leave type not found or no longer available.',
        status: 'NOT_FOUND',
      });

      return empty;
    }

    const allowed = await this.allowedLeaveTypeIds(shape.userId);

    if (allowed && !allowed.has(leaveType.id)) {
      structural.push({
        code: 'LEAVE_TYPE_NOT_AVAILABLE',
        message: `${leaveType.name} is not available on your employment type.`,
        status: 'FORBIDDEN',
      });
    }

    if (half) {
      if (leaveType.halfDayFundingOrder === null) {
        structural.push({
          code: 'LEAVE_HALF_DAY_NOT_ALLOWED',
          message: `${leaveType.name} cannot be taken as a half day. Half days are available for Casual Leave and Annual Leave.`,
          status: 'BAD_REQUEST',
        });
      }

      if (shape.startDate !== shape.endDate) {
        structural.push({
          code: 'LEAVE_HALF_DAY_SINGLE_DATE',
          message: 'A half day covers a single date. Choose the same start and end date.',
          status: 'BAD_REQUEST',
        });
      }

      if (shape.halfDayPeriod === null) {
        structural.push({
          code: 'LEAVE_HALF_DAY_PERIOD_REQUIRED',
          message: 'Choose which half of the day: the first half or the second half.',
          status: 'BAD_REQUEST',
        });
      }
    }

    const days = await this.expandDays(
      shape.userId,
      shape.startDate,
      shape.endDate,
      shape.durationType,
      shape.halfDayPeriod,
    );
    const slots = days.map((day) => slotOf(day, shape.halfDayPeriod));
    const requestedDays = sumDays(days.map((day) => day.dayFraction));

    if (requestedDays <= 0) {
      filing.push({
        code: 'LEAVE_NO_WORKING_DAYS',
        message: half
          ? 'That date is not a working day. Choose a working day for a half day.'
          : 'That range contains no working days. Choose dates that include at least one.',
        status: 'BAD_REQUEST',
      });
    }

    const clash = await this.ownOverlap(manager, shape.userId, slots, options.excludeRequestId);

    if (clash) {
      structural.push({
        code: 'LEAVE_DATES_OVERLAP',
        message: `You already have leave covering ${clash.startDate === clash.endDate ? clash.startDate : `${clash.startDate} to ${clash.endDate}`}.`,
        status: 'CONFLICT',
      });
    }

    // The monthly cap on the type asked for. A half day of casual leave counts against it
    // whichever balance ends up paying, because it is a casual-leave request.
    let monthly: Evaluation['monthly'] = null;

    if (leaveType.monthlyLimitDays !== null && requestedDays > 0) {
      const existing = await this.monthlySlots(manager, shape.userId, leaveType.id, slots, {
        approvedOnly: false,
        excludeRequestId: options.excludeRequestId,
        today,
      });
      const months = monthlyAllowance(Number(leaveType.monthlyLimitDays), existing, slots);
      monthly = { leaveTypeName: leaveType.name, months };
      const breach = months.find((line) => line.exceeded);

      if (breach) {
        filing.push({
          code: 'LEAVE_MONTHLY_LIMIT_EXCEEDED',
          message: monthlyAllowanceMessage(leaveType.name, breach),
          status: 'CONFLICT',
        });
      }
    }

    // Who pays. A full day is the type asked for; a half day is the first type in the
    // half-day order with half a day to spend and, where it has a monthly cap, room left.
    let charged: Evaluation['charged'] = null;
    let passedOver: string[] = [];
    let allFunders: string[] = [];
    let balance: Evaluation['balance'] = null;

    if (half && leaveType.halfDayFundingOrder !== null) {
      const funding = await this.fundingFor(manager, shape.userId, leaveYear, slots, {
        countPending: true,
        excludeRequestId: options.excludeRequestId,
        today,
      });
      const chosen = chooseHalfDayFunding(funding);
      const ordered = [...funding].sort((left, right) => left.order - right.order);

      allFunders = ordered.map((candidate) => candidate.leaveTypeName);
      passedOver = ordered
        .filter((candidate) => !chosen || candidate.order < chosen.order)
        .map((candidate) => candidate.leaveTypeName);

      if (chosen) {
        const row = await manager
          .getRepository(LeaveTypeEntity)
          .findOneByOrFail({ id: chosen.leaveTypeId });
        charged = { id: row.id, name: row.name, code: row.code };
        balance = {
          leaveTypeName: row.name,
          availableDays: chosen.availableDays,
          afterDays: sumDays([chosen.availableDays, -requestedDays]),
        };
      } else if (requestedDays > 0) {
        filing.push({
          code: 'INSUFFICIENT_LEAVE_BALANCE',
          message: `You do not have half a day of ${allFunders.join(' or ') || 'leave'} balance left, so this half day cannot be requested.`,
          status: 'CONFLICT',
        });
      }
    } else if (!half) {
      charged = { id: leaveType.id, name: leaveType.name, code: leaveType.code };
      const available = await this.availableDays(manager, shape.userId, leaveType.id, leaveYear, {
        countPending: true,
        excludeRequestId: options.excludeRequestId,
      });

      if (available !== null) {
        balance = {
          leaveTypeName: leaveType.name,
          availableDays: available.available,
          afterDays: sumDays([available.available, -requestedDays]),
        };

        if (toUnits(requestedDays) > toUnits(available.available)) {
          filing.push({
            code: 'INSUFFICIENT_LEAVE_BALANCE',
            message: `Only ${String(available.available)} day(s) of ${leaveType.name} remain${
              available.pending > 0
                ? ` once ${String(available.pending)} pending day(s) are counted`
                : ''
            }.`,
            status: 'CONFLICT',
          });
        }
      }
    }

    const notice = noticeGiven(options.appliedOn, shape.startDate);
    const policy = policyOf(leaveType);
    const verdict = policyVerdict(policy, requestedDays, notice);
    const assessment: PolicyAssessment = {
      verdict,
      reason: outOfPolicyReason(policy, requestedDays, notice)?.slice(0, 200) ?? null,
    };

    return {
      leaveType,
      leaveYear,
      days,
      slots,
      requestedDays,
      charged,
      passedOver,
      allFunders,
      balance,
      monthly,
      assessment,
      teamConflict: await this.teamConflictNotice(manager, shape.userId, slots),
      structural,
      filing,
    };
  }

  /** The first of the employee's own active requests these slots collide with, if any. */
  private async ownOverlap(
    manager: EntityManager,
    userId: string,
    slots: readonly DaySlot[],
    excludeRequestId?: string,
  ): Promise<{ startDate: string; endDate: string } | null> {
    const dates = slots.map((slot) => slot.leaveDate).sort();
    const first = dates[0];
    const last = dates.at(-1);

    if (!first || !last) {
      return null;
    }

    const others = await manager.getRepository(LeaveRequestEntity).find({
      where: {
        userId,
        status: In(ACTIVE_STATUSES),
        startDate: LessThanOrEqual(last),
        endDate: MoreThanOrEqual(first),
        ...(excludeRequestId ? { id: Not(excludeRequestId) } : {}),
      },
      relations: { days: true },
    });

    /*
     * Overlap by the half-day rule, not by the calendar span: a morning half day and an
     * afternoon half day on the same date are two halves of one day, not a clash. A request
     * whose span covers the date only through a weekend inside it does not clash either --
     * except that a full day off is a full day, so any working-day overlap is refused.
     */
    const clash = others.find((other) => {
      const theirs = other.days.map((day) => slotOf(day, other.halfDayPeriod));

      return overlappingDates(slots, theirs).length > 0;
    });

    return clash ? { startDate: clash.startDate, endDate: clash.endDate } : null;
  }

  /** Refuses slots that collide with the employee's own active leave. */
  private async assertNoOwnOverlap(
    manager: EntityManager,
    userId: string,
    slots: readonly DaySlot[],
    excludeRequestId?: string,
  ): Promise<void> {
    const clash = await this.ownOverlap(manager, userId, slots, excludeRequestId);

    if (clash) {
      throw new ConflictException({
        code: 'LEAVE_DATES_OVERLAP',
        message: `You already have leave covering ${clash.startDate} to ${clash.endDate}.`,
      });
    }
  }

  /**
   * Every day already counted against a type's monthly cap in the months these slots touch.
   *
   * A request counts against a type's cap when it is a request *for* that type, or when that
   * type is the balance paying for it -- so a half day of annual leave paid from casual leave
   * uses casual leave's monthly allowance too, and the cap cannot be got round by asking for
   * the other type. Pending requests count unless `approvedOnly`, because a pending request
   * has reserved its share; a pending request whose dates have all passed reserves nothing.
   * Rejected, cancelled and draft requests never count, which is how their share is released.
   */
  private async monthlySlots(
    manager: EntityManager,
    userId: string,
    leaveTypeId: string,
    slots: readonly DaySlot[],
    options: { approvedOnly: boolean; excludeRequestId?: string | undefined; today: string },
  ): Promise<DaySlot[]> {
    const months = [...new Set(slots.map((slot) => monthOfDate(slot.leaveDate)))].sort();
    const first = months[0];
    const last = months.at(-1);

    if (!first || !last) {
      return [];
    }

    const from = `${first}-01`;
    const to = addDays(`${nextMonth(last)}-01`, -1);
    const statuses = options.approvedOnly ? [LeaveRequestStatus.APPROVED] : ACTIVE_STATUSES;
    const requestWhere = {
      userId,
      status: In(statuses),
      ...(options.excludeRequestId ? { id: Not(options.excludeRequestId) } : {}),
    };

    const rows = await manager.getRepository(LeaveRequestDayEntity).find({
      where: [
        { leaveDate: Between(from, to), leaveRequest: { ...requestWhere, leaveTypeId } },
        {
          leaveDate: Between(from, to),
          leaveRequest: { ...requestWhere, chargedLeaveTypeId: leaveTypeId },
        },
      ],
      relations: { leaveRequest: true },
    });

    const seen = new Set<string>();

    return rows
      .filter((row) => {
        // Both branches of the OR can return one row; count it once.
        if (seen.has(row.id)) {
          return false;
        }

        seen.add(row.id);

        return (
          row.leaveRequest.status !== LeaveRequestStatus.PENDING ||
          row.leaveRequest.endDate >= options.today
        );
      })
      .map((row) => slotOf(row, row.leaveRequest.halfDayPeriod));
  }

  /**
   * What one balance can still spend: what is left, less what pending requests hold.
   *
   * `countPending` is true at submission -- everything already queued counts against the
   * employee -- and false at approval, where only approved leave has been spent. Null when the
   * type has no balance row for this employee to read, which is a type they may not take.
   */
  private async availableDays(
    manager: EntityManager,
    userId: string,
    leaveTypeId: string,
    leaveYear: number,
    options: { countPending: boolean; excludeRequestId?: string | undefined },
  ): Promise<{ available: number; pending: number } | null> {
    const balance = (await this.balancesFor(userId, leaveYear, manager)).find(
      (entry) => entry.leaveTypeId === leaveTypeId,
    );

    if (!balance) {
      return null;
    }

    let own = 0;

    if (options.countPending && options.excludeRequestId) {
      const self = await manager.getRepository(LeaveRequestEntity).findOne({
        where: { id: options.excludeRequestId },
        select: { id: true, status: true, chargedLeaveTypeId: true, requestedDays: true },
      });

      if (self?.status === LeaveRequestStatus.PENDING && self.chargedLeaveTypeId === leaveTypeId) {
        own = Number(self.requestedDays);
      }
    }

    const pending = options.countPending ? Math.max(0, sumDays([balance.reserved, -own])) : 0;

    return { available: sumDays([balance.remaining, -pending]), pending };
  }

  /** Every type that can pay for a half day, with what each could spend on these dates. */
  private async fundingFor(
    manager: EntityManager,
    userId: string,
    leaveYear: number,
    slots: readonly DaySlot[],
    options: { countPending: boolean; excludeRequestId?: string | undefined; today: string },
  ): Promise<FundingCandidate[]> {
    const funders = await manager.getRepository(LeaveTypeEntity).find({
      where: { isActive: true, halfDayFundingOrder: Not(IsNull()) },
    });
    const allowed = await this.allowedLeaveTypeIds(userId);
    const month = monthOfDate(slots[0]?.leaveDate ?? '');
    const candidates: FundingCandidate[] = [];

    for (const funder of funders) {
      if (allowed && !allowed.has(funder.id)) {
        continue;
      }

      const available = await this.availableDays(manager, userId, funder.id, leaveYear, options);

      if (!available) {
        continue;
      }

      candidates.push({
        leaveTypeId: funder.id,
        leaveTypeName: funder.name,
        order: funder.halfDayFundingOrder ?? Number.MAX_SAFE_INTEGER,
        availableDays: available.available,
        monthlyRoomDays:
          funder.monthlyLimitDays === null
            ? null
            : monthlyRoomDays(
                Number(funder.monthlyLimitDays),
                await this.monthlySlots(manager, userId, funder.id, slots, {
                  approvedOnly: !options.countPending,
                  excludeRequestId: options.excludeRequestId,
                  today: options.today,
                }),
                month,
              ),
      });
    }

    return candidates;
  }

  /** The employee's team, if they are in one that is active. Only then does capacity apply. */
  private async activeTeamOf(
    manager: EntityManager,
    userId: string,
  ): Promise<{ id: string; name: string } | null> {
    const user = await manager
      .getRepository(UserEntity)
      .findOne({ where: { id: userId }, relations: { team: true } });

    return user?.team?.isActive ? { id: user.team.id, name: user.team.name } : null;
  }

  /**
   * Requests of other current members of a team touching these dates.
   *
   * By *current* membership, so moving somebody to another team changes the conflicts the
   * moment it is saved. Pending requests whose dates have all passed are left out, since
   * they can no longer be decided.
   */
  private async teamRequestsTouching(
    manager: EntityManager,
    teamId: string,
    exceptUserId: string,
    slots: readonly DaySlot[],
    statuses: LeaveRequestStatus[],
  ): Promise<LeaveRequestEntity[]> {
    const dates = slots
      .filter((slot) => slot.dayFraction > 0)
      .map((slot) => slot.leaveDate)
      .sort();
    const first = dates[0];
    const last = dates.at(-1);

    if (!first || !last) {
      return [];
    }

    const today = await this.today();

    return (
      await manager.getRepository(LeaveRequestEntity).find({
        where: {
          status: In(statuses),
          startDate: LessThanOrEqual(last),
          endDate: MoreThanOrEqual(first),
          userId: Not(exceptUserId),
          user: { teamId },
        },
        relations: { days: true, user: true },
      })
    ).filter(
      (request) => request.status !== LeaveRequestStatus.PENDING || request.endDate >= today,
    );
  }

  /** The approved team-mates a request would collide with, by name. */
  private async capacityConflictsFor(
    manager: EntityManager,
    request: LeaveRequestEntity,
    slots: readonly DaySlot[],
    teamId: string,
  ): Promise<{ requestId: string; employeeName: string; dates: string[] }[]> {
    const approved = await this.teamRequestsTouching(manager, teamId, request.userId, slots, [
      LeaveRequestStatus.APPROVED,
    ]);
    const owners = new Map(approved.map((row) => [row.id, row]));
    const others: TeamRequest[] = approved.map((row) => ({
      requestId: row.id,
      userId: row.userId,
      slots: row.days.map((day) => slotOf(day, row.halfDayPeriod)),
    }));

    return capacityConflicts({ userId: request.userId, slots }, others).map((conflict) => ({
      requestId: conflict.requestId,
      employeeName: fullName(
        owners.get(conflict.requestId)?.user ?? { firstName: '', lastName: '' },
      ),
      dates: conflict.dates,
    }));
  }

  /**
   * Who else in the employee's team is away on these dates, for the employee to see.
   *
   * Names and dates only -- never the leave type or the reason, which are not a team-mate's
   * business and may be medical. Approved leave carries the coordination warning; pending
   * requests are listed so the employee knows others are waiting on HR for the same days.
   */
  private async teamConflictNotice(
    manager: EntityManager,
    userId: string,
    slots: readonly DaySlot[],
  ): Promise<LeaveTeamConflictNotice | null> {
    const team = await this.activeTeamOf(manager, userId);

    if (!team) {
      return null;
    }

    const touching = await this.teamRequestsTouching(
      manager,
      team.id,
      userId,
      slots,
      ACTIVE_STATUSES,
    );
    const approved: LeaveTeamConflictNotice['approved'] = [];
    const pending: LeaveTeamConflictNotice['pending'] = [];

    for (const row of touching) {
      const dates = overlappingDates(
        slots,
        row.days.map((day) => slotOf(day, row.halfDayPeriod)),
      );

      if (dates.length === 0) {
        continue;
      }

      const entry = { employeeName: fullName(row.user), dates };
      (row.status === LeaveRequestStatus.APPROVED ? approved : pending).push(entry);
    }

    if (approved.length === 0 && pending.length === 0) {
      return null;
    }

    return {
      teamName: team.name,
      approved,
      pending,
      message: approved.length > 0 ? TEAM_CONFLICT_WARNING : null,
    };
  }

  /**
   * Loads a request and refuses the transition unless it is still in an expected state.
   *
   * `SELECT ... FOR UPDATE` serialises two reviewers acting at once: the second waits,
   * then finds the status already changed and is told so, instead of both decisions
   * landing and the balance being moved twice.
   */
  private async lockForTransition(
    manager: EntityManager,
    id: string,
    allowed: LeaveRequestStatus[],
  ): Promise<LeaveRequestEntity> {
    const request = await manager
      .getRepository(LeaveRequestEntity)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });

    if (!request) {
      throw new NotFoundException('Leave request not found.');
    }

    if (!allowed.includes(request.status)) {
      throw new ConflictException({
        code: 'LEAVE_REQUEST_ALREADY_PROCESSED',
        message: `This request is ${request.status.toLowerCase()} and can no longer be changed.`,
      });
    }

    return request;
  }

  /**
   * Refuses a request the balance cannot cover.
   *
   * `countPending` differs by moment, and getting it wrong is the easy mistake here.
   * When an employee files or submits a request, days already awaiting a decision must
   * count against them -- otherwise someone with fifteen days could file three separate
   * fifteen-day requests and leave HR to discover the problem one approval too late.
   * When HR approves, they must not: only approved leave has actually been spent, and a
   * second request still sitting in the queue should not block the first from being
   * granted.
   */
  private async assertSufficientBalance(
    userId: string,
    leaveTypeId: string,
    leaveYear: number,
    requestedDays: number,
    countPending: boolean,
    /**
     * Days this same request is already holding, when it is being edited.
     *
     * Without it an edit would be checked against a reservation it is itself about to
     * replace, so shortening a request that used the whole balance would be refused for
     * lack of balance it was only holding on its own behalf.
     */
    ownReservation = 0,
    /** Read through this transaction, when the caller holds one. */
    manager?: EntityManager,
    /**
     * Approved days this same request already spent and is about to give back, when an
     * approved leave is being moved: they are available to its new dates.
     */
    releasing = 0,
  ): Promise<void> {
    const balances = await this.balancesFor(userId, leaveYear, manager);
    const balance = balances.find((entry) => entry.leaveTypeId === leaveTypeId);

    if (!balance) {
      return;
    }

    const pending = countPending ? Math.max(0, sumDays([balance.reserved, -ownReservation])) : 0;
    const available = sumDays([balance.remaining, releasing, -pending]);

    if (toUnits(requestedDays) > toUnits(available)) {
      throw new ConflictException({
        code: 'INSUFFICIENT_LEAVE_BALANCE',
        message: `Only ${String(available)} day(s) of ${balance.leaveTypeName} remain${
          pending > 0 ? ` once ${String(pending)} pending day(s) are counted` : ''
        }.`,
      });
    }
  }

  /**
   * Which requests belong in this person's queue, or null when none do.
   *
   * A manager's reports; and for HR, whoever holds the whole capability, the people whose
   * leave falls to them because nobody manages them. HR does not see a managed employee's
   * request here -- they read it on the history page, where it is news rather than a task,
   * since the decision is the manager's. Their own request is left out unless they are their
   * own manager, which the self-review rule refuses anyway.
   */
  private async queueScope(
    actor: LeaveApprover,
  ): Promise<FindOptionsWhere<LeaveRequestEntity> | null> {
    /*
     * The queue belongs to whoever decides leave, which is HR and the administrators.
     *
     * A manager has no queue any more. They are told about every request their reports file
     * and they answer the handover on the ones that are granted, but the decision is one
     * desk's -- so their scope here is nothing at all rather than a list they cannot act on.
     */
    if (!actor.permissions.includes(Permission.LEAVE_APPROVE)) {
      return null;
    }

    const own = await this.users.routeLeaveFor(actor.id);
    /*
     * Everybody's requests except the ones this actor may not answer.
     *
     * Their own, unless they were appointed as their own manager; and, for an HR user who is
     * not an administrator, the requests of everybody else who decides leave -- those are an
     * administrator's to answer, which is what stops two HR colleagues waving each other's
     * leave through. Expressed as an exclusion so that a new employee is in the queue the
     * moment they file, without anybody rebuilding a list of who is included.
     */
    const excluded = new Set<string>();

    if (!decidesOwn(own, actor.id)) {
      excluded.add(actor.id);
    }

    if (!actor.permissions.includes(Permission.PERMISSION_MANAGE)) {
      for (const id of await this.users.leaveDeciderIds()) {
        if (id !== actor.id || !decidesOwn(own, actor.id)) {
          excluded.add(id);
        }
      }
    }

    return excluded.size > 0 ? { userId: Not(In([...excluded])) } : {};
  }

  /**
   * Whether this actor may decide this particular request.
   *
   * Asked again here rather than trusted from the queue, because the queue only decides what
   * is drawn. A manager who knows another manager's request id, or who kept a page open after
   * their reports moved, still has to pass this -- which is the difference between a filtered
   * list and an access rule.
   *
   * Self-review is refused first and separately. Holding the whole queue does not include
   * your own request: an HR user may decide anybody's leave except their own, which is the
   * same principle that stops an administrator changing their own role. The one exception is
   * somebody explicitly named as their own manager, which is how the organisation records the
   * people nobody sits above -- an appointment an administrator has to make, not a gap.
   */
  private async assertMayDecide(request: LeaveRequestEntity, actor: LeaveApprover): Promise<void> {
    const route = await this.users.routeLeaveFor(request.userId);

    if (request.userId === actor.id && !decidesOwn(route, actor.id)) {
      throw new ForbiddenException('You cannot decide your own leave request.');
    }

    if (!mayDecide(actor, route, request.userId)) {
      throw new ForbiddenException(
        route.to === 'ADMIN'
          ? 'Leave for somebody who approves leave themselves is decided by an administrator.'
          : 'That request is decided by somebody else.',
      );
    }
  }

  /**
   * Whether this actor may oversee this leave: propose a change, cancel it, record a handover.
   *
   * A narrower question than deciding it, and asked separately for that reason. Leave that
   * approved itself is announced to HR and to the administrators so they know it happened;
   * only the employee's own manager acts on it. Holding the whole approval queue does not
   * make somebody everybody's manager.
   */
  private async assertMayManage(request: LeaveRequestEntity, actor: LeaveApprover): Promise<void> {
    const managerId = await this.users.managerIdOf(request.userId);

    if (!mayManage(actor.id, request.userId, managerId)) {
      throw new ForbiddenException('Only this employee’s manager can act on their leave.');
    }
  }

  /**
   * Announces a request that has just been filed: a task for HR, and a receipt for the
   * employee.
   *
   * Both carry the team conflict when there is one. HR is told how many team-mates are
   * already approved or waiting on the same dates, so a clash is visible before the request
   * is opened; the employee's receipt repeats the warning they saw on the form, and says
   * plainly that the request is waiting for HR rather than approved.
   */
  private announceSubmission(
    request: LeaveRequestResponse,
    teamConflict: LeaveTeamConflictNotice | null,
  ): void {
    const conflict = teamConflict
      ? {
          teamName: teamConflict.teamName,
          approvedCount: teamConflict.approved.length,
          pendingCount: teamConflict.pending.length,
          message: teamConflict.message,
        }
      : null;

    this.events.emit(NotificationEvent.LEAVE_REQUESTED, {
      requestId: request.id,
      userId: request.employee.id,
      employeeName: request.employee.fullName,
      leaveTypeName: request.leaveTypeName,
      startDate: request.startDate,
      endDate: request.endDate,
      requestedDays: request.requestedDays,
      teamConflict: conflict,
    });

    this.events.emit(NotificationEvent.LEAVE_SUBMITTED, {
      requestId: request.id,
      userId: request.employee.id,
      leaveTypeName: request.leaveTypeName,
      startDate: request.startDate,
      endDate: request.endDate,
      requestedDays: request.requestedDays,
      chargedLeaveTypeName: request.chargedLeaveType.name,
      teamConflict: conflict,
    });
  }

  /**
   * Announces a decision, once the transaction has committed.
   *
   * Emitted here rather than inside the transaction on purpose: a rolled-back approval that
   * had already told the employee would be worse than one nobody heard about, and a retried
   * call that is refused as already processed emits nothing at all.
   */
  private emitDecided(
    request: LeaveRequestResponse,
    reviewerId: string,
    approved: boolean,
    comment?: string,
    deductionNote: string | null = null,
  ): void {
    this.events.emit(NotificationEvent.LEAVE_DECIDED, {
      requestId: request.id,
      userId: request.employee.id,
      leaveTypeName: request.leaveTypeName,
      startDate: request.startDate,
      endDate: request.endDate,
      approved,
      reviewerId,
      reviewerName: request.reviewedBy?.fullName ?? '',
      comment: comment ?? null,
      deductionNote,
    });
  }

  /**
   * One ledger movement for a request.
   *
   * Written against the balance that pays -- the request's `chargedLeaveTypeId` unless told
   * otherwise -- so a reservation is released from the type it was taken from, and approved
   * days are charged to the type that finally pays, even when the two differ.
   */
  private async writeLedger(
    manager: EntityManager,
    request: Pick<LeaveRequestEntity, 'id' | 'userId' | 'leaveYear' | 'chargedLeaveTypeId'>,
    transactionType: LeaveTransactionType,
    amount: number,
    leaveTypeId: string = request.chargedLeaveTypeId,
  ): Promise<void> {
    const ledger = manager.getRepository(LeaveBalanceTransactionEntity);
    await ledger.save(
      ledger.create({
        userId: request.userId,
        leaveTypeId,
        leaveYear: request.leaveYear,
        leaveRequestId: request.id,
        transactionType,
        amount: amount.toFixed(2),
      }),
    );
  }
}

/** Approved, then pending, then the closed ones: the order a conflict group is read in. */
function statusRank(status: LeaveRequestStatus): number {
  switch (status) {
    case LeaveRequestStatus.APPROVED:
      return 0;
    case LeaveRequestStatus.PENDING:
      return 1;
    case LeaveRequestStatus.REJECTED:
      return 2;
    default:
      return 3;
  }
}

/**
 * How a year's entitlement was reached.
 *
 * An absent row is not an error: it means the entitlement pass has not looked at this
 * employee yet, which is the honest reading of "nothing computed yet".
 */
function toEntitlementBreakdown(
  cycleWorkingDays: number,
  row: LeaveEntitlementEntity | null,
): LeaveEntitlementBreakdown {
  return {
    eligibilityStartDate: row?.eligibilityStartDate ?? null,
    eligibleWorkingDays: row?.eligibleWorkingDays ?? 0,
    // Falls back to the leave type's own cycle, so a screen can state the rule even before
    // the first pass has computed anything for this employee.
    cycleWorkingDays: row?.cycleWorkingDays ?? cycleWorkingDays,
    roundingPolicy: row?.roundingPolicy ?? 'FLOOR',
    /*
     * A part year, judged by whether eligibility began after the leave year did.
     *
     * Decided here rather than left to the client, because the client would need the
     * organisation's leave-year start month to work it out -- and a screen assuming January
     * would quietly mislabel every entitlement under a fiscal year.
     */
    prorated: row?.eligibilityStartDate
      ? row.eligibilityStartDate > leaveYearStart(row.leaveYear, 1)
      : false,
  };
}

/**
 * The ask to cancel, if anybody has made one.
 *
 * Kept after the decision either way, so a refusal is visible to the person who asked. A row
 * that simply went back to "approved" would leave them unsure whether the request had been
 * sent at all.
 */
function toCancellation(request: LeaveRequestEntity): LeaveRequestResponse['cancellation'] {
  const outcome = cancellationOutcome(request);

  if (!request.cancellationRequestedAt || !outcome) {
    return null;
  }

  return {
    requestedAt: request.cancellationRequestedAt.toISOString(),
    reason: request.cancellationReason,
    outcome,
    reviewedBy: request.cancellationReviewedBy
      ? toPersonSummary(request.cancellationReviewedBy)
      : null,
    reviewedAt: request.cancellationReviewedAt?.toISOString() ?? null,
    comment: request.cancellationReviewComment,
  };
}

/**
 * The manager's proposed change, if anybody has made one.
 *
 * Kept after the answer either way, so a manager can see they were turned down and an
 * employee can see which dates they agreed to.
 */
function toProposal(request: LeaveRequestEntity): LeaveRequestResponse['proposal'] {
  const outcome = proposalOutcome(request);

  if (!outcome || !request.proposedAt) {
    return null;
  }

  // A cancellation proposes no dates. Anything else without them is a row this cannot read.
  const kind = request.proposalKind ?? LeaveProposalKind.CHANGE;

  if (
    kind === LeaveProposalKind.CHANGE &&
    !(request.proposedStartDate && request.proposedEndDate)
  ) {
    return null;
  }

  return {
    kind,
    startDate: request.proposedStartDate,
    endDate: request.proposedEndDate,
    note: request.proposedNote,
    proposedBy: request.proposedBy ? toPersonSummary(request.proposedBy) : null,
    proposedAt: request.proposedAt.toISOString(),
    outcome,
    decidedAt: request.proposalDecidedAt?.toISOString() ?? null,
  };
}

function toLeaveTypeRef(type: LeaveTypeEntity): { id: string; name: string; code: string } {
  return { id: type.id, name: type.name, code: type.code };
}

function toLeaveRequestResponse(request: LeaveRequestEntity, today: string): LeaveRequestResponse {
  return {
    id: request.id,
    employee: toPersonSummary(request.user),
    leaveTypeId: request.leaveTypeId,
    leaveTypeName: request.leaveType.name,
    color: request.leaveType.color,
    leaveYear: request.leaveYear,
    startDate: request.startDate,
    endDate: request.endDate,
    requestedDays: Number(request.requestedDays),
    durationType: request.durationType,
    halfDayPeriod: request.halfDayPeriod,
    // Every relation load includes it; a request filed before the column existed was
    // backfilled to its own type, so the fallback only covers a partial load.
    chargedLeaveType: toLeaveTypeRef(request.chargedLeaveType ?? request.leaveType),
    projectedChargedLeaveType: request.projectedChargedLeaveType
      ? toLeaveTypeRef(request.projectedChargedLeaveType)
      : null,
    lockState: lockStateOf(request.startDate, request.endDate, today),
    team: request.user.team?.isActive
      ? { id: request.user.team.id, name: request.user.team.name }
      : null,
    capacityOverride:
      request.capacityOverrideAt && request.capacityOverrideReason
        ? {
            authorizedBy: request.capacityOverrideBy
              ? toPersonSummary(request.capacityOverrideBy)
              : null,
            at: request.capacityOverrideAt.toISOString(),
            reason: request.capacityOverrideReason,
          }
        : null,
    urgency: request.urgency,
    reason: request.reason,
    // Derived, not stored: a leave awaiting a decision on its cancellation is still an
    // approved leave in the database, because that is what it still is.
    status: publishedLeaveStatus(request),
    appliedAt: request.appliedAt?.toISOString() ?? null,
    reviewedBy: request.reviewedBy ? toPersonSummary(request.reviewedBy) : null,
    reviewedAt: request.reviewedAt?.toISOString() ?? null,
    reviewComment: request.reviewComment,
    cancellation: toCancellation(request),
    policyVerdict: request.policyVerdict,
    outOfPolicyReason: request.outOfPolicyReason,
    autoApproved: request.autoApproved,
    // Handover tracking is disabled: nothing is asked and nothing is deducted.
    handover: null,
    proposal: toProposal(request),
    manager: request.user.manager ? toPersonSummary(request.user.manager) : null,
    days: [...(request.days ?? [])]
      .sort((a, b) => a.leaveDate.localeCompare(b.leaveDate))
      .map((day) => ({
        leaveDate: day.leaveDate,
        dayFraction: Number(day.dayFraction),
        nonWorkingReason: day.nonWorkingReason,
      })),
  };
}
