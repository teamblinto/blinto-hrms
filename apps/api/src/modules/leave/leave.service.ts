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
  LeaveBalance,
  LeaveOutcome,
  LeaveRequestSummary,
  LeaveType,
  LeaveEntitlementBreakdown,
  LeaveRequest as LeaveRequestResponse,
} from '@repo/types';
import { LEAVE_OUTCOME_VALUES, leaveApprovalScope, Permission } from '@repo/types';
import {
  And,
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
} from '../../database/entities';
import {
  LeavePolicyVerdict,
  LeaveProposalKind,
  LeaveRequestStatus,
  LeaveTransactionType,
  LeaveUrgency,
  NonWorkingReason,
} from '../../database/enums';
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
  approvesItself,
  type LeaveTypePolicy,
  noticeGiven,
  outOfPolicyReason,
  policyVerdict,
} from './leave-policy';
import { hasDistinctManager } from './handover-state';
import { isCancellationProposed, isProposalPending, proposalOutcome } from './proposal-state';
import { leaveYearStart } from './working-calendar';
import { UsersService } from '../users/users.service';

/** Statuses that hold or consume balance, and so block an overlapping request. */
const ACTIVE_STATUSES = [LeaveRequestStatus.PENDING, LeaveRequestStatus.APPROVED];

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
}

