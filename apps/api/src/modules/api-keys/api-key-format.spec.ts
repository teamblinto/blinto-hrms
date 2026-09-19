import { API_KEY_PREFIX } from '@repo/types';

import { displayPrefix, hashApiKey, looksLikeApiKey, mintApiKey } from './api-key-format';

describe('api-key-format', () => {
  it('mints a prefixed secret, a display prefix, and the hash the row keeps', () => {
    const minted = mintApiKey();

    expect(minted.secret.startsWith(API_KEY_PREFIX)).toBe(true);
    // 32 bytes of base64url is 43 characters, none of them padding.
    expect(minted.secret).toHaveLength(API_KEY_PREFIX.length + 43);
    expect(minted.secret).not.toContain('=');

    expect(minted.prefix).toBe(displayPrefix(minted.secret));
    expect(minted.secret.startsWith(minted.prefix)).toBe(true);
    // Recognisable, not reconstructable: most of the secret stays out of the prefix.
    expect(minted.prefix.length).toBeLessThan(minted.secret.length / 2);

    expect(minted.hash).toBe(hashApiKey(minted.secret));
    expect(minted.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never mints the same key twice', () => {
    const seen = new Set(Array.from({ length: 50 }, () => mintApiKey().secret));

    expect(seen.size).toBe(50);
  });

  it('tells a key from a JWT by its prefix alone', () => {
    expect(looksLikeApiKey(`${API_KEY_PREFIX}anything`)).toBe(true);
    expect(looksLikeApiKey('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig')).toBe(false);
    expect(looksLikeApiKey('')).toBe(false);
    // A near miss is not a key: the verifier for JWTs should be the one to reject it.
    expect(looksLikeApiKey('hrms_ak')).toBe(false);
  });

  it('hashes deterministically, so a presented key finds its row', () => {
    expect(hashApiKey('hrms_ak_abc')).toBe(hashApiKey('hrms_ak_abc'));
    expect(hashApiKey('hrms_ak_abc')).not.toBe(hashApiKey('hrms_ak_abd'));
  });
});
