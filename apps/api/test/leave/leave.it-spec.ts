import type { LeaveRequestItem, LeaveScore } from '@repo/types';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';

import {
  ApiKeyEntity,
  AuditLogEntity,
  type DepartmentEntity,
  LeaveRequestEntity,
  LeaveYearBalanceEntity,
  UserEntity,
} from '../../src/database/entities';
import { mintApiKey } from '../../src/modules/api-keys/api-key-format';
import { LeaveQueryService } from '../../src/modules/leave/leave-query.service';
import { RolloverService } from '../../src/modules/leave/rollover.service';
import { ScheduledChangesService } from '../../src/modules/leave/scheduled-changes.service';
import {
  createTestApp,
  freezeToday,
  login,
  makeDepartment,
  makeLeaveRequest,
  makeUser,
  setLead,
  type TestApp,
} from '../support';

const TODAY = '2026-11-02'; // a Monday
const pdf = Buffer.from('%PDF-1.7\n%fictional test document\n');

const form = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'ANNUAL',
  half: null,
  from: '2026-12-07',
  to: '2026-12-08',
  urgency: 'REGULAR',
  reason: 'Family trip.',
  handover: 'Other Example covers for me.',
  attachmentFileId: null,
  ...over,
});

describe('leave (integration)', () => {
  let t: TestApp;
  let http: Parameters<typeof request>[0];
  let design: DepartmentEntity;
  let users: Record<
    'owner' | 'admin' | 'hr' | 'lead' | 'emp' | 'emp2' | 'trial' | 'solo',
    UserEntity
  >;
  let as: Record<keyof typeof users, TestAgent>;

  beforeAll(async () => {
    t = await createTestApp();
    http = t.app.getHttpServer() as Parameters<typeof request>[0];
    design = await makeDepartment(t.dataSource, { name: 'Design' });
    const people = await makeDepartment(t.dataSource, { name: 'People' });
    const solo = await makeDepartment(t.dataSource, { name: 'Research' });
    const mk = (role: UserEntity['role'], departmentId: string, firstName: string, extra = {}) =>
      makeUser(t.dataSource, { role, departmentId, firstName, lastName: 'Example', ...extra });
    users = {
      owner: await mk('OWNER', people.id, 'Owner'),
      admin: await mk('ADMIN', people.id, 'Admin'),
      hr: await mk('HR', people.id, 'Hr'),
      lead: await mk('EMPLOYEE', design.id, 'Lead'),
      emp: await mk('EMPLOYEE', design.id, 'Emp'),
      emp2: await mk('EMPLOYEE', design.id, 'Other'),
      trial: await mk('EMPLOYEE', design.id, 'Trial', {
        employmentType: 'PROBATION',
        joinedOn: '2026-10-01',
        trialEndsOn: '2026-12-31',
      }),
      solo: await mk('EMPLOYEE', solo.id, 'Solo'),
    };
    await setLead(t.dataSource, design.id, users.lead.id);
    as = {} as typeof as;
    for (const [k, u] of Object.entries(users)) as[k as keyof typeof users] = await login(t.app, u);
  });

  beforeEach(() => freezeToday(t.app, TODAY));

  afterAll(async () => {
    await t.close();
  });

  const submit = async (who: keyof typeof users, over: Record<string, unknown> = {}) =>
    (await as[who].post('/api/v1/leave/requests').send(form(over)).expect(201)).body as {
      request: LeaveRequestItem;
      sentTo: string;
    };
  const audits = (id: string) =>
    t.dataSource
      .getRepository(AuditLogEntity)
      .find({ where: { entityId: id }, order: { createdAt: 'ASC' } });

  it('employee → line manager → HR, with audit and the rules snapshot', async () => {
    const sent = await submit('emp');
    expect(sent.sentTo).toBe('Lead Example');
    expect(sent.request).toMatchObject({
      status: 'PENDING_MANAGER',
      statusText: 'Pending manager',
      days: 2,
    });

    await as.hr
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: null })
      .expect(403);
    await as.emp
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: null })
      .expect(403);
    const unconfirmed = await as.lead
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: null })
      .expect(400);
    expect(unconfirmed.body.details).toEqual({
      handoverConfirmed: ['Confirm the handover before you approve.'],
    });
    const waiting = await as.hr.get(`/api/v1/leave/requests/${sent.request.id}`).expect(200);
    expect(waiting.body.handoverCheck).toEqual({
      show: true,
      confirmedByName: null,
      confirmedOn: null,
      note: { kind: 'info', text: 'The line manager confirms the handover before approving.' },
    });
    const byLead = await as.lead
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: null, handoverConfirmed: true })
      .expect(200);
    expect(byLead.body).toMatchObject({
      status: 'PENDING_FINAL',
      statusText: 'Pending HR approval',
      managerNote: 'Approved by the line manager.',
    });
    await as.lead
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: null, handoverConfirmed: true })
      .expect(403);

    const final = await as.hr
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: 'Enjoy.' })
      .expect(200);
    expect(final.body).toMatchObject({ status: 'APPROVED', finalNote: 'Enjoy.', canDecide: false });

    const row = await t.dataSource
      .getRepository(LeaveRequestEntity)
      .findOneByOrFail({ id: sent.request.id });
    expect(row).toMatchObject({
      managerId: users.lead.id,
      managerDecision: 'APPROVED',
      finalById: users.hr.id,
      appliedOn: TODAY,
    });
    expect(row.rulesVersionId).not.toBeNull();
    expect((await audits(row.id)).map((a) => a.action)).toEqual([
      'LEAVE_SUBMITTED',
      'LEAVE_MANAGER_APPROVED',
      'LEAVE_APPROVED',
    ]);

    // C1: the requester has no details page; it shows colleagues' leave (app.js:26-27).
    await as.emp.get(`/api/v1/leave/requests/${row.id}`).expect(404);
    const detail = await as.lead.get(`/api/v1/leave/requests/${row.id}`).expect(200);
    expect(detail.body.approvals).toMatchObject({
      auto: false,
      manager: {
        role: 'Line manager',
        chip: 'Approved',
        chipKind: 'ok',
        person: { id: users.lead.id },
      },
      final: { role: 'Final decision', chip: 'Approved', person: { id: users.hr.id } },
      managerNoteLine: 'Lead Example: Approved by the line manager.',
    });
    expect(detail.body.policy.state).toBe('FOLLOWED');
    expect(detail.body.handoverCheck).toMatchObject({
      show: true,
      confirmedByName: 'Lead Example',
      note: null,
    });
    await as.solo.get(`/api/v1/leave/requests/${row.id}`).expect(404);
  });

  it("a lead's own request skips the manager step and nobody decides their own", async () => {
    const sent = await submit('lead', { from: '2026-12-14', to: '2026-12-14' });
    expect(sent.sentTo).toBe('HR');
    expect(sent.request.status).toBe('PENDING_FINAL');
    await as.lead
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: null })
      .expect(403);
    const detail = await as.lead.get(`/api/v1/leave/requests/${sent.request.id}`).expect(200);
    expect(detail.body.decisionInfo).toBe(
      'You cannot decide your own request. Another approver will review it.',
    );
    expect(detail.body.approvals.manager).toBeNull();
  });

  it('HR → Admin and Admin → Owner; the Owner cannot apply', async () => {
    const hrReq = await submit('hr', { from: '2026-12-15', to: '2026-12-15' });
    expect(hrReq.request.statusText).toBe('Pending Admin approval');
    await as.hr
      .post(`/api/v1/leave/requests/${hrReq.request.id}/approve`)
      .send({ note: null })
      .expect(403);
    await as.admin
      .post(`/api/v1/leave/requests/${hrReq.request.id}/approve`)
      .send({ note: null })
      .expect(200);

    const adminReq = await submit('admin', { from: '2026-12-16', to: '2026-12-16' });
    expect(adminReq.sentTo).toBe('Owner');
    await as.hr
      .post(`/api/v1/leave/requests/${adminReq.request.id}/approve`)
      .send({ note: null })
      .expect(403);
    await as.owner
      .post(`/api/v1/leave/requests/${adminReq.request.id}/approve`)
      .send({ note: null })
      .expect(200);

    await as.owner.post('/api/v1/leave/requests').send(form()).expect(403);
    await as.owner.put('/api/v1/leave/draft').send(form()).expect(403);
  });

  it('needs an exception reason when policy checks are open; reject needs a reason', async () => {
    const short = await submit('solo', { from: '2026-11-04', to: '2026-11-04' }); // 2 days' notice
    expect(short.request.openChecksCount).toBe(1);
    const detail = await as.hr.get(`/api/v1/leave/requests/${short.request.id}`).expect(200);
    expect(detail.body).toMatchObject({
      approveNeedsReason: true,
      approveReasonHelp: '1 policy check needs a recorded reason.',
    });
    expect(detail.body.checks[0].text).toBe(
      "Annual leave normally needs 21 calendar days' notice. This gives 2. HR will review it as an exception.",
    );
    const missing = await as.hr
      .post(`/api/v1/leave/requests/${short.request.id}/approve`)
      .send({ note: '  ' })
      .expect(400);
    expect(missing.body.details).toEqual({ note: ['This field is required.'] });

    const other = await submit('solo', { from: '2026-12-21', to: '2026-12-21' });
    const noReason = await as.hr
      .post(`/api/v1/leave/requests/${other.request.id}/reject`)
      .send({ reason: '' })
      .expect(400);
    expect(noReason.body.details.reason).toEqual(['This field is required.']);

    await as.hr
      .post(`/api/v1/leave/requests/${short.request.id}/approve`)
      .send({ note: 'Client deadline moved.' })
      .expect(200);
    // The approved request broke the notice rule: it shows in the policy cell and can be excused.
    const history = await as.hr.get(`/api/v1/leave/requests?userId=${users.solo.id}`).expect(200);
    const item = (history.body as LeaveRequestItem[]).find((x) => x.id === short.request.id);
    expect(item?.policy).toMatchObject({
      state: 'BROKE',
      breaks: ['Applied 2 days before. Policy asks for 21 days.'],
      canExcuse: true,
    });

    await as.solo
      .post(`/api/v1/leave/requests/${short.request.id}/excuse`)
      .send({ reason: 'Mine.' })
      .expect(403);
    const evidence = await as.hr
      .post('/api/v1/files')
      .field('purpose', 'LEAVE_EXCEPTION_EVIDENCE')
      .field('subjectUserId', users.solo.id)
      .attach('file', pdf, 'email.pdf')
      .expect(201);
    const excused = await as.hr
      .post(`/api/v1/leave/requests/${short.request.id}/excuse`)
      .send({ reason: 'Approved in advance by email.', evidenceFileId: evidence.body.id })
      .expect(200);
    expect(excused.body.policy).toMatchObject({
      state: 'EXCEPTION',
      exceptionNote: 'Allowed by Hr Example (email.pdf): Approved in advance by email.',
      canExcuse: false,
    });
    await as.hr
      .post(`/api/v1/leave/requests/${short.request.id}/excuse`)
      .send({ reason: 'Again.' })
      .expect(409);
    const own = (
      (await as.solo.get('/api/v1/leave/requests').expect(200)).body as LeaveRequestItem[]
    ).find((i) => i.id === short.request.id);
    expect(own?.policy).toMatchObject({
      state: 'EXCEPTION',
      exceptionNote: 'Allowed by HR.',
      exceptionEvidence: null,
    });
    expect((await as.solo.get('/api/v1/leave/overview/me').expect(200)).body.score).toEqual({
      score: 100,
      good: 2,
      broke: 0,
      total: 2,
    });
  });

  it('reject → ask for review → keep / reopen → approve', async () => {
    const a = await submit('solo', { from: '2026-12-22', to: '2026-12-22' });
    await as.hr
      .post(`/api/v1/leave/requests/${a.request.id}/reject`)
      .send({ reason: 'Year-end freeze.' })
      .expect(200);
    await as.hr.post(`/api/v1/leave/requests/${a.request.id}/review`).expect(403);
    const asked = await as.solo.post(`/api/v1/leave/requests/${a.request.id}/review`).expect(200);
    expect(asked.body).toMatchObject({ reviewState: 'REQUESTED', canAskReview: false });
    await as.solo.post(`/api/v1/leave/requests/${a.request.id}/review`).expect(409);
    await as.solo.post(`/api/v1/leave/requests/${a.request.id}/keep`).expect(403);
    await as.hr.post(`/api/v1/leave/requests/${a.request.id}/keep`).expect(200);
    await as.hr.post(`/api/v1/leave/requests/${a.request.id}/reopen`).expect(409);

    const b = await submit('solo', { from: '2026-12-23', to: '2026-12-23' });
    await as.hr
      .post(`/api/v1/leave/requests/${b.request.id}/reject`)
      .send({ reason: 'Year-end freeze.' })
      .expect(200);
    await as.solo.post(`/api/v1/leave/requests/${b.request.id}/review`).expect(200);
    const reopened = await as.hr.post(`/api/v1/leave/requests/${b.request.id}/reopen`).expect(200);
    // The earlier decision and note stay visible after a reopen (app.js:95).
    expect(reopened.body).toMatchObject({
      status: 'PENDING_FINAL',
      reviewState: 'REOPENED',
      finalNote: 'Year-end freeze.',
      canDecide: true,
    });
    // H1: rejected again, the employee can ask for a review a second time (leave.js:76).
    await as.hr
      .post(`/api/v1/leave/requests/${b.request.id}/reject`)
      .send({ reason: 'Still frozen.' })
      .expect(200);
    const second = await as.solo.post(`/api/v1/leave/requests/${b.request.id}/review`).expect(200);
    expect(second.body).toMatchObject({ reviewState: 'REQUESTED', canAskReview: false });
    await as.hr.post(`/api/v1/leave/requests/${b.request.id}/reopen`).expect(200);
    await as.hr
      .post(`/api/v1/leave/requests/${b.request.id}/approve`)
      .send({ note: null })
      .expect(200);
    expect((await audits(b.request.id)).map((x) => x.action)).toEqual([
      'LEAVE_SUBMITTED',
      'LEAVE_REJECTED',
      'LEAVE_REVIEW_REQUESTED',
      'LEAVE_REOPENED',
      'LEAVE_REJECTED',
      'LEAVE_REVIEW_REQUESTED',
      'LEAVE_REOPENED',
      'LEAVE_APPROVED',
    ]);
  });

  it('a lead rejecting stops the request; withdraw is own and once', async () => {
    const r = await submit('emp2', { from: '2026-12-28', to: '2026-12-28' });
    const rejected = await as.lead
      .post(`/api/v1/leave/requests/${r.request.id}/reject`)
      .send({ reason: 'Launch week.' })
      .expect(200);
    expect(rejected.body).toMatchObject({ status: 'REJECTED', managerNote: 'Launch week.' });
    const detail = await as.hr.get(`/api/v1/leave/requests/${r.request.id}`).expect(200);
    expect(detail.body.approvals).toMatchObject({
      byManager: true,
      manager: { chip: 'Rejected' },
      final: { chip: 'Not needed', placeholder: 'HR' },
    });

    const w = await submit('emp2', { from: '2026-12-29', to: '2026-12-29' });
    await as.emp.post(`/api/v1/leave/requests/${w.request.id}/withdraw`).expect(404);
    await as.hr.post(`/api/v1/leave/requests/${w.request.id}/withdraw`).expect(403);
    const withdrawn = await as.emp2
      .post(`/api/v1/leave/requests/${w.request.id}/withdraw`)
      .expect(200);
    expect(withdrawn.body).toMatchObject({ status: 'WITHDRAWN', policy: { state: 'NONE' } });
    const again = await as.emp2.post(`/api/v1/leave/requests/${w.request.id}/withdraw`).expect(409);
    expect(again.body).toMatchObject({
      code: 'LEAVE_STATE_CHANGED',
      message: 'This request has changed. Refresh and try again.',
    });
    await as.lead
      .post(`/api/v1/leave/requests/${w.request.id}/approve`)
      .send({ note: null })
      .expect(409);
  });

  it('withdraws approved leave until its first day, and HR still sees it', async () => {
    const pat = await makeUser(t.dataSource, { departmentId: design.id, firstName: 'Pat' });
    const asPat = await login(t.app, pat);
    const today = await makeLeaveRequest(t.dataSource, {
      userId: pat.id,
      startDate: TODAY,
      status: 'APPROVED',
    });
    const started = await makeLeaveRequest(t.dataSource, {
      userId: pat.id,
      startDate: '2026-10-30',
      endDate: TODAY,
      status: 'APPROVED',
    });

    const late = await asPat.post(`/api/v1/leave/requests/${started.id}/withdraw`).expect(409);
    expect(late.body).toMatchObject({ code: 'LEAVE_STARTED' });
    await as.hr.post(`/api/v1/leave/requests/${today.id}/withdraw`).expect(403);
    const done = await asPat.post(`/api/v1/leave/requests/${today.id}/withdraw`).expect(200);
    expect(done.body).toMatchObject({ status: 'WITHDRAWN', canWithdraw: false });

    const queue = await as.hr.get('/api/v1/leave/queue').expect(200);
    const body = queue.body as { items: LeaveRequestItem[]; statusOptions: string[] };
    expect(body.items.find((i) => i.id === today.id)).toMatchObject({ statusText: 'Withdrawn' });
    expect(body.statusOptions).toContain('Withdrawn');
  });

  it('one sick day on probation also needs approval', async () => {
    const preview = await as.trial
      .post('/api/v1/leave/preview')
      .send({ type: null, half: null, from: '2026-11-03', to: '2026-11-03', urgency: 'SICKNESS' })
      .expect(200);
    expect(preview.body).toMatchObject({
      strip: { leaveDays: 1, leftAfter: 2, leftAfterLabel: 'Paid left after' },
      calls: [],
    });
    const sent = await submit('trial', {
      type: 'CASUAL',
      from: '2026-11-03',
      to: '2026-11-03',
      urgency: 'SICKNESS',
    });
    expect(sent).toMatchObject({
      sentTo: 'Lead Example',
      request: { status: 'PENDING_MANAGER', autoApproved: false },
    });
    await as.lead
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: null, handoverConfirmed: true })
      .expect(200);
    await as.hr
      .post(`/api/v1/leave/requests/${sent.request.id}/approve`)
      .send({ note: null })
      .expect(200);

    // Over the 3 paid days: a warning, never a block.
    const over = await as.trial
      .post('/api/v1/leave/preview')
      .send({
        type: 'CASUAL',
        half: null,
        from: '2026-11-23',
        to: '2026-11-25',
        urgency: 'EMERGENCY',
      })
      .expect(200);
    expect((over.body.calls as { text: string }[]).map((c: { text: string }) => c.text)).toContain(
      '1 day is over the 3 paid days for the probation period and will normally be leave without pay. HR checks for any other paid leave before deciding.',
    );
    expect(over.body.strip).toMatchObject({ daysWithoutPay: 1, leftAfter: 0 });
  });

  it('longer sick leave needs a certificate, which the line manager and HR can open', async () => {
    const sick = { type: 'SICK', from: '2026-11-04', to: '2026-11-06' };
    const missing = await as.emp.post('/api/v1/leave/requests').send(form(sick)).expect(400);
    expect(missing.body.details).toEqual({ attachment: ['Add your medical certificate.'] });
    const cert = await as.emp
      .post('/api/v1/files')
      .field('purpose', 'LEAVE_ATTACHMENT')
      .attach('file', pdf, 'certificate.pdf')
      .expect(201);
    const sent = await submit('emp', { ...sick, attachmentFileId: cert.body.id });
    expect(sent.request.policy.state).toBe('FOLLOWED');
    for (const who of ['emp', 'lead', 'hr'] as const)
      await as[who].get(`/api/v1/files/${cert.body.id}`).expect(200);
    await as.emp2.get(`/api/v1/files/${cert.body.id}`).expect(404);
    // The same upload cannot be linked twice.
    await as.emp
      .post('/api/v1/leave/requests')
      .send(
        form({
          type: 'SICK',
          from: '2026-11-09',
          to: '2026-11-10',
          attachmentFileId: cert.body.id,
        }),
      )
      .expect(409);
  });

  it('a certificate from before January 2027 still opens only for HR above the employee', async () => {
    const cert = await as.emp
      .post('/api/v1/files')
      .field('purpose', 'MEDICAL_CERTIFICATE')
      .attach('file', pdf, 'old.pdf')
      .expect(201);
    const old = await makeLeaveRequest(t.dataSource, {
      userId: users.emp.id,
      startDate: '2026-10-19',
      leaveType: 'SICK',
      status: 'APPROVED',
      certificateFileId: cert.body.id,
    });
    const byHr = await as.hr.get(`/api/v1/leave/requests/${old.id}`).expect(200);
    expect(byHr.body.certificate).toMatchObject({ name: 'old.pdf' });
    const byLead = await as.lead.get(`/api/v1/leave/requests/${old.id}`).expect(200);
    expect(byLead.body.certificate).toBeNull();
    await as.lead.get(`/api/v1/files/${cert.body.id}`).expect(404);
  });

  it('saves, reloads and discards a draft; submitting uses it up', async () => {
    expect((await as.emp2.get('/api/v1/leave/draft').expect(200)).body).toEqual({});
    const attach = await as.emp2
      .post('/api/v1/files')
      .field('purpose', 'LEAVE_ATTACHMENT')
      .attach('file', pdf, 'plan.pdf')
      .expect(201);
    const saved = await as.emp2
      .put('/api/v1/leave/draft')
      .send(
        form({
          type: 'CASUAL',
          half: 'PM',
          from: '2027-01-11',
          to: '2027-01-12',
          attachmentFileId: attach.body.id,
        }),
      )
      .expect(200);
    expect(saved.body).toMatchObject({
      type: 'CASUAL',
      half: 'PM',
      from: '2027-01-11',
      to: '2027-01-11',
      attachment: { name: 'plan.pdf' },
    });
    await as.emp2
      .put('/api/v1/leave/draft')
      .send(form({ reason: 'Changed.', attachmentFileId: attach.body.id }))
      .expect(200);
    expect((await as.emp2.get('/api/v1/leave/draft').expect(200)).body).toMatchObject({
      id: saved.body.id,
      reason: 'Changed.',
      type: 'ANNUAL',
    });
    await as.emp2.delete('/api/v1/leave/draft').expect(200, { ok: true });
    expect((await as.emp2.get('/api/v1/leave/draft').expect(200)).body).toEqual({});

    // H2: a partly filled form saves as typed (app.js:75) and reloads with the blanks.
    const partial = await as.emp2
      .put('/api/v1/leave/draft')
      .send(form({ type: null, from: null, to: null, reason: 'Only a reason.' }))
      .expect(200);
    expect(partial.body).toMatchObject({ type: null, half: null, from: null, to: null });
    expect((await as.emp2.get('/api/v1/leave/draft').expect(200)).body).toMatchObject({
      type: null,
      from: null,
      to: null,
      reason: 'Only a reason.',
    });
    const onlyStart = await as.emp2
      .put('/api/v1/leave/draft')
      .send(form({ type: null, from: '2027-02-03', to: null, reason: '' }))
      .expect(200);
    expect(onlyStart.body).toMatchObject({ type: null, from: '2027-02-03', to: null, reason: '' });
    await as.emp2.get('/api/v1/leave/queue').expect(403); // drafts never reach anyone's lists

    const plan = await as.emp2
      .post('/api/v1/files')
      .field('purpose', 'LEAVE_ATTACHMENT')
      .attach('file', pdf, 'plan.pdf')
      .expect(201);
    await as.emp2
      .put('/api/v1/leave/draft')
      .send(form({ from: '2027-02-01', to: '2027-02-02', attachmentFileId: plan.body.id }))
      .expect(200);
    const sent = await submit('emp2', {
      from: '2027-02-01',
      to: '2027-02-02',
      attachmentFileId: plan.body.id,
    });
    expect((await as.emp2.get('/api/v1/leave/draft').expect(200)).body).toEqual({});
    const detail = await as.lead.get(`/api/v1/leave/requests/${sent.request.id}`).expect(200);
    expect(detail.body.attachment).toMatchObject({ name: 'plan.pdf' });
    await as.lead.get(`/api/v1/files/${plan.body.id}`).expect(200);
    await as.emp2.get(`/api/v1/files/${attach.body.id}`).expect(404); // discarded with the draft
  });

  it('validates the form the way the prototype does', async () => {
    const weekend = await as.emp
      .post('/api/v1/leave/requests')
      .send(form({ from: '2026-12-05', to: '2026-12-06' }))
      .expect(400);
    expect(weekend.body.details).toEqual({
      from: ['These dates are all weekends or public holidays.'],
    });
    const backwards = await as.emp
      .post('/api/v1/leave/requests')
      .send(form({ from: '2026-12-09', to: '2026-12-08' }))
      .expect(400);
    expect(backwards.body.details).toEqual({
      to: ['End date must be on or after the start date.'],
    });
    const noReason = await as.emp
      .post('/api/v1/leave/requests')
      .send(form({ reason: '' }))
      .expect(400);
    expect(noReason.body.details).toEqual({ reason: ['This field is required.'] });
    const noHandover = await as.emp
      .post('/api/v1/leave/requests')
      .send(form({ handover: '  ' }))
      .expect(400);
    expect(noHandover.body.details).toEqual({ handover: ['This field is required.'] });
    const notMine = await as.emp
      .post('/api/v1/leave/requests')
      .send(form({ type: 'MATERNITY' }))
      .expect(400);
    expect(Object.keys(notMine.body.details)).toEqual(['type']);
    const halfSick = await as.emp
      .post('/api/v1/leave/preview')
      .send({ type: 'SICK', half: 'PM', from: '2026-12-09', to: '2026-12-11', urgency: 'REGULAR' })
      .expect(200);
    expect(halfSick.body.strip).toMatchObject({ daysSelected: 1, leaveDays: 0.5 });
    const long = await as.emp
      .post('/api/v1/leave/requests')
      .send(form({ reason: 'x'.repeat(201) }))
      .expect(400);
    expect(Object.keys(long.body.details)).toEqual(['reason']);
  });

  it('queues: a lead sees the team, HR sees everyone; former members drop out', async () => {
    await as.emp.get('/api/v1/leave/queue').expect(403);
    const pending = await submit('emp', { from: '2027-03-01', to: '2027-03-01' });

    const lead = await as.lead.get('/api/v1/leave/queue').expect(200);
    expect(
      (lead.body.items as LeaveRequestItem[]).every(
        (i: LeaveRequestItem) =>
          i.person.departmentId === design.id && i.person.id !== users.lead.id,
      ),
    ).toBe(true);
    expect(
      (lead.body.items as LeaveRequestItem[]).find(
        (i: LeaveRequestItem) => i.id === pending.request.id,
      ),
    ).toMatchObject({ rank: 0, canDecide: true });
    expect(lead.body.items[0].rank).toBe(0);
    expect((lead.body.pills as { label: string }[]).map((p: { label: string }) => p.label)).toEqual(
      ['Team members', 'On leave today', 'Waiting for you', 'Waiting for HR'],
    );
    expect(lead.body.statusOptions).toEqual([
      'Pending manager',
      'Pending HR approval',
      'Approved',
      'Rejected',
      'Withdrawn',
    ]);

    const hr = await as.hr.get('/api/v1/leave/queue').expect(200);
    expect((hr.body.pills as { label: string }[]).map((p: { label: string }) => p.label)).toEqual([
      'Total employees',
      'On leave today',
      'Waiting for line manager',
      'Waiting for you',
    ]);
    // Withdrawn requests stay listed, last, so HR can follow them.
    const items = hr.body.items as LeaveRequestItem[];
    const firstWithdrawn = items.findIndex((i) => i.status === 'WITHDRAWN');
    expect(firstWithdrawn).toBeGreaterThan(-1);
    expect(items.slice(firstWithdrawn).every((i) => i.rank === 2)).toBe(true);

    const former = await makeUser(t.dataSource, { departmentId: design.id, firstName: 'Former' });
    await makeLeaveRequest(t.dataSource, {
      userId: former.id,
      startDate: '2027-03-02',
      status: 'PENDING_FINAL',
      appliedOn: TODAY,
    });
    await t.dataSource.getRepository(UserEntity).update({ id: former.id }, { status: 'SUSPENDED' });
    const after = await as.hr.get('/api/v1/leave/queue').expect(200);
    expect(
      (after.body.items as LeaveRequestItem[]).some(
        (i: LeaveRequestItem) => i.person.id === former.id,
      ),
    ).toBe(false);

    const cal = await as.lead.get('/api/v1/leave/team-calendar?month=2027-03').expect(200);
    expect((cal.body as { id: string }[]).map((e: { id: string }) => e.id)).toContain(
      pending.request.id,
    );
    await as.emp.get('/api/v1/leave/team-calendar').expect(403);
    const focus = await as.lead
      .get(`/api/v1/leave/team-calendar?focus=${pending.request.id}`)
      .expect(200);
    expect((focus.body as { id: string }[]).map((e: { id: string }) => e.id)).toContain(
      pending.request.id,
    );
    // C1: not even the requester sees the colleagues' leave types and statuses (home.js:4).
    await as.emp.get(`/api/v1/leave/team-calendar?focus=${pending.request.id}`).expect(404);
    await as.emp.get(`/api/v1/leave/requests/${pending.request.id}`).expect(404);
  });

  it('overview uses the 2026 opening figures', async () => {
    await t.dataSource.getRepository(LeaveYearBalanceEntity).insert({
      userId: users.emp2.id,
      leaveYear: 2026,
      leaveType: 'ANNUAL',
      entitledDays: 18,
      openingUsedDays: 4.5,
      carriedDays: 0,
      source: 'V1_OPENING',
      computedAt: new Date(),
    });
    const o = await as.emp2.get('/api/v1/leave/overview/me').expect(200);
    expect(o.body).toMatchObject({ year: 2026, kind: 'YEARLY' });
    expect(o.body.balances[0]).toMatchObject({ type: 'ANNUAL', total: 18, used: 4.5, left: 13.5 });
    await as.emp2.get(`/api/v1/leave/overview/${users.emp.id}`).expect(403);
    await as.lead.get(`/api/v1/leave/overview/${users.emp2.id}`).expect(200);
    const trial = await as.trial.get('/api/v1/leave/overview/me').expect(200);
    expect(trial.body).toMatchObject({
      kind: 'TRIAL',
      balances: [{ type: 'CASUAL', total: 3, used: 0, booked: 1 }],
    });
  });

  it('leave rules: everyone reads, HR saves a new version with a change log', async () => {
    const before = await as.emp.get('/api/v1/leave/rules').expect(200);
    expect(before.body).toMatchObject({
      version: 2, // version 2 came with the migration: all leave needs approval
      canEdit: false,
      changes: [],
      categories: [],
      rules: { sickCert: 3 },
    });
    expect(before.body.rules).not.toHaveProperty('sickFree');
    const rules = before.body.rules;
    await as.emp.put('/api/v1/leave/rules').send({ rules, notes: [] }).expect(403);

    const bad = await as.hr
      .put('/api/v1/leave/rules')
      .send({
        rules: { ...rules, sickCert: 1.5, trial: { ...rules.trial, INTERN: -1 } },
        notes: [],
      })
      .expect(400);
    expect(bad.body.details).toEqual({
      trINTERN: ['Enter 0 to 365, in half day steps.'],
      sickCert: ['Enter a whole number from 0 to 365.'],
    });

    const same = await as.hr
      .put('/api/v1/leave/rules')
      .send({ rules, notes: before.body.notes })
      .expect(200);
    expect(same.body.version).toBe(2);

    const saved = await as.hr
      .put('/api/v1/leave/rules')
      .send({ rules: { ...rules, maxCasualPerMonth: 2.5 }, notes: ['Plan ahead.'] })
      .expect(200);
    expect(saved.body.version).toBe(3);
    expect(
      (
        saved.body.changes as {
          rule: string;
          before: string;
          after: string;
          changedByName: string;
        }[]
      ).map((c: { rule: string; before: string; after: string; changedByName: string }) => [
        c.rule,
        c.before,
        c.after,
        c.changedByName,
      ]),
    ).toEqual([
      [
        'Good to know',
        'Check with your team if someone is already on leave on your dates.',
        'Plan ahead.',
        'Hr Example',
      ],
      ['Casual leave in a month', '2', '2.5', 'Hr Example'],
      ['Sick leave: days in a row without approval', '1', '0', 'System'],
      ['Sick leave: medical certificate needed from', '2', '3', 'System'],
    ]);
    expect(saved.body.peopleCounts.PROBATION).toBe(1);
  });

  it('HR adds, edits and turns off a leave category; people see and use it', async () => {
    const study = {
      name: 'Study leave',
      days: 5,
      per: 'YEAR',
      count: 'WORK',
      employmentTypes: ['FULL_TIME'],
      monthsOfService: 0,
      assignedOnly: false,
      startsOn: null,
    };
    await as.lead.post('/api/v1/leave/categories').send(study).expect(403);
    const added = await as.hr.post('/api/v1/leave/categories').send(study).expect(201);
    expect((added.body.categories as unknown[]).at(-1)).toMatchObject({
      code: 'STUDY',
      name: 'Study',
      days: 5,
    });
    expect(added.body.changes[0]).toMatchObject({
      rule: 'Study leave',
      after: '5 days every year',
    });
    const twice = await as.hr.post('/api/v1/leave/categories').send(study).expect(400);
    expect(twice.body.details.name).toEqual(['There is already a category with this name.']);
    const own = await as.solo.get('/api/v1/leave/overview/me').expect(200);
    expect((own.body.types as { type: string }[]).map((x) => x.type)).toEqual([
      'ANNUAL',
      'CASUAL',
      'SICK',
      'WEDDING',
      'BEREAVEMENT',
      'STUDY',
      'UNPAID',
    ]);
    const used = await submit('solo', { type: 'STUDY', from: '2026-12-07', to: '2026-12-07' });
    expect(used.request).toMatchObject({ typeName: 'Study', days: 1 });

    const edited = await as.hr
      .put('/api/v1/leave/categories/STUDY')
      .send({ ...study, name: 'Exam', days: 3 })
      .expect(200);
    expect((edited.body.categories as unknown[]).at(-1)).toMatchObject({
      code: 'STUDY',
      name: 'Exam',
      days: 3,
    });
    await as.hr.put('/api/v1/leave/categories/STUDY/active').send({ active: false }).expect(200);
    await as.solo
      .post('/api/v1/leave/requests')
      .send(form({ type: 'STUDY' }))
      .expect(400);
    const history = await as.solo.get('/api/v1/leave/requests').expect(200);
    expect(
      (history.body as LeaveRequestItem[]).find((r) => r.id === used.request.id)?.typeName,
    ).toBe('Exam');
    // Annual leave keeps its name and can't be turned off.
    await as.hr.put('/api/v1/leave/categories/ANNUAL/active').send({ active: false }).expect(409);
    const annual = await as.hr
      .put('/api/v1/leave/categories/ANNUAL')
      .send({ ...study, name: 'Renamed', per: 'EVENT', days: 15 })
      .expect(200);
    expect(annual.body.categories[0]).toMatchObject({ name: 'Annual', per: 'YEAR', days: 15 });
    await as.hr
      .put('/api/v1/leave/categories/ANNUAL')
      .send({ ...study, days: 14 })
      .expect(200);
  });

  it('only people HR adds can take paternity leave', async () => {
    await as.hr
      .put('/api/v1/leave/categories/PATERNITY/people')
      .send({ userIds: [users.solo.id, users.hr.id] })
      .expect(200, { changed: 1 }); // HR can't give it to themselves
    const own = await as.solo.get('/api/v1/leave/overview/me').expect(200);
    expect(own.body.events).toContainEqual({ type: 'PATERNITY', name: 'Paternity', days: 7 });
    const person = await as.hr.get(`/api/v1/leave/balances/${users.solo.id}`).expect(200);
    expect(person.body.events[0]).toMatchObject({ type: 'PATERNITY', addedByHr: true });
    expect(person.body.choices).toContainEqual({
      type: 'MATERNITY',
      name: 'Maternity',
      summary: '120 days each time, every calendar day counts',
      added: false,
    });
    await as.hr
      .put(`/api/v1/leave/balances/${users.solo.id}/categories`)
      .send({ types: ['MATERNITY'] })
      .expect(200, { changed: 2 });
    const after = await as.solo.get('/api/v1/leave/overview/me').expect(200);
    expect((after.body.events as { type: string }[]).map((e) => e.type)).toEqual([
      'MATERNITY',
      'WEDDING',
      'BEREAVEMENT',
    ]);
  });

  it("HR changes one person's days, now or later, and can remove a planned change", async () => {
    const pat = await makeUser(t.dataSource, { departmentId: design.id, firstName: 'Balance' });
    const asPat = await login(t.app, pat);
    const url = `/api/v1/leave/balances/${pat.id}/adjustments`;
    const change = { type: 'ANNUAL', total: 16, startsOn: null, reason: 'Worked two Saturdays.' };
    await as.lead.post(url).send(change).expect(403);
    await asPat.get('/api/v1/leave/balances').expect(403);
    const none = await as.hr
      .post(url)
      .send({ ...change, reason: ' ' })
      .expect(400);
    expect(none.body.details).toEqual({ reason: ['This field is required.'] });
    const same = await as.hr
      .post(url)
      .send({ ...change, total: 14 })
      .expect(400);
    expect(same.body.details).toEqual({ total: ['Enter a different number of days.'] });

    const now = await as.hr.post(url).send(change).expect(201);
    expect(now.body.balances[0]).toMatchObject({ type: 'ANNUAL', total: 16, own: 2, next: null });
    expect(now.body.changes[0]).toMatchObject({
      before: 14,
      after: 16,
      state: 'IN_EFFECT',
      canRemove: false,
      changedByName: 'Hr Example',
    });
    const later = await as.hr
      .post(url)
      .send({ ...change, total: 20, startsOn: '2026-11-16' })
      .expect(201);
    expect(later.body.balances[0]).toMatchObject({
      total: 16,
      next: { days: 20, startsOn: '2026-11-16' },
    });
    const second = await as.hr
      .post(url)
      .send({ ...change, total: 21, startsOn: '2026-11-17' })
      .expect(400);
    expect(second.body.details.type).toEqual([
      'A change already starts on Nov 16, 2026. Remove it first.',
    ]);
    const mine = await asPat.get('/api/v1/leave/overview/me').expect(200);
    expect(mine.body.planned).toEqual([
      { type: 'ANNUAL', name: 'Annual', before: 16, after: 20, startsOn: '2026-11-16' },
    ]);
    const planned = (later.body.changes as { id: string; state: string }[]).find(
      (c) => c.state === 'SCHEDULED',
    )!;
    await as.hr.delete(`/api/v1/leave/adjustments/${planned.id}`).expect(200, { ok: true });
    const list = await as.hr.get('/api/v1/leave/balances').expect(200);
    expect(
      (list.body.changes as { id: string; state: string }[]).find((c) => c.id === planned.id)
        ?.state,
    ).toBe('REMOVED');

    await makeLeaveRequest(t.dataSource, {
      userId: pat.id,
      startDate: '2026-11-23',
      endDate: '2026-11-25',
      status: 'APPROVED',
      appliedOn: TODAY,
    });
    const tooLow = await as.hr
      .post(url)
      .send({ ...change, total: 2 })
      .expect(400);
    expect(tooLow.body.details.total).toEqual([
      '3 days are already used or booked. Enter 3 or more.',
    ]);
    await as.hr.post(`/api/v1/leave/balances/${users.hr.id}/adjustments`).send(change).expect(403);
  });

  it('applies a scheduled change on its date, once, and HR can remove one', async () => {
    const view = (await as.hr.get('/api/v1/leave/rules').expect(200)).body;
    const past = await as.hr
      .put('/api/v1/leave/rules')
      .send({ rules: { ...view.rules, sickCert: 4 }, notes: view.notes, startsOn: TODAY })
      .expect(400);
    expect(past.body.details).toEqual({ startsOn: ['Choose a date after today.'] });
    const saved = await as.hr
      .put('/api/v1/leave/rules')
      .send({ rules: { ...view.rules, sickCert: 4 }, notes: view.notes, startsOn: '2026-11-10' })
      .expect(200);
    expect(saved.body).toMatchObject({
      version: view.version,
      rules: { sickCert: 3 },
      scheduled: [
        {
          text: 'Sick leave: medical certificate needed from: 3 to 4',
          startsOn: '2026-11-10',
          setByName: 'Hr Example',
        },
      ],
    });
    // A change made meanwhile to another rule stays.
    await as.hr
      .put('/api/v1/leave/rules')
      .send({ rules: { ...view.rules, maxAnnualAtOnce: 9 }, notes: view.notes })
      .expect(200);
    await as.hr
      .put('/api/v1/leave/categories/WEDDING')
      .send({
        name: 'Wedding',
        days: 4,
        per: 'EVENT',
        count: 'WORK',
        employmentTypes: ['FULL_TIME'],
        monthsOfService: 0,
        assignedOnly: false,
        startsOn: '2026-11-10',
      })
      .expect(200);

    const service = t.app.get(ScheduledChangesService);
    const run = (day: string) => t.dataSource.transaction((m) => service.applyDue(m, day));
    expect(await run('2026-11-09')).toBe(0);
    expect(await run('2026-11-12')).toBe(2);
    expect(await run('2026-11-12')).toBe(0);
    const after = (await as.hr.get('/api/v1/leave/rules').expect(200)).body;
    expect(after).toMatchObject({ rules: { sickCert: 4, maxAnnualAtOnce: 9 }, scheduled: [] });
    expect(
      (after.categories as { code: string; days: number }[]).find((c) => c.code === 'WEDDING')
        ?.days,
    ).toBe(4);

    const back = await as.hr
      .put('/api/v1/leave/rules')
      .send({ rules: { ...after.rules, sickCert: 3 }, notes: after.notes, startsOn: '2026-12-01' })
      .expect(200);
    await as.lead.delete(`/api/v1/leave/scheduled/${back.body.scheduled[0].id}`).expect(403);
    await as.hr.delete(`/api/v1/leave/scheduled/${back.body.scheduled[0].id}`).expect(200);
    expect(await run('2026-12-02')).toBe(0);
  });

  it('carries unused Annual leave into 2027 once, and recomputes after a late decision', async () => {
    const late = await makeLeaveRequest(t.dataSource, {
      userId: users.solo.id,
      startDate: '2026-12-30',
      endDate: '2026-12-31',
      requestedDays: 2,
      status: 'PENDING_FINAL',
      appliedOn: '2026-12-01',
    });
    freezeToday(t.app, '2027-01-02');
    const rollover = t.app.get(RolloverService);
    const balances = t.dataSource.getRepository(LeaveYearBalanceEntity);

    const first = await t.dataSource.transaction((m) => rollover.run(m));
    expect(first).toBeGreaterThan(0);
    expect(await t.dataSource.transaction((m) => rollover.run(m))).toBe(0);
    const row = await balances.findOneByOrFail({
      userId: users.solo.id,
      leaveYear: 2027,
      leaveType: 'ANNUAL',
    });
    // solo: 14 − 2 approved working days in 2026 (Nov 4, Dec 23).
    expect(row).toMatchObject({ source: 'ROLLOVER', carriedDays: 12, entitledDays: null });
    expect(await balances.countBy({ userId: users.trial.id, leaveYear: 2027 })).toBe(0);

    await as.hr
      .post(`/api/v1/leave/requests/${late.id}/approve`)
      .send({ note: 'Agreed earlier.' })
      .expect(200);
    expect((await balances.findOneByOrFail({ id: row.id })).carriedDays).toBe(10);
    const overview = await as.solo.get('/api/v1/leave/overview/me').expect(200);
    expect(overview.body.balances[0]).toMatchObject({ type: 'ANNUAL', total: 24 });
  });

  it('a late decision racing the rollover job still corrects the carried days (ENGINEERING M2)', async () => {
    const dept = await makeDepartment(t.dataSource, { name: 'Racing' });
    const racer = await makeUser(t.dataSource, {
      role: 'EMPLOYEE',
      departmentId: dept.id,
      firstName: 'Racer',
      lastName: 'Example',
    });
    const late = await makeLeaveRequest(t.dataSource, {
      userId: racer.id,
      startDate: '2026-12-30',
      endDate: '2026-12-31',
      requestedDays: 2,
      status: 'PENDING_FINAL',
      appliedOn: '2026-12-01',
    });
    freezeToday(t.app, '2027-01-02');
    const balances = t.dataSource.getRepository(LeaveYearBalanceEntity);

    // The job: holds its lock and has computed the carry before the approval commits.
    const job = t.dataSource.createQueryRunner();
    await job.connect();
    await job.startTransaction();
    await job.query('SELECT pg_advisory_xact_lock($1)', [7002]);
    await t.app.get(RolloverService).run(job.manager);
    const approving = Promise.resolve(
      as.hr.post(`/api/v1/leave/requests/${late.id}/approve`).send({ note: null }),
    );
    await new Promise((r) => setTimeout(r, 400));
    await job.commitTransaction();
    await job.release();

    expect((await approving).status).toBe(200);
    const row = await balances.findOneByOrFail({
      userId: racer.id,
      leaveYear: 2027,
      leaveType: 'ANNUAL',
    });
    expect(row.carriedDays).toBe(12); // 14 − the 2 days approved in the race
  });

  it('withdraw waits for a decision in flight and then succeeds, not 409 (ENGINEERING L11)', async () => {
    const member = await makeUser(t.dataSource, { role: 'EMPLOYEE' });
    const pending = await makeLeaveRequest(t.dataSource, {
      userId: member.id,
      startDate: '2027-05-03',
      endDate: '2027-05-03',
      requestedDays: 1,
      status: 'PENDING_MANAGER',
      appliedOn: '2026-12-01',
    });

    // A lead's approval: holds the person lock and moves the request on before committing.
    const decision = t.dataSource.createQueryRunner();
    await decision.connect();
    await decision.startTransaction();
    await decision.query('SELECT pg_advisory_xact_lock(7102, hashtext($1))', [member.id]);
    await decision.query(`UPDATE leave_requests SET status = 'PENDING_FINAL' WHERE id = $1`, [
      pending.id,
    ]);
    const withdrawing = Promise.resolve(
      (await login(t.app, member)).post(`/api/v1/leave/requests/${pending.id}/withdraw`),
    );
    await new Promise((r) => setTimeout(r, 400));
    await decision.commitTransaction();
    await decision.release();

    const res = await withdrawing;
    expect(res.status).toBe(200);
    expect((res.body as LeaveRequestItem).status).toBe('WITHDRAWN');
  });

  it('two approvers at once: one wins, the other gets 409', async () => {
    const r = await submit('emp', { from: '2027-04-05', to: '2027-04-05' });
    await as.lead
      .post(`/api/v1/leave/requests/${r.request.id}/approve`)
      .send({ note: null, handoverConfirmed: true })
      .expect(200);
    const results = await Promise.all([
      as.hr.post(`/api/v1/leave/requests/${r.request.id}/approve`).send({ note: null }),
      as.admin.post(`/api/v1/leave/requests/${r.request.id}/reject`).send({ reason: 'No.' }),
    ]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
  });

  it('read services for notifications and nav counts (SPEC §5.2)', async () => {
    const q = t.app.get(LeaveQueryService);
    const actor = (u: UserEntity, leads: string | null = null) => ({
      id: u.id,
      role: u.role,
      departmentId: u.departmentId,
      leadsDepartmentId: leads,
    });
    const fresh = await submit('emp2', { from: '2027-05-03', to: '2027-05-03' });

    const leadCan = await q.decidableBy(actor(users.lead, design.id));
    expect(leadCan.map((i) => i.id)).toContain(fresh.request.id);
    expect(leadCan.every((i) => i.status === 'PENDING_MANAGER')).toBe(true);
    expect(await q.teamNavCount(actor(users.lead, design.id))).toBe(leadCan.length);
    expect(await q.teamNavCount(actor(users.emp))).toBe(0);

    const hrCan = await q.decidableBy(actor(users.hr));
    expect(hrCan.every((i) => i.status === 'PENDING_FINAL' && i.person.role === 'EMPLOYEE')).toBe(
      true,
    );
    expect(await q.reviewRequestsFor(actor(users.hr))).toEqual([]);

    const mine = await q.myRecentRequests(users.emp2.id, 30);
    expect(mine.map((i) => i.id)).toContain(fresh.request.id);
    expect(mine.some((i) => i.status === 'WITHDRAWN')).toBe(false);

    const changes = await q.recentRuleChanges(30);
    expect(changes.map((c) => c.version)).toContain(3);
    expect(changes.find((c) => c.version === 3)).toMatchObject({
      lines: expect.arrayContaining([
        expect.objectContaining({ rule: 'Casual leave in a month', employmentType: 'FULL_TIME' }),
      ]),
    });
    const inbox = await q.inbox(actor(users.solo), 30);
    expect(inbox.categories.map((c) => [c.name, c.added])).toContainEqual(['Paternity', true]);
    expect(inbox.usable).toContain('STUDY');
    expect(inbox.daysLeft).toMatch(/^Annual /);
  });

  it('GET /leave/scores keeps the V1 shape for API keys and HR', async () => {
    const minted = mintApiKey();
    await t.dataSource.getRepository(ApiKeyEntity).save({
      name: 'Leave scores',
      keyPrefix: minted.prefix,
      keyHash: minted.hash,
      scopes: ['leave:read:any'],
    });
    const res = await request(http)
      .get('/api/v1/leave/scores?month=2026-11')
      .set('Authorization', `Bearer ${minted.secret}`)
      .expect(200);
    const solo = (res.body as LeaveScore[]).find((s) => s.employee.id === users.solo.id)!;
    expect(Object.keys(solo).sort()).toEqual(
      [
        'adjusted',
        'approvedDays',
        'calculatedScore',
        'criteria',
        'employee',
        'missingHandoverCount',
        'month',
        'outOfPolicyRequestCount',
        'score',
        'unapprovedLeaveCount',
      ].sort(),
    );
    expect(Object.keys(solo.employee).sort()).toEqual(
      [
        'avatarUrl',
        'department',
        'designation',
        'employeeCode',
        'employeeId',
        'firstName',
        'fullName',
        'id',
        'lastName',
      ].sort(),
    );
    expect(solo).toMatchObject({
      month: '2026-11',
      score: 100,
      adjusted: false,
      approvedDays: 1,
      outOfPolicyRequestCount: 0,
    });
    expect(
      (solo.criteria as { criterion: string }[]).map((c: { criterion: string }) => c.criterion),
    ).toEqual(['OUT_OF_POLICY_REQUEST', 'MISSING_HANDOVER', 'UNAPPROVED_LEAVE']);
    const scores = (res.body as { score: number }[]).map((s: { score: number }) => s.score);
    expect([...scores].sort((a, b) => a - b)).toEqual(scores);

    await as.hr.get('/api/v1/leave/scores').expect(200);
    await as.emp.get('/api/v1/leave/scores').expect(403);
    const bad = await as.hr.get('/api/v1/leave/scores?month=2026-13').expect(400);
    expect(bad.body.details.month).toEqual(['month must look like 2026-09.']);
  });
});