export interface CreateLeaveRequestInput {
  userId: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  reason: string;
  urgency?: LeaveUrgency;
  /** False leaves the request as a draft, which holds no balance. */
  submit: boolean;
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
  // The manager rides along so a screen can say who oversees the leave without asking again.
  user: { department: true, designation: true, manager: { department: true, designation: true } },
  leaveType: true,
  reviewedBy: { department: true, designation: true },
  cancellationReviewedBy: { department: true, designation: true },
  handoverMarkedBy: { department: true, designation: true },
  proposedBy: { department: true, designation: true },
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
  async balancesFor(userId: string, leaveYear?: number): Promise<LeaveBalance[]> {
    const year = leaveYear ?? (await this.currentLeaveYear());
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
    const requests = await this.requests.find({
      where: { userId, leaveYear: year, status: In(ACTIVE_STATUSES) },
      select: { leaveTypeId: true, status: true, requestedDays: true },
    });
    const adjustments = await this.ledger.find({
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
        requests
          .filter((request) => request.leaveTypeId === type.id && request.status === status)
          .reduce((total, request) => total + Number(request.requestedDays), 0);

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

    return toLeaveRequestResponse(request);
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

    return { items: items.map(toLeaveRequestResponse), total };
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

    const items = await this.requests.find({
      /*
       * Two things need a decision, and they belong in one queue.
       *
       * A request waiting to be approved, and an approved leave whose cancellation is waiting
       * to be ruled on. Keeping the second in a queue of its own would mean a decision nobody
       * was looking at -- and the employee is waiting on it either way, since their days stay
       * spent until it is answered.
       */
      where: [
        { status: LeaveRequestStatus.PENDING, ...mine },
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

    return items.map(toLeaveRequestResponse);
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

    return items.map(toLeaveRequestResponse);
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
      { status: LeaveRequestStatus.PENDING, ...mine },
      {
        status: LeaveRequestStatus.APPROVED,
        cancellationRequestedAt: Not(IsNull()),
        cancellationReviewedAt: IsNull(),
        ...mine,
      },
    ]);
  }

  /**
   * Creates a request, either as a draft or submitted.
   *
   * Submitting reserves the days immediately, so a second request cannot be filed
   * against balance the first one is already holding.
   */
  async create(input: CreateLeaveRequestInput): Promise<LeaveRequestResponse> {
    if (input.endDate < input.startDate) {
      throw new BadRequestException('The end date cannot fall before the start date.');
    }

    const settings = await this.settings.get();

    // Leave is applied for, not recorded after the fact. Backdating would let someone
    // paper over an absence that attendance has already marked, and it would charge a
    // balance for a period the approver can no longer decide anything about. "Today" is
    // the organisation's date rather than the server's, so a request filed late in the
    // evening in Dhaka is not rejected for being yesterday in UTC.
    const today = businessDate(settings.timezone);

    if (input.startDate < today) {
      throw new BadRequestException({
        code: 'LEAVE_START_IN_PAST',
        message: 'Leave cannot start before today. Choose today or a later date.',
      });
    }

    const startMonth = settings.leaveYearStartMonth;
    const leaveYear = leaveYearOf(input.startDate, startMonth);

    if (leaveYearOf(input.endDate, startMonth) !== leaveYear) {
      // One request charges exactly one balance, which is what keeps a balance
      // reconstructable from the ledger.
      throw new BadRequestException(
        'A request cannot span two leave years. Please file one request per year.',
      );
    }

    const leaveType = await this.leaveTypes.findOne({
      where: { id: input.leaveTypeId, isActive: true },
    });

    if (!leaveType) {
      throw new NotFoundException('Leave type not found or no longer available.');
    }

    await this.assertLeaveTypeAllowed(input.userId, leaveType);

    await this.assertNoOverlap(input.userId, input.startDate, input.endDate);

    const days = await this.expandDays(input.userId, input.startDate, input.endDate);
    const requestedDays = days.reduce((total, day) => total + day.dayFraction, 0);

    if (input.submit && requestedDays <= 0) {
      throw new BadRequestException(
        'That range contains no working days. Choose dates that include at least one.',
      );
    }

    if (input.submit) {
      // Filing a new request: everything already queued counts against the employee.
      await this.assertSufficientBalance(
        input.userId,
        input.leaveTypeId,
        leaveYear,
        requestedDays,
        true,
      );
    }

    /*
     * Where the request stands against its type's notice policy, and therefore whether it
     * needs anybody's decision at all.
     *
     * Assessed at submission rather than at creation, because a draft has not been filed:
     * notice is counted from the day somebody actually asks, and a draft written a month
     * early and sent the day before gave one day's notice, not thirty.
     */
    const assessment = input.submit
      ? this.assess(leaveType, requestedDays, today, input.startDate)
      : NOT_ASSESSED;
    const autoApproved = approvesItself(assessment.verdict);

    const id = await this.dataSource.transaction(async (manager) => {
      const requests = manager.getRepository(LeaveRequestEntity);
      const appliedAt = new Date();
      const request = await requests.save(
        requests.create({
          userId: input.userId,
          leaveTypeId: input.leaveTypeId,
          leaveYear,
          startDate: input.startDate,
          endDate: input.endDate,
          requestedDays: requestedDays.toFixed(2),
          urgency: input.urgency ?? LeaveUrgency.REGULAR,
          reason: input.reason,
          status: autoApproved
            ? LeaveRequestStatus.APPROVED
            : input.submit
              ? LeaveRequestStatus.PENDING
              : LeaveRequestStatus.DRAFT,
          appliedAt: input.submit ? appliedAt : null,
          policyVerdict: assessment.verdict,
          outOfPolicyReason: assessment.reason,
          autoApproved,
          /*
           * Decided, with no reviewer.
           *
           * `reviewedAt` set beside a null `reviewedById` is exactly the state to store: the
           * request was decided, and the policy decided it. Naming the employee as their own
           * reviewer would be a lie the audit trail would then have to carry.
           */
          reviewedAt: autoApproved ? appliedAt : null,
        }),
      );

      const dayRepository = manager.getRepository(LeaveRequestDayEntity);
      await dayRepository.save(
        days.map((day) =>
          dayRepository.create({
            leaveRequestId: request.id,
            leaveDate: day.leaveDate,
            dayFraction: day.dayFraction.toFixed(2),
            nonWorkingReason: day.nonWorkingReason,
          }),
        ),
      );

      if (input.submit) {
        /*
         * One ledger entry either way, describing what actually happened.
         *
         * A request awaiting a decision holds its days (`RESERVED`); one the policy approved
         * on the spot has spent them (`USED`). Writing a reservation and immediately
         * reversing it would put two rows in the ledger for a hold that never existed.
         */
        await this.writeLedger(
          manager,
          request,
          autoApproved ? LeaveTransactionType.USED : LeaveTransactionType.RESERVED,
          -requestedDays,
        );
        await this.audit.record(
          {
            actorUserId: input.userId,
            action: autoApproved ? AuditAction.LEAVE_AUTO_APPROVED : AuditAction.LEAVE_SUBMITTED,
            entityType: 'leave_request',
            entityId: request.id,
            newValues: {
              requestedDays,
              startDate: input.startDate,
              endDate: input.endDate,
              policyVerdict: assessment.verdict,
            },
          },
          manager,
        );
      }

      return request.id;
    });

    const response = await this.findOne(id);

    if (input.submit) {
      // A draft holds nothing and has been shown to nobody, so there is nothing to announce.
      this.announceSubmission(response, autoApproved);
    }

    return response;
  }

  /**
   * Edits a request that has not been decided yet.
   *
   * Only the owner, and only while the request is a draft or still pending: once HR has
   * approved or rejected it, changing the dates would alter what was decided after the
   * fact. A pending request is holding days, so the reservation is released and rewritten
   * at the new amount inside the same transaction -- writing the new one without reversing
   * the old would double-count, and reversing without rewriting would quietly free days the
   * request still needs.
   */
  async update(
    id: string,
    input: UpdateLeaveRequestInput,
    actorUserId: string,
  ): Promise<LeaveRequestResponse> {
    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [
        LeaveRequestStatus.DRAFT,
        LeaveRequestStatus.PENDING,
      ]);

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('You may only edit your own request.');
      }

      const startDate = input.startDate ?? request.startDate;
      const endDate = input.endDate ?? request.endDate;
      const leaveTypeId = input.leaveTypeId ?? request.leaveTypeId;

      if (endDate < startDate) {
        throw new BadRequestException('The end date cannot fall before the start date.');
      }

      const settings = await this.settings.get();

      if (startDate < businessDate(settings.timezone)) {
        throw new BadRequestException({
          code: 'LEAVE_START_IN_PAST',
          message: 'Leave cannot start before today. Choose today or a later date.',
        });
      }

      const leaveYear = leaveYearOf(startDate, settings.leaveYearStartMonth);

      if (leaveYearOf(endDate, settings.leaveYearStartMonth) !== leaveYear) {
        throw new BadRequestException(
          'A request cannot span two leave years. Please file one request per year.',
        );
      }

      const leaveType = await manager
        .getRepository(LeaveTypeEntity)
        .findOne({ where: { id: leaveTypeId, isActive: true } });

      if (!leaveType) {
        throw new NotFoundException('Leave type not found or no longer available.');
      }

      // Excludes itself, or a request would always collide with its own current dates.
      await this.assertNoOverlap(request.userId, startDate, endDate, manager, id);

      const days = await this.expandDays(request.userId, startDate, endDate);
      const requestedDays = days.reduce((total, day) => total + day.dayFraction, 0);
      const wasPending = request.status === LeaveRequestStatus.PENDING;

      if (wasPending && requestedDays <= 0) {
        throw new BadRequestException(
          'That range contains no working days. Choose dates that include at least one.',
        );
      }

      if (wasPending) {
        await this.assertSufficientBalance(
          request.userId,
          leaveTypeId,
          leaveYear,
          requestedDays,
          true,
          Number(request.requestedDays),
        );
      }

      const dayRepository = manager.getRepository(LeaveRequestDayEntity);
      await dayRepository.delete({ leaveRequestId: id });
      await dayRepository.save(
        days.map((day) =>
          dayRepository.create({
            leaveRequestId: id,
            leaveDate: day.leaveDate,
            dayFraction: day.dayFraction.toFixed(2),
            nonWorkingReason: day.nonWorkingReason,
          }),
        ),
      );

      if (wasPending) {
        // Released against the old leave type and year, which may not be the new ones.
        await this.writeLedger(
          manager,
          request,
          LeaveTransactionType.REVERSAL,
          Number(request.requestedDays),
        );
      }

      /*
       * The verdict follows the dates, but the approval path does not.
       *
       * Re-measured so that a request corrected from the 20th to the 22nd is scored on the
       * notice it finally gave rather than on a slip the employee put right -- but never
       * re-routed: a pending request stays pending whatever the new dates say. Editing your
       * way out of a manager's queue would make the queue optional, and the employee still
       * gets the decision they are waiting for either way.
       *
       * Notice is counted from when they first applied, not from today, or an edit would
       * shrink the warning they actually gave.
       */
      const reassessed = wasPending
        ? this.assess(
            leaveType,
            requestedDays,
            businessDate(settings.timezone, request.appliedAt ?? new Date()),
            startDate,
          )
        : NOT_ASSESSED;

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          leaveTypeId,
          leaveYear,
          startDate,
          endDate,
          requestedDays: requestedDays.toFixed(2),
          policyVerdict: reassessed.verdict,
          outOfPolicyReason: reassessed.reason,
          ...(input.reason === undefined ? {} : { reason: input.reason }),
          ...(input.urgency === undefined ? {} : { urgency: input.urgency }),
        },
      );

