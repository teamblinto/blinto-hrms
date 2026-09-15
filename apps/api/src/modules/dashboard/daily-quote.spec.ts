import { quoteIndexFor } from './daily-quote';

describe('the daily quotation', () => {
  it('gives the same answer every time for a date', () => {
    // The property the whole design rests on: no stored pick, so two servers answering the
    // same request in the same minute must agree without talking to each other.
    expect(quoteIndexFor('2026-09-15', 20)).toBe(quoteIndexFor('2026-09-15', 20));
  });

  it('moves on by one each day', () => {
    const first = quoteIndexFor('2026-09-15', 20);

    expect(quoteIndexFor('2026-09-16', 20)).toBe((first + 1) % 20);
    expect(quoteIndexFor('2026-09-17', 20)).toBe((first + 2) % 20);
  });

  it('wraps back to the start once the list is exhausted', () => {
    const first = quoteIndexFor('2026-09-15', 20);

    expect(quoteIndexFor('2026-10-05', 20)).toBe(first);
  });

  it('crosses a month and a year boundary without a jump', () => {
    expect(quoteIndexFor('2026-10-01', 20)).toBe((quoteIndexFor('2026-09-30', 20) + 1) % 20);
    expect(quoteIndexFor('2027-01-01', 20)).toBe((quoteIndexFor('2026-12-31', 20) + 1) % 20);
  });

  it('stays inside the list for any size', () => {
    for (const count of [1, 2, 7, 20, 365]) {
      for (const date of ['1970-01-01', '2026-09-15', '2099-12-31']) {
        const index = quoteIndexFor(date, count);

        expect(index).toBeGreaterThanOrEqual(0);
        expect(index).toBeLessThan(count);
      }
    }
  });

  it('answers -1 when there is nothing to choose from', () => {
    // A fresh database before the seed has run. The caller shows no banner rather than
    // reaching into an empty list.
    expect(quoteIndexFor('2026-09-15', 0)).toBe(-1);
  });
});
