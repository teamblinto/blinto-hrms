import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  above,
  type Actor,
  balance,
  canAskReview,
  canDecideLeave,
  canExcuseLeave,
  canKeepOrReopen,
  canManage,
  canReadFile,
  canSeeExceptionNote,
  canWithdrawLeave,
  checks,
  finalBy,
  isPendingStatus,
  leaveDays,
  type LeaveReq,
  notCounted,
  openChecks,
  overlaps,
  policyBreaks,
  splitText,
  statusChipKind,
  statusText,
  teamAvailability,
  typeName,
  yearOf,
} from '@repo/domain';
import type {
  ApprovalStep,
  LeaveRequestDetail,
  LeaveRequestItem,
  PolicyCall,
  PolicyCell,
} from '@repo/types';
import { In, Repository } from 'typeorm';

import { businessDate } from '../../common/time/business-date';
import { FileEntity, type LeaveRequestEntity, type UserEntity } from '../../database/entities';
import { AttendanceQueryService } from '../attendance/attendance-query.service';
import { fullNameOf, personRef, subjectOf } from '../core/directory.service';
import { toFileRef } from '../files/files.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import type { World } from './world.service';

/** The department a user leads (a lead is a member of the department they lead). */
export const leadsDepartmentOf = (u: UserEntity): string | null =>
  u.department?.isActive && u.department.leadUserId === u.id ? u.departmentId : null;

export const actorOfUser = (u: UserEntity): Actor => ({
  id: u.id,
  role: u.role,
  departmentId: u.departmentId,
  leadsDepartmentId: leadsDepartmentOf(u),
});

/** The active lead of a user's department (may be the user). */
export function leadOf(world: World, u: UserEntity): UserEntity | null {
  const id = u.department?.isActive ? u.department.leadUserId : null;
  const lead = id ? world.users.get(id) : undefined;

  return lead?.status === 'ACTIVE' ? lead : null;
}

export function reqOf(world: World, e: LeaveRequestEntity): LeaveReq {
  const r = world.requests.find((x) => x.id === e.id);
  if (!r) throw new Error(`Request ${e.id} is not in the world`);
  return r;
}

/** Builds the wire items and details from a loaded world (SPEC §4.6, §7.11-7.12). */
@Injectable()
export class ViewsService {
  constructor(
    @InjectRepository(FileEntity) private readonly files: Repository<FileEntity>,
    private readonly attendance: AttendanceQueryService,
    private readonly settings: OrganizationSettingsService,
  ) {}

  async items(world: World, actor: Actor, list: LeaveRequestEntity[]): Promise<LeaveRequestItem[]> {
    const evidence = await this.filesById(list.map((e) => e.excusedEvidenceFileId));

    return list.map((e) => this.item(world, actor, e, evidence));
  }

  async item1(world: World, actor: Actor, e: LeaveRequestEntity): Promise<LeaveRequestItem> {
    return (await this.items(world, actor, [e]))[0]!;
  }

  private item(
    world: World,
    actor: Actor,
    e: LeaveRequestEntity,
    evidence: Map<string, FileEntity>,
  ): LeaveRequestItem {
    const user = world.users.get(e.userId)!;
    const subject = subjectOf(user);
    const r = reqOf(world, e);
    const pending = isPendingStatus(e.status);
    const canDecide = canDecideLeave(actor, e, subject);

    return {
      id: e.id,
      person: personRef(user),
      type: e.leaveType,
      typeName: typeName(world, e.leaveType),
      from: e.startDate,
      to: e.endDate,
      half: e.half,
      days: leaveDays(world, r),
      splitText: splitText(world, r),
      urgency: e.urgency,
      status: e.status,
      statusText: statusText(e.status, user),
      appliedOn: e.appliedOn,
      reason: e.reason,
      reviewState: e.reviewState,
      autoApproved: e.autoApproved,
      finalNote: e.finalNote,
      managerNote: e.managerNote,
      openChecksCount: pending ? openChecks(world, r).length : 0,
      policy: this.policyCell(world, actor, e, r, evidence),
      canDecide,
      canWithdraw: canWithdrawLeave(actor, r, world.today),
      canAskReview: canAskReview(actor, e),
      canKeepOrReopen: canKeepOrReopen(actor, e, subject),
      rank: canDecide
        ? 0
        : pending
          ? 1
          : above(actor, subject) && e.reviewState === 'REQUESTED'
            ? 0.5
            : 2,
    };
  }

