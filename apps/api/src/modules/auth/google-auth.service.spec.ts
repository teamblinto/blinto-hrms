import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { OAuth2Client } from 'google-auth-library';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_GOOGLE_CLIENT_ID, validateEnvironment } from '../../config/environment';
import { AuthErrorCode } from './auth.constants';
import { GoogleAuthService } from './google-auth.service';

/**
 * Builds the service the way the application builds it: a real ConfigModule, validating a
 * real process environment.
 *
 * The indirection is the point. `ConfigService.get` consults the validated environment
 * first and falls back to `process.env`, so handing it a plain object would have quietly
 * read the suite's own GOOGLE_CLIENT_ID instead of the value under test -- and passed
 * against the bug. `ignoreEnvFile` keeps a developer's local `.env` out of it too.
 *
 * A key mapped to `undefined` is removed rather than blanked, which is how "the host never
 * mentioned it" differs from "the host set it to nothing".
 */
async function serviceFor(
  environment: Record<string, string | undefined>,
): Promise<GoogleAuthService> {
  const saved = new Map(Object.keys(environment).map((key) => [key, process.env[key]]));

  for (const [key, value] of Object.entries(environment)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }

  try {
    // The service reads its configuration in the constructor, so instantiating here is
    // what captures the environment above.
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          cache: true,
          ignoreEnvFile: true,
          isGlobal: true,
          validate: validateEnvironment,
        }),
      ],
      providers: [GoogleAuthService],
    }).compile();

    return module.get(GoogleAuthService);
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

/** The audience the service demands of a token, captured from the library call. */
async function audienceDemandedBy(service: GoogleAuthService): Promise<unknown> {
  const verify = vi
    .spyOn(OAuth2Client.prototype, 'verifyIdToken')
    // Rejecting keeps the test off the network; the argument is what is under test.
    .mockRejectedValue(new Error('stubbed'));

  await service.verify('any-token').catch(() => undefined);

  return verify.mock.calls[0]?.[0]?.audience;
}

describe('GoogleAuthService', () => {
  /*
   * The reported failure, at the layer that reported it.
   *
   * A production host provisioned from the template passed GOOGLE_CLIENT_ID through as a
   * present, empty string, so every sign-in got a 503 carrying GOOGLE_NOT_CONFIGURED --
   * while the web bundle, built with the id, showed the button that produced the attempt.
   */
  it('is configured when the environment leaves the client id blank', async () => {
    expect((await serviceFor({ GOOGLE_CLIENT_ID: '' })).isConfigured).toBe(true);
  });

  it('is configured when the environment omits the client id entirely', async () => {
    expect((await serviceFor({ GOOGLE_CLIENT_ID: undefined })).isConfigured).toBe(true);
  });

  it('rejects a bad token rather than reporting itself unconfigured', async () => {
    const service = await serviceFor({ GOOGLE_CLIENT_ID: '' });

    // Failing verification, not configuration, is the whole distinction:
    // INVALID_GOOGLE_TOKEN means the request got as far as Google's checks.
    await expect(service.verify('not-a-real-google-identity-token')).rejects.toMatchObject({
      response: { code: AuthErrorCode.INVALID_GOOGLE_TOKEN },
    });
  });

  /*
   * The audience check is the one that matters -- without it a token minted for any other
   * application would be accepted here -- so what the service demands has to be the client
   * id the web bundle mints tokens for. A mismatch rejects every genuine sign-in.
   */
  it('demands the project client id when the environment configures none', async () => {
    const service = await serviceFor({ GOOGLE_CLIENT_ID: undefined });

    expect(await audienceDemandedBy(service)).toBe(DEFAULT_GOOGLE_CLIENT_ID);
  });

  it('demands a blank environment resolve to the project client id too', async () => {
    const service = await serviceFor({ GOOGLE_CLIENT_ID: '' });

    expect(await audienceDemandedBy(service)).toBe(DEFAULT_GOOGLE_CLIENT_ID);
  });

  it('demands a configured client id in preference to the default', async () => {
    const explicit = 'staging-project.apps.googleusercontent.com';
    const service = await serviceFor({ GOOGLE_CLIENT_ID: explicit });

    expect(await audienceDemandedBy(service)).toBe(explicit);
  });

  describe('GOOGLE_ALLOWED_DOMAINS (ENGINEERING H1)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });
    const withPayload = (payload: Record<string, unknown>) =>
      vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
        getPayload: () => ({ sub: 's1', email_verified: true, given_name: 'Ana', ...payload }),
      } as never);

    it('accepts a Workspace account on a listed domain', async () => {
      const service = await serviceFor({ GOOGLE_ALLOWED_DOMAINS: 'blinto.co' });
      withPayload({ email: 'Ana@Blinto.co', hd: 'blinto.co' });

      await expect(service.verify('t')).resolves.toMatchObject({ email: 'ana@blinto.co' });
    });

    it.each([
      ['a personal Gmail (no hd)', { email: 'ana@gmail.com' }],
      ['another Workspace domain', { email: 'ana@other.com', hd: 'other.com' }],
      ['an address off the hosted domain', { email: 'ana@gmail.com', hd: 'blinto.co' }],
    ])('refuses %s', async (_, payload) => {
      const service = await serviceFor({ GOOGLE_ALLOWED_DOMAINS: 'blinto.co' });
      withPayload(payload);

      await expect(service.verify('t')).rejects.toMatchObject({
        response: { code: AuthErrorCode.NOT_A_MEMBER },
      });
    });

    it('does not restrict when unset', async () => {
      const service = await serviceFor({ GOOGLE_ALLOWED_DOMAINS: undefined });
      withPayload({ email: 'ana@gmail.com' });

      await expect(service.verify('t')).resolves.toMatchObject({ email: 'ana@gmail.com' });
    });
  });
});
