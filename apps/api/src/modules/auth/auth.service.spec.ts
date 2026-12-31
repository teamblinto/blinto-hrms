import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { IsNull } from 'typeorm';

import type { Environment } from '../../config/environment';
import { AuthService } from './auth.service';

const ACTIVE = {
  id: 'user-1',
  email: 'person@example.test',
  passwordHash: 'stored-hash',
  googleSub: null as string | null,
  status: 'ACTIVE',
  lockedUntil: null as Date | null,
  lastLoginAt: null as Date | null,
  avatarFileId: null as string | null,
};

function build(user: Partial<typeof ACTIVE> | null, emailChangedByOthers = false) {
  const row = user && { ...ACTIVE, ...user };
  const query = { where: vi.fn().mockReturnThis(), getOne: vi.fn().mockResolvedValue(row) };
  const auditQuery = {
    where: vi.fn().mockReturnThis(),
    andWhere: vi.fn().mockReturnThis(),
    getExists: vi.fn().mockResolvedValue(emailChangedByOthers),
  };
  const users = {
    manager: { getRepository: () => ({ createQueryBuilder: () => auditQuery }) },
    createQueryBuilder: vi.fn(() => query),
    findOne: vi.fn().mockResolvedValue(null),
    findOneOrFail: vi.fn().mockResolvedValue({ ...row, department: null }),
    update: vi.fn().mockResolvedValue({ affected: 1 }),
    query: vi.fn().mockResolvedValue([]),
  };
  const passwords = {
    verify: vi.fn().mockResolvedValue(false),
    verifyDecoy: vi.fn().mockResolvedValue(false),
    needsRehash: vi.fn().mockReturnValue(false),
    hash: vi.fn(),
  };
  const tokens = { issueForUser: vi.fn().mockResolvedValue({ accessToken: 'a' }) };
  const google = { verify: vi.fn(), fetchPhoto: vi.fn().mockResolvedValue(null) };
  const files = {
    upload: vi.fn().mockResolvedValue({ id: 'file-1' }),
    remove: vi.fn(),
  };
  const directory = { departmentLedBy: vi.fn().mockResolvedValue(null) };
  const settings = {
    timezone: vi.fn().mockResolvedValue('Asia/Dhaka'),
    today: vi.fn().mockResolvedValue('2026-12-02'),
  };
  const audit = { record: vi.fn() };
  const config = {
    get: (key: string) => ({ AUTH_MAX_FAILED_ATTEMPTS: 5, AUTH_LOCKOUT_MINUTES: 15 })[key],
  } as unknown as ConfigService<Environment, true>;

  const service = new AuthService(
    users as never,
    passwords as never,
    tokens as never,
    google as never,
    directory as never,
    settings as never,
    audit as never,
    files as never,
    { gate: vi.fn().mockResolvedValue(null) } as never,
    config,
  );

  return { service, users, passwords, google, audit, files };
}

async function failure(promise: Promise<unknown>): Promise<{ status: number; body: unknown }> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof UnauthorizedException || error instanceof ForbiddenException) {
      return { status: error.getStatus(), body: error.getResponse() };
    }
    throw error;
  }
  throw new Error('expected a failure');
}

const login = { email: 'person@example.test', password: 'Wrong-password-1' };
const context = {};

describe('AuthService.login', () => {
  it('answers a locked account like an unknown email, without verifying or counting (L3)', async () => {
    const locked = build({ lockedUntil: new Date(Date.now() + 10 * 60_000) });
    locked.passwords.verify.mockResolvedValue(true); // even the right password
    const unknown = build(null);

    const a = await failure(locked.service.login(login, context));
    const b = await failure(unknown.service.login(login, context));

    expect(a).toEqual(b);
    expect(a.status).toBe(401);
    expect(locked.passwords.verify).not.toHaveBeenCalled();
    expect(locked.passwords.verifyDecoy).toHaveBeenCalledOnce(); // same timing as unknown
    expect(locked.users.query).not.toHaveBeenCalled();
  });

  it('answers an unknown email and a wrong password identically', async () => {
    const unknown = build(null);
    const wrong = build({});

    const a = await failure(unknown.service.login(login, context));
    const b = await failure(wrong.service.login(login, context));

    expect(a).toEqual(b);
    expect(a.body).toEqual({
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    });
    expect(unknown.passwords.verifyDecoy).toHaveBeenCalledOnce();
    expect(wrong.passwords.verify).toHaveBeenCalledOnce();
    expect(wrong.users.query).toHaveBeenCalledOnce(); // failed attempt counted
  });

  it('refuses a suspended account with the same answer, even with the right password', async () => {
    const { service, passwords } = build({ status: 'SUSPENDED' });
    passwords.verify.mockResolvedValue(true);

    const result = await failure(service.login(login, context));

    expect(result.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('signs in an active member with the right password and audits it', async () => {
    const { service, passwords, audit } = build({});
    passwords.verify.mockResolvedValue(true);

    const result = await service.login(login, context);

    expect(result.session.user.email).toBe('person@example.test');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'LOGIN_SUCCEEDED', actorUserId: 'user-1' }),
    );
  });
});