      if (wasPending) {
        await this.writeLedger(
          manager,
          { ...request, leaveTypeId, leaveYear },
          LeaveTransactionType.RESERVED,
          -requestedDays,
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
            requestedDays: Number(request.requestedDays),
          },
          newValues: { startDate, endDate, requestedDays },
        },
        manager,
      );
    });

    return this.findOne(id);
  }

  /**
   * Moves a draft to pending, or straight to approved when the policy allows it.
   *
   * Notice is counted from today rather than from the day the draft was written, which is the
   * only honest reading: a draft saved a month ago and sent this afternoon told nobody
   * anything until this afternoon.
   */
  async submit(id: string, actorUserId: string): Promise<LeaveRequestResponse> {
    let autoApproved = false;

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.DRAFT]);

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('You may only submit your own request.');
      }

      const today = businessDate(await this.settings.timezone());

      // A draft can sit unsent until its start date has passed, so the same rule that
      // blocks filing backdated leave has to be re-checked at the moment it is submitted.
      if (request.startDate < today) {
        throw new BadRequestException({
          code: 'LEAVE_START_IN_PAST',
          message: 'This draft starts in the past. Update the dates before submitting it.',
        });
      }

      await this.assertNoOverlap(request.userId, request.startDate, request.endDate, manager, id);
      // A draft holds nothing, so other pending requests still count against it.
      await this.assertSufficientBalance(
        request.userId,
        request.leaveTypeId,
        request.leaveYear,
        Number(request.requestedDays),
        true,
      );

      const leaveType = await manager
        .getRepository(LeaveTypeEntity)
        .findOneOrFail({ where: { id: request.leaveTypeId } });
      const assessment = this.assess(
        leaveType,
        Number(request.requestedDays),
        today,
        request.startDate,
      );
      autoApproved = approvesItself(assessment.verdict);

      const appliedAt = new Date();

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          status: autoApproved ? LeaveRequestStatus.APPROVED : LeaveRequestStatus.PENDING,
          appliedAt,
          policyVerdict: assessment.verdict,
          outOfPolicyReason: assessment.reason,
          autoApproved,
          reviewedAt: autoApproved ? appliedAt : null,
        },
      );

      await this.writeLedger(
        manager,
        request,
        autoApproved ? LeaveTransactionType.USED : LeaveTransactionType.RESERVED,
        -Number(request.requestedDays),
      );
      await this.audit.record(
        {
          actorUserId,
          action: autoApproved ? AuditAction.LEAVE_AUTO_APPROVED : AuditAction.LEAVE_SUBMITTED,
          entityType: 'leave_request',
          entityId: id,
          newValues: { policyVerdict: assessment.verdict },
        },
        manager,
      );
    });

    const response = await this.findOne(id);
    this.announceSubmission(response, autoApproved);

    return response;
  }

  /**
   * Approves a pending request: the reservation is released and the days are consumed.
   *
   * Whoever the request is routed to may approve it -- the requester's team lead, or HR and
   * administrators, who keep the whole queue so that a lead who is away cannot leave somebody
   * waiting. Never the requester themselves, which is the same principle that stops an
   * administrator changing their own role, and the reason a lead's own leave goes to HR.
   */
  async approve(id: string, actor: LeaveApprover): Promise<LeaveRequestResponse> {
    const actorUserId = actor.id;

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.PENDING]);
      await this.assertMayDecide(request, actor);
      // Checked again here because this is the moment the days are actually spent, and
      // the balance may have moved since the request was filed.
      await this.assertSufficientBalance(
        request.userId,
        request.leaveTypeId,
        request.leaveYear,
        Number(request.requestedDays),
        false,
      );

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          status: LeaveRequestStatus.APPROVED,
          reviewedById: actorUserId,
          reviewedAt: new Date(),
          reviewComment: null,
        },
      );

      const days = Number(request.requestedDays);
      // Release the hold, then charge the days, so the ledger reads as what happened.
      await this.writeLedger(manager, request, LeaveTransactionType.REVERSAL, days);
      await this.writeLedger(manager, request, LeaveTransactionType.USED, -days);
      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_APPROVED,
          entityType: 'leave_request',
          entityId: id,
          newValues: { days },
        },
        manager,
      );
    });

    const response = await this.findOne(id);
    this.emitDecided(response, actorUserId, true);

    return response;
  }

  /** Rejects a pending request and returns the reserved days. A reason is required. */
  async reject(id: string, actor: LeaveApprover, comment: string): Promise<LeaveRequestResponse> {
    if (!comment.trim()) {
      throw new BadRequestException('A reason is required when rejecting a request.');
    }

    const actorUserId = actor.id;

    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.PENDING]);
      await this.assertMayDecide(request, actor);

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          status: LeaveRequestStatus.REJECTED,
          reviewedById: actorUserId,
          reviewedAt: new Date(),
          reviewComment: comment,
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
          entityId: id,
          newValues: { comment },
        },
        manager,
      );
    });

    const response = await this.findOne(id);
    this.emitDecided(response, actorUserId, false, comment);

    return response;
  }

  /**
   * Takes back your own leave, at any stage, and returns whatever it was holding.
   *
   * Approved leave included, and no longer a request somebody has to rule on. Giving days
   * back is not a favour that needs granting: the employee is the one person whose interests
   * a refusal would be protecting, and making them wait on a decision to *not* take time off
   * produced a queue item that was approved every time. The manager is told rather than
   * asked, which is the same relationship this whole path has -- they oversee the leave, and
   * cancelling it is the one action that belongs to the employee alone.
   *
   * A draft, a pending request and approved leave are all one operation here, because the
   * difference between them is only what has to be given back to the balance.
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
   * Records whether the work was handed over. The manager's question, and only theirs.
   *
   * Asked of the manager rather than the employee because it is the manager who knows whether
   * the work was actually covered -- an employee marking their own handover complete would be
   * a box that is always ticked and therefore says nothing.
   *
   * Changeable at any time, including long after the leave has finished. The answer starts as
   * "no" and costs ten points on the leave score while it stands, so a manager who was slow
   * to answer must be able to put it right rather than leave somebody carrying a deduction
   * for a handover they did perform.
   */
  async setHandover(
    id: string,
    actor: LeaveApprover,
    done: boolean,
  ): Promise<LeaveRequestResponse> {
    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.APPROVED]);
      await this.assertMayManage(request, actor);

      const leaveType = await manager
        .getRepository(LeaveTypeEntity)
        .findOneOrFail({ where: { id: request.leaveTypeId } });

      if (!leaveType.requiresHandover) {
        throw new BadRequestException({
          code: 'LEAVE_HANDOVER_NOT_REQUIRED',
          message: `${leaveType.name} needs no handover, so there is nothing to record.`,
        });
      }

      if (request.policyExempt) {
        throw new BadRequestException({
          code: 'LEAVE_HANDOVER_NOT_REQUIRED',
          message: 'This leave was filed before the notice policy existed, so it is not scored.',
        });
      }

      const managerId = await this.users.managerIdOf(request.userId);

      if (managerId === null || managerId === request.userId) {
        throw new BadRequestException({
          code: 'LEAVE_HANDOVER_NOT_REQUIRED',
          message: 'Nobody is named as this employee’s manager, so there is no handover to record.',
        });
      }

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          handoverDone: done,
          handoverMarkedById: actor.id,
          handoverMarkedAt: new Date(),
        },
      );

      await this.audit.record(
        {
          actorUserId: actor.id,
          action: AuditAction.LEAVE_HANDOVER_MARKED,
          entityType: 'leave_request',
          entityId: id,
          oldValues: { handoverDone: request.handoverDone },
          newValues: { handoverDone: done },
        },
        manager,
      );
    });

    return this.findOne(id);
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
      await this.assertNoOverlap(request.userId, input.startDate, input.endDate, manager, id);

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

      await this.assertNoOverlap(request.userId, startDate, endDate, manager, id);

      const days = await this.expandDays(request.userId, startDate, endDate);
      const requestedDays = days.reduce((total, day) => total + day.dayFraction, 0);

      if (requestedDays <= 0) {
        throw new BadRequestException(
          'Those dates contain no working days. Ask your manager to suggest different ones.',
        );
      }

      /*
       * The days already spent come back, and the new count is charged.
       *
       * The reversal is written first so the balance check that follows sees the days this
       * leave was itself holding: a leave that used the whole allowance must be movable
       * without appearing to exceed it. `countPending` is false for the same reason it is on
       * approval -- this leave is approved, so approved leave is what it competes with.
       */
      await this.writeLedger(
        manager,
        request,
        LeaveTransactionType.REVERSAL,
        Number(request.requestedDays),
      );
      await this.assertSufficientBalance(
        request.userId,
        request.leaveTypeId,
        request.leaveYear,
        requestedDays,
        false,
      );

      const dayRepository = manager.getRepository(LeaveRequestDayEntity);
      await dayRepository.delete({ leaveRequestId: id });
      await dayRepository.save(
        days.map((day) =>
          dayRepository.create({
            leaveRequestId: id,
            leaveDate: day.leaveDate,
            dayFraction: day.dayFraction.toFixed(2),
            nonWorkingReason: day.nonWorkingReason,
          }),
        ),
      );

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
   * Allowed at any point, including for leave that has already started or finished. That is a
   * real case -- somebody marked as away who actually worked -- and it is exactly why it needs
   * a decision rather than a button: giving back days for a day nobody was here is not
   * something an employee should be able to do alone. The reviewer sees the dates, so a
   * request about the past is refusable on sight.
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
   * dropped, which is what lets the interface explain why 1-7 July costs five days.
   */
  private async expandDays(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<
    { leaveDate: string; dayFraction: number; nonWorkingReason: NonWorkingReason | null }[]
  > {
    const user = await this.users.getById(userId);
    const policyVersion = await this.users.resolvePolicyVersion(user, startDate);
    const workingDays = policyVersion?.workingDays ?? [1, 2, 3, 4, 5];
    const holidayRows = await this.holidays.find({ where: { isActive: true } });
    const holidayDates = new Set(holidayRows.map((holiday) => holiday.holidayDate));

    return datesBetween(startDate, endDate).map((leaveDate) => {
      if (holidayDates.has(leaveDate)) {
        return { leaveDate, dayFraction: 0, nonWorkingReason: NonWorkingReason.HOLIDAY };
      }

      if (!workingDays.includes(isoWeekday(leaveDate))) {
        return { leaveDate, dayFraction: 0, nonWorkingReason: NonWorkingReason.WEEKEND };
      }

      return { leaveDate, dayFraction: 1, nonWorkingReason: null };
    });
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
  ): Promise<void> {
    const balances = await this.balancesFor(userId, leaveYear);
    const balance = balances.find((entry) => entry.leaveTypeId === leaveTypeId);

    if (!balance) {
      return;
    }

    const pending = countPending ? Math.max(0, balance.reserved - ownReservation) : 0;
    const available = balance.remaining - pending;

    if (requestedDays > available) {
      throw new ConflictException({
        code: 'INSUFFICIENT_LEAVE_BALANCE',
        message: `Only ${String(available)} day(s) of ${balance.leaveTypeName} remain${
          pending > 0 ? ` once ${String(pending)} pending day(s) are counted` : ''
        }.`,
      });
    }
  }

  /**
   * Refuses a leave type this employee's employment does not open to them.
   *
   * Checked on the server as well as hidden in the form, because a form is a suggestion: the
   * request could be replayed, and the type could be narrowed between somebody opening the
   * page and submitting it.
   */
  private async assertLeaveTypeAllowed(userId: string, leaveType: LeaveTypeEntity): Promise<void> {
    const allowed = await this.allowedLeaveTypeIds(userId);

    if (!allowed || allowed.has(leaveType.id)) {
      return;
    }

    throw new ForbiddenException({
      code: 'LEAVE_TYPE_NOT_AVAILABLE',
      message: `${leaveType.name} is not available on your employment type.`,
    });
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
   * Measures a request against its leave type's notice policy.
   *
   * The whole rule, in one place, so the two paths that file a request -- creating it
   * submitted and submitting a draft -- cannot come to different answers about the same
   * dates. The arithmetic itself is in `leave-policy.ts` and knows nothing about the
   * database.
   */
  private assess(
    leaveType: LeaveTypeEntity,
    requestedDays: number,
    appliedOn: string,
    startDate: string,
  ): PolicyAssessment {
    const policy = policyOf(leaveType);
    const notice = noticeGiven(appliedOn, startDate);
    const verdict = policyVerdict(policy, requestedDays, notice);

    return {
      verdict,
      reason: outOfPolicyReason(policy, requestedDays, notice)?.slice(0, 200) ?? null,
    };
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
   * Announces a request that has just been filed, to whoever it concerns.
   *
   * Two different announcements because they ask for two different things. A request awaiting
   * a decision goes to whoever decides it, and it is a task. One the policy approved goes to
   * the manager *and* to HR and the administrators, and it is news -- nobody has to do
   * anything, which is exactly why they have to be told: leave that needed nobody's agreement
   * would otherwise be invisible until somebody failed to turn up.
   */
  private announceSubmission(request: LeaveRequestResponse, autoApproved: boolean): void {
    if (!autoApproved) {
      this.emitRequested(request);

      return;
    }

    this.events.emit(NotificationEvent.LEAVE_AUTO_APPROVED, {
      requestId: request.id,
      userId: request.employee.id,
      employeeName: request.employee.fullName,
      leaveTypeName: request.leaveTypeName,
      startDate: request.startDate,
      endDate: request.endDate,
      requestedDays: request.requestedDays,
    });
  }

  /** Refuses a range that collides with a request already holding or consuming balance. */
  private async assertNoOverlap(
    userId: string,
    startDate: string,
    endDate: string,
    manager?: EntityManager,
    excludeRequestId?: string,
  ): Promise<void> {
    const repository = manager ? manager.getRepository(LeaveRequestEntity) : this.requests;

    const clashes = await repository.find({
      where: {
        userId,
        status: In(ACTIVE_STATUSES),
        ...(excludeRequestId ? { id: Not(excludeRequestId) } : {}),
      },
      select: { id: true, startDate: true, endDate: true },
    });

    // Two ranges overlap when each starts before the other ends.
    const overlap = clashes.find(
      (existing) => existing.startDate <= endDate && startDate <= existing.endDate,
    );

    if (overlap) {
      throw new ConflictException({
        code: 'LEAVE_DATES_OVERLAP',
        message: `You already have leave covering ${overlap.startDate} to ${overlap.endDate}.`,
      });
    }
  }

  /**
   * Announces what happened, once the transaction has committed.
   *
   * Emitted here rather than inside the transaction on purpose: a rolled-back request
   * that had already told HR it existed would be worse than one nobody heard about.
   */
  private emitRequested(request: LeaveRequestResponse): void {
    this.events.emit(NotificationEvent.LEAVE_REQUESTED, {
      requestId: request.id,
      userId: request.employee.id,
      employeeName: request.employee.fullName,
      leaveTypeName: request.leaveTypeName,
      startDate: request.startDate,
      endDate: request.endDate,
      requestedDays: request.requestedDays,
    });
  }

  private emitDecided(
    request: LeaveRequestResponse,
    reviewerId: string,
    approved: boolean,
    comment?: string,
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
    });
  }

  private async writeLedger(
    manager: EntityManager,
    request: LeaveRequestEntity,
    transactionType: LeaveTransactionType,
    amount: number,
  ): Promise<void> {
    const ledger = manager.getRepository(LeaveBalanceTransactionEntity);
    await ledger.save(
      ledger.create({
        userId: request.userId,
        leaveTypeId: request.leaveTypeId,
        leaveYear: request.leaveYear,
        leaveRequestId: request.id,
        transactionType,
        amount: amount.toFixed(2),
      }),
    );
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
 * The handover question, or null when there is nothing to ask.
 *
 * Null for a type that needs none -- sick leave -- and for leave nobody has approved, where
 * there is no absence yet to cover. Anything else carries the manager's current answer, which
 * starts as "not confirmed" rather than as an absence of one: the score reads a `false` the
 * same way whether a manager said no or has not yet said anything, and that is deliberate,
 * because both mean nobody has confirmed the work was covered.
 */
function toHandover(request: LeaveRequestEntity): LeaveRequestResponse['handover'] {
  if (!request.leaveType.requiresHandover || request.status !== LeaveRequestStatus.APPROVED) {
    return null;
  }

  // Nobody to hand work over to, so no question and no deduction: somebody with no manager
  // named, or somebody who is their own. HR is not a stand-in for either. Nor is the question
  // asked of leave filed before the policy existed.
  if (!hasDistinctManager(request) || request.policyExempt) {
    return null;
  }

  return {
    done: request.handoverDone,
    markedBy: request.handoverMarkedBy ? toPersonSummary(request.handoverMarkedBy) : null,
    markedAt: request.handoverMarkedAt?.toISOString() ?? null,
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

function toLeaveRequestResponse(request: LeaveRequestEntity): LeaveRequestResponse {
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
    handover: toHandover(request),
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
