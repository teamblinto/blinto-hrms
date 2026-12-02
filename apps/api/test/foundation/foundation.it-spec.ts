import { DataSource } from 'typeorm';
import request from 'supertest';

import { ApiKeyEntity, FileEntity, UserEntity } from '../../src/database/entities';
import { mintApiKey } from '../../src/modules/api-keys/api-key-format';
import { FilesService, MAX_UNATTACHED_PER_USER } from '../../src/modules/files/files.service';
import { createTestApp, login, makeDepartment, makeUser, type TestApp } from '../support';

/** WP0 sample integration test: health, auth, API-key scoping and files against real Postgres. */
describe('foundation (integration)', () => {
  let t: TestApp;
  let http: Parameters<typeof request>[0];

  beforeAll(async () => {
    t = await createTestApp();
    http = t.app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    await t.close();
  });

  it('reports a healthy database', async () => {
    const response = await request(http).get('/api/v1/health').expect(200);

    expect(response.body).toMatchObject({ status: 'ok', info: { database: { status: 'up' } } });
  });

  describe('auth', () => {
    it('signs in and returns the V2 session', async () => {
      const department = await makeDepartment(t.dataSource, { name: 'Design' });
      const lead = await makeUser(t.dataSource, { departmentId: department.id });
      await t.dataSource
        .getRepository('departments')
        .update({ id: department.id }, { leadUserId: lead.id });

      const agent = await login(t.app, lead);
      const me = await agent.get('/api/v1/auth/me').expect(200);

      expect(me.body).toMatchObject({
        orgTimezone: 'Asia/Dhaka',
        user: {
          id: lead.id,
          employeeCode: lead.employeeCode,
          departmentName: 'Design',
          leadsDepartmentId: department.id,
          leadsDepartmentName: 'Design',
          hasPassword: true,
        },
      });
      expect(me.body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('answers unknown email and wrong password identically, then locks', async () => {
      const user = await makeUser(t.dataSource);
      const wrong = { email: user.email, password: 'Wrong-password-9' };

      const unknown = await request(http)
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@example.test', password: 'Wrong-password-9' })
        .expect(401);
      const bad = await request(http).post('/api/v1/auth/login').send(wrong).expect(401);

      expect(bad.body.code).toBe('INVALID_CREDENTIALS');
      expect(bad.body.message).toBe(unknown.body.message);

      // Throttle allows 5/min per ip+email; lock the account directly instead of a sixth try.
      await t.dataSource
        .getRepository(UserEntity)
        .update({ id: user.id }, { lockedUntil: new Date(Date.now() + 5 * 60_000) });
      const locked = await request(http)
        .post('/api/v1/auth/login')
        .send({ email: user.email, password: 'Test-password-1' })
        .expect(401);

      // L3: a lock is indistinguishable from an unknown email, even with the right password.
      expect([locked.body.code, locked.body.message]).toEqual([
        unknown.body.code,
        unknown.body.message,
      ]);
    });

    it('refuses a suspended account on its next request', async () => {
      const user = await makeUser(t.dataSource);
      const agent = await login(t.app, user);
      await t.dataSource.getRepository(UserEntity).update({ id: user.id }, { status: 'SUSPENDED' });

      const response = await agent.get('/api/v1/auth/me').expect(403);

      expect(response.body.code).toBe('ACCOUNT_SUSPENDED');
    });

    it('changes the password: current verified, D6 rule enforced', async () => {
      const user = await makeUser(t.dataSource, { mustChangePassword: true });
      const agent = await login(t.app, user);

      const weak = await agent
        .post('/api/v1/auth/change-password')
        .send({ currentPassword: 'Test-password-1', newPassword: 'short' })
        .expect(400);
      expect(weak.body.details.newPassword).toEqual([
        'Use at least 12 characters, 1 uppercase letter and 1 number.',
      ]);

      await agent
        .post('/api/v1/auth/change-password')
        .send({ currentPassword: 'Wrong-password-1', newPassword: 'Another-password-2' })
        .expect(400);
      await agent
        .post('/api/v1/auth/change-password')
        .send({ currentPassword: 'Test-password-1', newPassword: 'Another-password-2' })
        .expect(200, { ok: true });

      const me = await agent.get('/api/v1/auth/me').expect(200);
      expect(me.body.user.mustChangePassword).toBe(false);
    });
  });

  describe('API keys', () => {
    it('are refused on routes without @ApiKeyScope', async () => {
      const minted = mintApiKey();
      await t.dataSource.getRepository(ApiKeyEntity).save({
        name: 'Integration',
        keyPrefix: minted.prefix,
        keyHash: minted.hash,
        scopes: ['attendance:read:any', 'leave:read:any'],
      });

      const response = await request(http)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${minted.secret}`)
        .expect(403);

      expect(response.body.code).toBe('API_KEY_OUT_OF_SCOPE');
    });
  });

  describe('files', () => {
    const pdf = Buffer.from('%PDF-1.7\n%fictional test document\n');

    it('stores by content type and lets only the uploader read an unattached file', async () => {
      const owner = await makeUser(t.dataSource);
      const other = await makeUser(t.dataSource);
      const ownerAgent = await login(t.app, owner);

      const uploaded = await ownerAgent
        .post('/api/v1/files')
        .field('purpose', 'CORRECTION_EVIDENCE')
        .attach('file', pdf, 'scan.pdf')
        .expect(201);

      expect(uploaded.body).toMatchObject({
        name: 'scan.pdf',
        contentType: 'application/pdf',
        sizeBytes: pdf.length,
        purpose: 'CORRECTION_EVIDENCE',
      });

      const download = await ownerAgent.get(`/api/v1/files/${uploaded.body.id}`).expect(200);
      expect(download.headers['x-content-type-options']).toBe('nosniff');
      expect(download.headers['content-disposition']).toContain('attachment');

      await (await login(t.app, other)).get(`/api/v1/files/${uploaded.body.id}`).expect(404);
    });

    it('rejects files that are not images or PDFs, and avatars on this route', async () => {
      const agent = await login(t.app, await makeUser(t.dataSource));

      const svg = await agent
        .post('/api/v1/files')
        .field('purpose', 'LEAVE_ATTACHMENT')
        .attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'x.png')
        .expect(400);
      expect(svg.body.message).toBe('Attach an image or a PDF.');

      await agent
        .post('/api/v1/files')
        .field('purpose', 'AVATAR')
        .attach('file', pdf, 'me.png')
        .expect(400);
    });

    it('rejects files over 5 MB', async () => {
      const agent = await login(t.app, await makeUser(t.dataSource));
      const big = Buffer.concat([pdf, Buffer.alloc(5 * 1024 * 1024)]);

      const response = await agent
        .post('/api/v1/files')
        .field('purpose', 'LEAVE_ATTACHMENT')
        .attach('file', big, 'big.pdf')
        .expect(413);
      expect(response.body.message).toBe('The file is larger than 5 MB.');
    });

    it('applies canReadFile once attached: medical certificates are for managers above', async () => {
      const employee = await makeUser(t.dataSource);
      const hr = await makeUser(t.dataSource, { role: 'HR' });
      const peer = await makeUser(t.dataSource);
      const employeeAgent = await login(t.app, employee);

      const uploaded = await employeeAgent
        .post('/api/v1/files')
        .field('purpose', 'MEDICAL_CERTIFICATE')
        .attach('file', pdf, 'certificate.pdf')
        .expect(201);
      const files = t.app.get(FilesService);
      await t.app.get(DataSource).transaction((manager) =>
        files.attach(manager, uploaded.body.id as string, {
          uploadedById: employee.id,
          purpose: 'MEDICAL_CERTIFICATE',
        }),
      );

      await (await login(t.app, hr)).get(`/api/v1/files/${uploaded.body.id}`).expect(200);
      await employeeAgent.get(`/api/v1/files/${uploaded.body.id}`).expect(404);
      await (await login(t.app, peer)).get(`/api/v1/files/${uploaded.body.id}`).expect(404);
    });

    it('requires canManage and a subject for exception evidence', async () => {
      const employee = await makeUser(t.dataSource);
      const hr = await makeUser(t.dataSource, { role: 'HR' });

      await (
        await login(t.app, employee)
      )
        .post('/api/v1/files')
        .field('purpose', 'ATTENDANCE_EXCEPTION_EVIDENCE')
        .field('subjectUserId', hr.id)
        .attach('file', pdf, 'note.pdf')
        .expect(403);

      const uploaded = await (
        await login(t.app, hr)
      )
        .post('/api/v1/files')
        .field('purpose', 'ATTENDANCE_EXCEPTION_EVIDENCE')
        .field('subjectUserId', employee.id)
        .attach('file', pdf, 'note.pdf')
        .expect(201);
      const row = await t.dataSource.getRepository(FileEntity).findOneByOrFail({
        id: uploaded.body.id as string,
      });
      expect(row.subjectUserId).toBe(employee.id);
    });

    it('caps unattached uploads per person (L5)', async () => {
      const user = await makeUser(t.dataSource);
      const agent = await login(t.app, user);
      await t.dataSource.getRepository(FileEntity).insert(
        Array.from({ length: MAX_UNATTACHED_PER_USER }, (_, i) => ({
          storageKey: `files/cap-test/${user.id}/${String(i)}`,
          originalName: 'x.pdf',
          contentType: 'application/pdf',
          sizeBytes: 1,
          sha256: '0'.repeat(64),
          purpose: 'LEAVE_ATTACHMENT' as const,
          uploadedById: user.id,
          subjectUserId: user.id,
          attachedAt: null,
          deletedAt: null,
        })),
      );

      const refused = await agent
        .post('/api/v1/files')
        .field('purpose', 'LEAVE_ATTACHMENT')
        .attach('file', pdf, 'one-more.pdf')
        .expect(429);
      expect(refused.body.code).toBe('TOO_MANY_UPLOADS');

      // Another person is not affected.
      await (
        await login(t.app, await makeUser(t.dataSource))
      )
        .post('/api/v1/files')
        .field('purpose', 'LEAVE_ATTACHMENT')
        .attach('file', pdf, 'mine.pdf')
        .expect(201);
    });

    it('refuses exception evidence for someone not below the uploader (L5)', async () => {
      const hr = await makeUser(t.dataSource, { role: 'HR' });
      const otherHr = await makeUser(t.dataSource, { role: 'HR' });

      await (
        await login(t.app, hr)
      )
        .post('/api/v1/files')
        .field('purpose', 'ATTENDANCE_EXCEPTION_EVIDENCE')
        .field('subjectUserId', otherHr.id)
        .attach('file', pdf, 'note.pdf')
        .expect(403);
    });

    it('sweeps unattached uploads older than 24 hours', async () => {
      const agent = await login(t.app, await makeUser(t.dataSource));
      const uploaded = await agent
        .post('/api/v1/files')
        .field('purpose', 'LEAVE_ATTACHMENT')
        .attach('file', pdf, 'old.pdf')
        .expect(201);
      await t.dataSource.query(
        `UPDATE files SET created_at = now() - interval '25 hours' WHERE id = $1`,
        [uploaded.body.id],
      );

      const swept = await t.dataSource.transaction((manager) =>
        t.app.get(FilesService).sweep(manager),
      );

      expect(swept).toBeGreaterThanOrEqual(1);
      await agent.get(`/api/v1/files/${uploaded.body.id}`).expect(404);
    });
  });
});