describe('AuthService.googleSignIn (D16)', () => {
  it('refuses a verified Google account that is not a member', async () => {
    const { service, google } = build(null);
    google.verify.mockResolvedValue({ sub: 'g-1', email: 'stranger@example.test' });

    const result = await failure(service.googleSignIn('credential', context));

    expect(result.status).toBe(403);
    expect(result.body).toEqual({
      code: 'NOT_A_MEMBER',
      message: 'This Google account is not a Blinto team member.',
    });
  });

  it('refuses a suspended member', async () => {
    const { service, google } = build({ status: 'SUSPENDED' });
    google.verify.mockResolvedValue({ sub: 'g-1', email: ACTIVE.email });

    expect((await failure(service.googleSignIn('credential', context))).status).toBe(403);
  });

  it('links google_sub on first use for an active member', async () => {
    const { service, google, users } = build({});
    google.verify.mockResolvedValue({ sub: 'g-1', email: ACTIVE.email });

    await service.googleSignIn('credential', context);

    expect(users.update).toHaveBeenCalledWith({ id: 'user-1' }, { googleSub: 'g-1' });
  });

  it('does not link by email when someone else changed the email since the last sign-in', async () => {
    const { service, google, users } = build({ lastLoginAt: new Date('2026-11-01') }, true);
    google.verify.mockResolvedValue({ sub: 'g-1', email: ACTIVE.email });

    const result = await failure(service.googleSignIn('credential', context));

    expect(result.status).toBe(403);
    expect(result.body).toMatchObject({ code: 'NOT_A_MEMBER' });
    expect(users.update).not.toHaveBeenCalled();
  });
});

describe('AuthService.googleSignIn photo', () => {
  const identity = {
    sub: 'g-1',
    email: ACTIVE.email,
    avatarUrl: 'https://lh3.googleusercontent.com/a/x=s96-c',
  };
  const photo = Buffer.from('image');

  it('adopts the Google photo for a member without one', async () => {
    const { service, google, users, files, audit } = build({});
    google.verify.mockResolvedValue(identity);
    google.fetchPhoto.mockResolvedValue(photo);

    await service.googleSignIn('credential', context);

    expect(files.upload).toHaveBeenCalledWith(
      expect.objectContaining({ buffer: photo, purpose: 'AVATAR', subjectUserId: 'user-1' }),
    );
    expect(users.update).toHaveBeenCalledWith(
      { id: 'user-1', avatarFileId: IsNull() },
      { avatarFileId: 'file-1' },
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AVATAR_CHANGED',
        newValues: { avatarFileId: 'file-1', source: 'GOOGLE' },
      }),
    );
  });

  it('keeps an existing photo and never downloads', async () => {
    const { service, google, files } = build({ avatarFileId: 'mine' });
    google.verify.mockResolvedValue(identity);

    await service.googleSignIn('credential', context);

    expect(google.fetchPhoto).not.toHaveBeenCalled();
    expect(files.upload).not.toHaveBeenCalled();
  });

  it('still signs in when the photo is unusable', async () => {
    const { service, google, files, users } = build({});
    google.verify.mockResolvedValue(identity);
    google.fetchPhoto.mockResolvedValue(photo);
    files.upload.mockRejectedValue(new Error('The photo must be at least 400 x 400 px.'));

    await expect(service.googleSignIn('credential', context)).resolves.toBeDefined();
    expect(users.update).not.toHaveBeenCalledWith(expect.anything(), { avatarFileId: 'file-1' });
  });

  it('drops the copy when a photo was set meanwhile', async () => {
    const { service, google, files, users } = build({});
    google.verify.mockResolvedValue(identity);
    google.fetchPhoto.mockResolvedValue(photo);
    users.update.mockImplementation((where: { avatarFileId?: unknown }) =>
      Promise.resolve({ affected: 'avatarFileId' in where ? 0 : 1 }),
    );

    await service.googleSignIn('credential', context);

    expect(files.remove).toHaveBeenCalledWith('file-1');
  });
});
