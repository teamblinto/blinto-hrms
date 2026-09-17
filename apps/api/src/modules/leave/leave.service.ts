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
  LeaveType,
  LeaveEntitlementBreakdown,
  LeaveRequest as LeaveRequestResponse,
  Permission,
} from '@repo/types';
import { leaveApprovalScope } from '@repo/types';
import {
  DataSource,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  Repository,
  type EntityManager,
  type FindOptionsWhere,
} from 'typeorm';

import {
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
  LeaveRequestStatus,
  LeaveTransactionType,
  LeaveUrgency,
  NonWorkingReason,
} from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { NotificationEvent } from '../notifications/notification-events';
import { mayDecide, mayDecideOwn } from '../users/leave-approver';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { toLeaveType } from '../configuration/configuration.service';
import { toPersonSummary } from '../users/user.mapper';
import { composeBalance } from './balance-arithmetic';
import {
  cancellationOutcome,
  isCancellationPending,
  publishedLeaveStatus,
} from './cancellation-state';
import { leaveYearStart } from './working-calendar';
import { UsersService } from '../users/users.service';

/** Statuses that hold or consume balance, and so block an overlapping request. */
const ACTIVE_STATUSES = [LeaveRequestStatus.PENDING, LeaveRequestStatus.APPROVED];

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
  status?: LeaveRequestStatus | undefined;
  leaveTypeId?: string | undefined;
  /** Inclusive window, matched by overlap. Either end stands on its own. */
  from?: string | undefined;
  to?: string | undefined;
  page: number;
  pageSize: number;
}

