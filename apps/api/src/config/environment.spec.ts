import { describe, expect, it } from 'vitest';

import { DEFAULT_GOOGLE_CLIENT_ID, EXAMPLE_JWT_SECRET, validateEnvironment } from './environment';

/**
 * A configuration object carrying everything the schema insists on, so each test can vary
 * only the one key it is about.
 */
function base(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    NODE_ENV: 'test',
    JWT_ACCESS_SECRET: 'a-secret-value-that-is-at-least-32-chars',
    ...overrides,
  };
}

describe('GOOGLE_CLIENT_ID', () => {
  /*
   * The regression this block exists for.
   *
   * The client id used to reach the API only through files on the deployment host, and the
   * pipeline can write none of them: the stack directory is root-owned so the CI key may
   * move image pointers and nothing else. A host provisioned from the template therefore
   * ran with a blank value and every Google sign-in answered "not configured on this
   * server", so the working value has to travel in the image -- which CI does ship.
   *
   * Each case asserts the resolved value is non-empty as well as equal to the constant:
   * comparing two `undefined`s would pass against the very bug being covered.
   */
  it('falls back to the project client id when the key is absent', () => {
    const { GOOGLE_CLIENT_ID } = validateEnvironment(base());

    expect(GOOGLE_CLIENT_ID).toBeTruthy();
    expect(GOOGLE_CLIENT_ID).toBe(DEFAULT_GOOGLE_CLIENT_ID);
  });

  it('falls back to the project client id when the value is blank', () => {
    // A plain `.default()` would not cover this: zod defaults fire for `undefined` only,
    // and compose passes an empty `.env` key through as a present, empty string.
    const { GOOGLE_CLIENT_ID } = validateEnvironment(base({ GOOGLE_CLIENT_ID: '' }));

    expect(GOOGLE_CLIENT_ID).toBeTruthy();
    expect(GOOGLE_CLIENT_ID).toBe(DEFAULT_GOOGLE_CLIENT_ID);
  });

  it('falls back to the project client id when the value is only whitespace', () => {
    const { GOOGLE_CLIENT_ID } = validateEnvironment(base({ GOOGLE_CLIENT_ID: '   ' }));

    expect(GOOGLE_CLIENT_ID).toBeTruthy();
    expect(GOOGLE_CLIENT_ID).toBe(DEFAULT_GOOGLE_CLIENT_ID);
  });

  it('lets a configured value win, so another Google project can be pointed at', () => {
    const explicit = 'someone-elses-id.apps.googleusercontent.com';

    expect(validateEnvironment(base({ GOOGLE_CLIENT_ID: explicit })).GOOGLE_CLIENT_ID).toBe(
      explicit,
    );
  });

  it('trims a value pasted with surrounding whitespace', () => {
    expect(
      validateEnvironment(base({ GOOGLE_CLIENT_ID: '  padded.apps.googleusercontent.com  ' }))
        .GOOGLE_CLIENT_ID,
    ).toBe('padded.apps.googleusercontent.com');
  });

  it('defaults to a well-formed client id, since the web bundle uses the same one', () => {
    expect(DEFAULT_GOOGLE_CLIENT_ID).toMatch(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);
  });
});

describe('production guards', () => {
  // Unchanged behaviour, covered here because the edit above sits beside it.
  it('refuses the example signing secret in production', () => {
    expect(() =>
      validateEnvironment(base({ NODE_ENV: 'production', JWT_ACCESS_SECRET: EXAMPLE_JWT_SECRET })),
    ).toThrow(/example secret/);
  });

  it('refuses schema synchronisation in production', () => {
    expect(() =>
      validateEnvironment(base({ NODE_ENV: 'production', DB_SYNCHRONIZE: 'true' })),
    ).toThrow(/DB_SYNCHRONIZE/);
  });
});
