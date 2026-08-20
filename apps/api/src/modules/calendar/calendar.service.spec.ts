import { anniversaryIn, ordinal } from './calendar.service';

describe('work anniversaries', () => {
  it('falls on the same month and day in a later year', () => {
    expect(anniversaryIn('2023-06-12', 2026)).toBe('2026-06-12');
  });

  it('does not celebrate the year someone joined', () => {
    // The first anniversary is a year later, so the joining year itself has none.
    expect(anniversaryIn('2026-06-12', 2026)).toBeNull();
  });

  it('never reports an anniversary before the joining date', () => {
    expect(anniversaryIn('2026-06-12', 2025)).toBeNull();
  });

  it('skips 29 February in a common year rather than moving the date', () => {
    // Sliding it to the 28th or to 1 March would put an anniversary on a day that is not
    // the anniversary, so the entry is simply absent that year.
    expect(anniversaryIn('2024-02-29', 2025)).toBeNull();
    expect(anniversaryIn('2024-02-29', 2028)).toBe('2028-02-29');
  });

  it('handles a leap-year join in another leap year', () => {
    expect(anniversaryIn('2020-02-29', 2024)).toBe('2024-02-29');
  });
});

describe('ordinals', () => {
  it('uses the English suffixes', () => {
    expect([1, 2, 3, 4, 5].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '5th']);
  });

  it('treats the teens as exceptions', () => {
    // 11, 12, and 13 take "th" despite ending in 1, 2, and 3.
    expect([11, 12, 13].map(ordinal)).toEqual(['11th', '12th', '13th']);
  });

  it('resumes the pattern past twenty', () => {
    expect([21, 22, 23, 101, 111].map(ordinal)).toEqual([
      '21st',
      '22nd',
      '23rd',
      '101st',
      '111th',
    ]);
  });
});
