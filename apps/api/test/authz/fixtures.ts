import type { IsoDate, LeaveStatus, Role } from '@repo/types';
import { deflateSync, crc32 } from 'node:zlib';
import type TestAgent from 'supertest/lib/agent';
import type { DataSource } from 'typeorm';

import { ApiKeyEntity, type UserEntity } from '../../src/database/entities';
import { mintApiKey } from '../../src/modules/api-keys/api-key-format';
import { FilesService } from '../../src/modules/files/files.service';
import type { TestApp } from '../support';
import { login, makeDepartment, makeLeaveRequest, makeUser, setLead } from '../support';

export const TODAY: IsoDate = '2026-12-10'; // Thursday; correction days = Dec 10 and Dec 9
export const PDF = Buffer.from('%PDF-1.7\n%fictional test document\n');

/** People who sign in. `otherLead` leads Engineering; everyone else in Design is led by `lead`. */
export const HUMANS = [
  'emp',
  'probation',
  'intern',
  'lead',
  'otherLead',
  'hr',
  'admin',
  'owner',
  'system',
] as const;
export const KEYS = ['keyAttendance', 'keyLeave', 'keyBoth', 'keyNone', 'keyRevoked'] as const;
export const ACTORS = [...HUMANS, 'suspended', 'anon', ...KEYS] as const;

export type Human = (typeof HUMANS)[number];
export type KeyName = (typeof KEYS)[number];
export type ActorName = (typeof ACTORS)[number];

/** A grayscale PNG of `size`×`size` (the avatar route needs ≥ 400×400). */
export function png(size = 400): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 0; // grayscale
  const rows = Buffer.alloc((size + 1) * size, 0x80);
  for (let y = 0; y < size; y += 1) rows[y * (size + 1)] = 0; // filter byte

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export interface World {
  t: TestApp;
  users: Record<Human | 'suspended', UserEntity>;
  keys: Record<KeyName, string>;
  departments: { design: string; engineering: string; people: string; ops: string };
  opsMembers: [string, string];
  formerMember: UserEntity;
  systemMember: UserEntity;
  eventId: string;
  /** emp's pending request with attachment and medical certificate. */
  empRequestId: string;
  files: {
    empCertificate: string;
    hrCertificate: string;
    empAttachment: string;
    empCorrectionEvidence: string;
    empExceptionEvidence: string;
    avatar: string;
  };
  /** A fresh, active user (signs in with TEST_PASSWORD). */
  fresh(role?: Role, department?: keyof World['departments']): Promise<UserEntity>;
  request(
    userId: string,
    status: LeaveStatus,
    extra?: Parameters<typeof makeLeaveRequest>[1] extends infer P ? Partial<P> : never,
  ): Promise<string>;
  upload(who: UserEntity, purpose: string, subjectUserId?: string): Promise<string>;
  /** A signed-in agent for `user`, cached (login is throttled per email). */
  as(user: UserEntity): Promise<TestAgent>;
  attach(fileId: string, uploadedById: string, purpose: string): Promise<void>;
}

