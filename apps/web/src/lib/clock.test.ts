import { describe, expect, it } from 'vitest';

import { orgNow, setClockBase } from './clock';

describe('the org clock', () => {
  it('reads the date and time in the org timezone, not the browser one', () => {
    setClockBase('Asia/Dhaka', new Date().toISOString());
    // 2026-12-02 20:30 UTC is 2026-12-03 02:30 in Dhaka (UTC+6).
    expect(orgNow(Date.parse('2026-12-02T20:30:15Z'))).toEqual({
      date: '2026-12-03',
      seconds: 2 * 3600 + 30 * 60 + 15,
    });
  });
});
