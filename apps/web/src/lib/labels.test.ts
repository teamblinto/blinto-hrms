import { describe, expect, it } from 'vitest';

import { humanizeEnum, isEnumToken } from './labels';

describe('humanizeEnum', () => {
  it('renders a single word in sentence case', () => {
    expect(humanizeEnum('LEAVE')).toBe('Leave');
    expect(humanizeEnum('APPROVED')).toBe('Approved');
  });

  it('splits an underscored value into words, capitalising only the first', () => {
    // Sentence case, not Title Case: interface text is not a headline, and capitalising
    // every word makes a status column look shouty.
    expect(humanizeEnum('ON_TIME')).toBe('On time');
    expect(humanizeEnum('SIGNUP_REQUESTED')).toBe('Signup requested');
  });

  it('keeps an acronym intact', () => {
    expect(humanizeEnum('HR')).toBe('HR');
  });

  it('reads a value the letters alone would not explain', () => {
    // `BUFFER` is the grace period after the shift start. Transliterating it tells an
    // employee nothing about what it meant for them.
    expect(humanizeEnum('BUFFER')).toBe('Within grace');
  });

  it('degrades readably for a value it has never seen', () => {
    // The point of the fallback: a status the server adds later is legible without a
    // front-end change, so nothing ever renders as raw SCREAMING_SNAKE_CASE.
    expect(humanizeEnum('SOMETHING_BRAND_NEW')).toBe('Something brand new');
  });
});

describe('isEnumToken', () => {
  it('recognises a bare status', () => {
    for (const value of ['LATE', 'ON_TIME', 'APPROVED']) {
      expect(isEnumToken(value)).toBe(true);
    }
  });

  it('rejects anything that is prose or an identifier', () => {
    // These are the real values that share the notification `body` field with statuses. If
    // any were treated as a status it would render as a coloured pill reading "Blt-0004".
    for (const value of ['BLT-0004', '27 Aug', 'Clocked in at 09:08', 'ada@blinto.co', '']) {
      expect(isEnumToken(value)).toBe(false);
    }
  });
});