  /** policyCell (leave.js:64-70). */
  private policyCell(
    world: World,
    actor: Actor,
    e: LeaveRequestEntity,
    r: LeaveReq,
    evidence: Map<string, FileEntity>,
  ): PolicyCell {
    const none: PolicyCell = {
      state: 'NONE',
      breaks: [],
      exceptionNote: null,
      exceptionEvidence: null,
      canExcuse: false,
    };
    if (e.status === 'WITHDRAWN') return none;
    const breaks = policyBreaks(world, r);
    if (!breaks.length) return { ...none, state: 'FOLLOWED' };
    const subject = subjectOf(world.users.get(e.userId)!);

    if (e.excusedAt) {
      const visible = canSeeExceptionNote(actor, subject);
      const by = e.excusedById ? world.users.get(e.excusedById) : undefined;
      const file = e.excusedEvidenceFileId ? evidence.get(e.excusedEvidenceFileId) : undefined;
      return {
        ...none,
        state: 'EXCEPTION',
        breaks,
        exceptionNote: visible
          ? `Allowed by ${by ? fullNameOf(by) : 'HR'}${file ? ` (${file.originalName})` : ''}: ${e.excusedReason ?? ''}`
          : 'Allowed by HR.',
        exceptionEvidence: visible && file ? toFileRef(file) : null,
      };
    }

    return {
      ...none,
      state: 'BROKE',
      breaks,
      canExcuse: canExcuseLeave(actor, { excusedAt: null }, subject, breaks.length),
    };
  }

