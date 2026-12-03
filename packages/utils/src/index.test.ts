import { describe, expect, it } from 'vitest';

import { joinUrl } from './index';

describe('joinUrl', () => {
  it('joins URLs without duplicate separators', () => {
    expect(joinUrl('https://example.com/', '/api/health')).toBe('https://example.com/api/health');
  });

  it('supports relative same-origin paths', () => {
    expect(joinUrl('', 'api/health')).toBe('/api/health');
  });
});