export async function buildWorld(t: TestApp): Promise<World> {
  const ds: DataSource = t.dataSource;
  const dept = async (name: string) => (await makeDepartment(ds, { name })).id;
  const departments = {
    design: await dept('Design'),
    engineering: await dept('Engineering'),
    people: await dept('People'),
    ops: await dept('Operations'),
  };
  const mk = (role: Role, departmentId: string, firstName: string, extra = {}) =>
    makeUser(ds, { role, departmentId, firstName, lastName: 'Example', ...extra });
  const trial = { joinedOn: '2026-10-01', trialEndsOn: '2027-06-30' };

  const users = {
    emp: await mk('EMPLOYEE', departments.design, 'Emp'),
    probation: await mk('EMPLOYEE', departments.design, 'Probation', {
      employmentType: 'PROBATION',
      ...trial,
    }),
    intern: await mk('EMPLOYEE', departments.design, 'Intern', {
      employmentType: 'INTERN',
      ...trial,
    }),
    lead: await mk('EMPLOYEE', departments.design, 'Lead'),
    otherLead: await mk('EMPLOYEE', departments.engineering, 'Otherlead'),
    hr: await mk('HR', departments.people, 'Hr'),
    admin: await mk('ADMIN', departments.people, 'Admin'),
    owner: await mk('OWNER', departments.people, 'Owner'),
    system: await mk('EMPLOYEE', departments.design, 'System', { isSystemAccount: true }),
    suspended: await mk('EMPLOYEE', departments.design, 'Suspended'),
  };
  await setLead(ds, departments.design, users.lead.id);
  await setLead(ds, departments.engineering, users.otherLead.id);
  const opsA = await mk('EMPLOYEE', departments.ops, 'Opsa');
  const opsB = await mk('EMPLOYEE', departments.ops, 'Opsb');

  const keyRepo = ds.getRepository(ApiKeyEntity);
  const key = async (scopes: ApiKeyEntity['scopes'], revoked = false) => {
    const minted = mintApiKey();
    await keyRepo.save({
      name: `Authz ${scopes.join(',') || 'none'}`,
      keyPrefix: minted.prefix,
      keyHash: minted.hash,
      scopes,
      revokedAt: revoked ? new Date() : null,
    });
    return minted.secret;
  };
  const keys = {
    keyAttendance: await key(['attendance:read:any']),
    keyLeave: await key(['leave:read:any']),
    keyBoth: await key(['attendance:read:any', 'leave:read:any']),
    keyNone: await key([]),
    keyRevoked: await key(['attendance:read:any', 'leave:read:any'], true),
  };

  const agents = new Map<string, Promise<TestAgent>>();
  const as = (user: UserEntity): Promise<TestAgent> => {
    if (!agents.has(user.id)) agents.set(user.id, login(t.app, user));
    return agents.get(user.id)!;
  };
  const filesService = t.app.get(FilesService);
  const attach = async (fileId: string, uploadedById: string, purpose: string) => {
    await ds.transaction((manager) =>
      filesService.attach(manager, fileId, {
        uploadedById,
        purpose: purpose as never,
      }),
    );
  };
  const upload = async (who: UserEntity, purpose: string, subjectUserId?: string) => {
    let req = (await as(who)).post('/api/v1/files').field('purpose', purpose);
    if (subjectUserId) req = req.field('subjectUserId', subjectUserId);
    const res = await req.attach('file', PDF, `${purpose.toLowerCase()}.pdf`).expect(201);
    return res.body.id as string;
  };
  const request: World['request'] = async (userId, status, extra = {}) =>
    (
      await makeLeaveRequest(ds, {
        userId,
        startDate: '2027-03-02',
        status,
        appliedOn: status === 'DRAFT' ? null : '2027-01-04',
        ...extra,
      })
    ).id;

  // emp's request: an attachment and a medical certificate linked to it.
  const empAttachment = await upload(users.emp, 'LEAVE_ATTACHMENT');
  const empCertificate = await upload(users.emp, 'MEDICAL_CERTIFICATE');
  await attach(empAttachment, users.emp.id, 'LEAVE_ATTACHMENT');
  await attach(empCertificate, users.emp.id, 'MEDICAL_CERTIFICATE');
  const empRequestId = await request(users.emp.id, 'PENDING_MANAGER', {
    leaveType: 'SICK',
    attachmentFileId: empAttachment,
    certificateFileId: empCertificate,
  });
  const hrCertificate = await upload(users.hr, 'MEDICAL_CERTIFICATE');
  await attach(hrCertificate, users.hr.id, 'MEDICAL_CERTIFICATE');
  await request(users.hr.id, 'PENDING_FINAL', {
    leaveType: 'SICK',
    certificateFileId: hrCertificate,
  });
  const empCorrectionEvidence = await upload(users.emp, 'CORRECTION_EVIDENCE');
  await attach(empCorrectionEvidence, users.emp.id, 'CORRECTION_EVIDENCE');
  const empExceptionEvidence = await upload(
    users.hr,
    'ATTENDANCE_EXCEPTION_EVIDENCE',
    users.emp.id,
  );
  await attach(empExceptionEvidence, users.hr.id, 'ATTENDANCE_EXCEPTION_EVIDENCE');
  const avatar = (
    await (await as(opsA)).put('/api/v1/me/avatar').attach('file', png(), 'me.png').expect(200)
  ).body.avatarFileId as string;

  const event = await (
    await as(users.hr)
  )
    .post('/api/v1/calendar/events')
    .send({
      title: 'Town hall',
      type: 'COMPANY',
      startDate: '2026-12-14',
      endDate: '2026-12-14',
      description: '',
    })
    .expect(201);

  return {
    t,
    users,
    keys,
    departments,
    opsMembers: [opsA.id, opsB.id],
    formerMember: users.suspended,
    systemMember: users.system,
    eventId: event.body.id as string,
    empRequestId,
    files: {
      empCertificate,
      hrCertificate,
      empAttachment,
      empCorrectionEvidence,
      empExceptionEvidence,
      avatar,
    },
    fresh: (role = 'EMPLOYEE', department = 'design') =>
      makeUser(ds, {
        role,
        departmentId: departments[department],
        firstName: 'Fresh',
        lastName: role,
      }),
    request,
    upload,
    attach,
    as,
  };
}