  async detail(world: World, actor: Actor, e: LeaveRequestEntity): Promise<LeaveRequestDetail> {
    const item = await this.item1(world, actor, e);
    const user = world.users.get(e.userId)!;
    const subject = subjectOf(user);
    const r = reqOf(world, e);
    const fin = finalBy(user);
    const lead = leadOf(world, user);
    const open = isPendingStatus(e.status);
    const byMgr = e.status === 'REJECTED' && e.managerDecision === 'REJECTED';
    const managerUser = e.managerId ? world.users.get(e.managerId) : lead;
    const decider = !byMgr && e.finalById ? world.users.get(e.finalById) : undefined;
    const c = checks(world, r);
    const reasons = c.filter((x) => x.kind !== 'info').length;
    const files = await this.filesById([e.attachmentFileId, e.certificateFileId]);
    const certificate = e.certificateFileId ? files.get(e.certificateFileId) : undefined;
    const availability = teamAvailability(world, r);
    const summary = balance(world, e.userId, yearOf(world.today));
    const showManager = e.managerDecision !== null || e.status === 'PENDING_MANAGER';
    const step = (
      who: UserEntity | null | undefined,
      role: ApprovalStep['role'],
      chip: string,
      chipKind: ApprovalStep['chipKind'],
    ): ApprovalStep => ({
      person: who ? personRef(who) : null,
      placeholder: who ? null : fin === 'HR' ? fin : (fin[0] ?? null),
      role,
      chip,
      chipKind,
    });

    return {
      ...item,
      handover: e.handover,
      handoverCheck: await this.handoverCheck(world, e, lead, item.canDecide),
      attachment: e.attachmentFileId ? this.ref(files.get(e.attachmentFileId)) : null,
      certificate:
        certificate &&
        canReadFile(
          actor,
          { purpose: 'MEDICAL_CERTIFICATE', subject, uploadedById: certificate.uploadedById },
          {},
        )
          ? toFileRef(certificate)
          : null,
      notCounted: notCounted(world, r),
      checks: c,
      availability: {
        title: availability.title,
        summary: availability.summary,
        rows: availability.rows.map((row) => ({
          person: personRef(world.users.get(row.personId)!),
          state: row.state,
          detail: row.detail,
        })),
        short:
          canManage(actor) && e.status !== 'PENDING_MANAGER' && lead?.id !== e.userId && !byMgr,
      },
      approvals: {
        auto: e.autoApproved,
        autoText: e.autoApproved
          ? e.leaveType === 'SICK'
            ? 'No approval needed for this sick leave.'
            : 'No approval needed for this time off for sickness.'
          : null,
        manager: showManager
          ? step(
              managerUser,
              'Line manager',
              byMgr
                ? 'Rejected'
                : e.status === 'PENDING_MANAGER'
                  ? 'Waiting for approval'
                  : 'Approved',
              byMgr ? 'bad' : e.status === 'PENDING_MANAGER' ? 'warn' : 'ok',
            )
          : null,
        final: step(
          decider,
          'Final decision',
          byMgr
            ? 'Not needed'
            : e.status === 'PENDING_MANAGER'
              ? 'After line manager'
              : open
                ? 'Waiting for approval'
                : item.statusText,
          byMgr || e.status === 'PENDING_MANAGER' ? 'neutral' : statusChipKind(e.status),
        ),
        managerNoteLine:
          e.managerDecision === 'APPROVED' && e.managerNote && managerUser
            ? `${fullNameOf(managerUser)}: ${e.managerNote}`
            : null,
        byManager: byMgr,
      },
      decisionInfo:
        open && !item.canDecide
          ? e.userId === actor.id
            ? 'You cannot decide your own request. Another approver will review it.'
            : e.status === 'PENDING_MANAGER'
              ? `Waiting for ${lead ? fullNameOf(lead) : 'the line manager'}, the line manager. ${fin} decides after that.`
              : `${fin} makes the final decision.`
          : null,
      finalByLabel: fin,
      isManagerStep: e.status === 'PENDING_MANAGER',
      clashNames: overlaps(world, r, 'APPROVED').map((q) => world.people.get(q.userId)?.name ?? ''),
      approveNeedsReason: reasons > 0,
      approveReasonHelp: reasons
        ? `${String(reasons)} policy ${reasons === 1 ? 'check needs' : 'checks need'} a recorded reason.`
        : null,
      balances: summary.rows,
      balanceKind: summary.kind,
      personToday: await this.attendance.todayFor(e.userId),
    };
  }

  /** `handSection`/`handNote` (leave.js): only requests with a line manager step. */
  private async handoverCheck(
    world: World,
    e: LeaveRequestEntity,
    lead: UserEntity | null,
    canDecide: boolean,
  ): Promise<LeaveRequestDetail['handoverCheck']> {
    const by = e.handoverConfirmedById ? world.users.get(e.handoverConfirmedById) : undefined;
    const show = !!by || (!!lead && lead.id !== e.userId && lead.role !== 'OWNER');
    const note: PolicyCall | null =
      by || !show
        ? null
        : e.status === 'PENDING_FINAL'
          ? { kind: 'warn', text: 'The line manager has not confirmed the handover.' }
          : e.status === 'PENDING_MANAGER' && !canDecide
            ? { kind: 'info', text: 'The line manager confirms the handover before approving.' }
            : null;

    return {
      show,
      confirmedByName: by ? fullNameOf(by) : null,
      confirmedOn: e.handoverConfirmedAt
        ? businessDate(await this.settings.timezone(), e.handoverConfirmedAt)
        : null,
      note,
    };
  }

  private ref(file: FileEntity | undefined): ReturnType<typeof toFileRef> | null {
    return file ? toFileRef(file) : null;
  }

  private async filesById(ids: (string | null)[]): Promise<Map<string, FileEntity>> {
    const wanted = ids.filter((x): x is string => !!x);
    if (!wanted.length) return new Map();
    const rows = await this.files.find({ where: { id: In(wanted) } });
    return new Map(rows.filter((f) => !f.deletedAt).map((f) => [f.id, f]));
  }
}