const REQUEST_RELATIONS = {
  user: { department: true, designation: true },
  leaveType: true,
  reviewedBy: { department: true, designation: true },
  cancellationReviewedBy: { department: true, designation: true },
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
    const where: FindOptionsWhere<LeaveRequestEntity> = {
      ...(options.userId ? { userId: options.userId } : {}),
      ...(options.status ? { status: options.status } : {}),
      ...(options.leaveTypeId ? { leaveTypeId: options.leaveTypeId } : {}),
      ...(options.to ? { startDate: LessThanOrEqual(options.to) } : {}),
      ...(options.from ? { endDate: MoreThanOrEqual(options.from) } : {}),
    };

    const [items, total] = await this.requests.findAndCount({
      where,
      relations: REQUEST_RELATIONS,
      /*
       * Chronological, most recent leave first.
       *
       * Not the queue's order, which puts emergencies at the top: that belongs to `pending`,
       * where the list is work waiting to be done and urgency decides what to look at first.
       * This one is history, read the way a record is read -- and pinning every emergency
       * above every ordinary request made a filtered history impossible to scan, because the
       * dates jumped back and forth twice down the page.
       */
      order: { startDate: 'DESC', createdAt: 'DESC' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
    });

    return { items: items.map(toLeaveRequestResponse), total };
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

    const id = await this.dataSource.transaction(async (manager) => {
      const requests = manager.getRepository(LeaveRequestEntity);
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
          status: input.submit ? LeaveRequestStatus.PENDING : LeaveRequestStatus.DRAFT,
          appliedAt: input.submit ? new Date() : null,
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
        await this.writeLedger(manager, request, LeaveTransactionType.RESERVED, -requestedDays);
        await this.audit.record(
          {
            actorUserId: input.userId,
            action: AuditAction.LEAVE_SUBMITTED,
            entityType: 'leave_request',
            entityId: request.id,
            newValues: { requestedDays, startDate: input.startDate, endDate: input.endDate },
          },
          manager,
        );
      }

      return request.id;
    });

    const response = await this.findOne(id);

    if (input.submit) {
      // A draft holds nothing and has been shown to nobody, so there is nothing to announce.
      this.emitRequested(response);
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

      await manager.getRepository(LeaveRequestEntity).update(
        { id },
        {
          leaveTypeId,
          leaveYear,
          startDate,
          endDate,
          requestedDays: requestedDays.toFixed(2),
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

  /** Moves a draft to pending and reserves its days. */
  async submit(id: string, actorUserId: string): Promise<LeaveRequestResponse> {
    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [LeaveRequestStatus.DRAFT]);

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('You may only submit your own request.');
      }

      // A draft can sit unsent until its start date has passed, so the same rule that
      // blocks filing backdated leave has to be re-checked at the moment it is submitted.
      if (request.startDate < businessDate(await this.settings.timezone())) {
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

      await manager
        .getRepository(LeaveRequestEntity)
        .update({ id }, { status: LeaveRequestStatus.PENDING, appliedAt: new Date() });

      await this.writeLedger(
        manager,
        request,
        LeaveTransactionType.RESERVED,
        -Number(request.requestedDays),
      );
      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.LEAVE_SUBMITTED,
          entityType: 'leave_request',
          entityId: id,
        },
        manager,
      );
    });

    const response = await this.findOne(id);
    this.emitRequested(response);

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
  async approve(id: string, actor: LeaveApprover, comment?: string): Promise<LeaveRequestResponse> {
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
          reviewComment: comment ?? null,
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
          newValues: { days, comment: comment ?? null },
        },
        manager,
      );
    });

    const response = await this.findOne(id);
    this.emitDecided(response, actorUserId, true, comment);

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
   * Withdraws a request nobody has decided yet, and returns whatever it was holding.
   *
   * Deliberately no longer covers approved leave. An employee could withdraw leave HR had
   * already granted -- on their own, at any point, including a day they had already taken --
   * and the days went straight back onto the balance with nobody asked. Approved leave goes
   * through {@link requestCancellation} instead.
   *
   * A draft or a pending request is different in kind: nobody has agreed to anything, so
   * taking it back needs no permission. That is a withdrawal, and it stays immediate.
   */
  async cancel(id: string, actorUserId: string): Promise<LeaveRequestResponse> {
    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockForTransition(manager, id, [
        LeaveRequestStatus.DRAFT,
        LeaveRequestStatus.PENDING,
      ]);

      if (request.userId !== actorUserId) {
        throw new ForbiddenException('You may only cancel your own request.');
      }

      await manager
        .getRepository(LeaveRequestEntity)
        .update({ id }, { status: LeaveRequestStatus.CANCELLED, cancelledAt: new Date() });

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
      });
    }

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
      /*
       * Approved leave gets its own answer, because "already processed" would be misleading:
       * there *is* something the employee can do, it just needs a decision. A client that
       * still calls the old withdraw path is told where to go.
       */
      if (
        request.status === LeaveRequestStatus.APPROVED &&
        !allowed.includes(LeaveRequestStatus.APPROVED)
      ) {
        throw new ConflictException({
          code: 'LEAVE_CANCELLATION_NEEDS_APPROVAL',
          message:
            'This leave has been approved, so it cannot be withdrawn directly. Ask to cancel it and HR will decide.',
        });
      }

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
   * Null rather than an empty filter, and the difference matters: `In([])` is a filter that
   * some drivers read as "no constraint" rather than "nothing matches", which would turn a
   * lead of an empty team into somebody seeing the whole organisation. The callers return an
   * empty page instead of asking the question.
   */
  private async queueScope(
    actor: LeaveApprover,
  ): Promise<FindOptionsWhere<LeaveRequestEntity> | null> {
    const scope = leaveApprovalScope(actor.permissions);

    if (scope === 'NONE') {
      return null;
    }

    if (scope === 'ALL') {
      /*
       * Everybody's, except their own -- which the decision path refuses anyway, so offering
       * it would be a row whose buttons cannot be pressed.
       *
       * Unless they are their own manager, in which case their request *is* theirs to decide
       * and belongs in the one queue that will ever hold it.
       */
      const own = await this.users.routeLeaveFor(actor.id);

      return mayDecideOwn(own, actor.id) ? {} : { userId: Not(actor.id) };
    }

    // Their reports, which includes themselves when they are their own manager: the query
    // asks who reports to them, and a self-appointment is an answer to that.
    const reports = await this.users.reportIdsOf(actor.id);

    return reports.length > 0 ? { userId: In(reports) } : null;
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

    if (request.userId === actor.id && !mayDecideOwn(route, actor.id)) {
      throw new ForbiddenException('You cannot decide your own leave request.');
    }

    if (!mayDecide(leaveApprovalScope(actor.permissions), actor.id, route)) {
      throw new ForbiddenException('That request is decided by somebody else.');
    }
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
    days: [...(request.days ?? [])]
      .sort((a, b) => a.leaveDate.localeCompare(b.leaveDate))
      .map((day) => ({
        leaveDate: day.leaveDate,
        dayFraction: Number(day.dayFraction),
        nonWorkingReason: day.nonWorkingReason,
      })),
  };
}
