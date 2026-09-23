import { describe, expect, it } from 'vitest';

import type { LeaveRequest } from '@/data/types';

import { filingSection, groupByFilingDay } from './leave-day-sections';

/** Mid-afternoon, so "yesterday at 11pm" is only sixteen hours ago and still yesterday. */
const NOW = new Date('2026-09-23T15:00:00');

function filedAt(appliedOn: string, id = appliedOn): LeaveRequest {
  return { id, appliedOn } as LeaveRequest;
}

describe('which day section a request was filed in', () => {
  it('names the three most recent days and lumps the rest together', () => {
    expect(filingSection('2026-09-23T09:00:00', NOW)).toBe('Today');
    expect(filingSection('2026-09-22T09:00:00', NOW)).toBe('Yesterday');
    expect(filingSection('2026-09-21T09:00:00', NOW)).toBe('2 days ago');
    expect(filingSection('2026-09-20T23:59:00', NOW)).toBe('Earlier');
  });

  it('reads calendar days, not elapsed hours', () => {
    /*
     * The whole reason this is not `hours / 24`. Something filed at 11pm last night is
     * sixteen hours old at three in the afternoon, and belongs under Yesterday; something
     * filed a minute after midnight this morning is fifteen hours old and belongs under
     * Today. Divided by elapsed time they would land in the same section.
     */
    expect(filingSection('2026-09-22T23:00:00', NOW)).toBe('Yesterday');
    expect(filingSection('2026-09-23T00:01:00', NOW)).toBe('Today');
  });

  it('treats a timestamp from the future as today', () => {
    // A clock running a little ahead somewhere. Older than everything is the one thing it
    // certainly is not.
    expect(filingSection('2026-09-24T09:00:00', NOW)).toBe('Today');
  });
});

describe('grouping a page of requests by the day they were filed', () => {
  it('keeps the order it was given and skips days with nothing in them', () => {
    const sections = groupByFilingDay(
      [
        filedAt('2026-09-23T11:00:00', 'a'),
        filedAt('2026-09-23T09:00:00', 'b'),
        // Nothing was filed on the 22nd, so Yesterday gets no heading at all.
        filedAt('2026-09-21T09:00:00', 'c'),
        filedAt('2026-08-30T09:00:00', 'd'),
      ],
      NOW,
    );

    expect(sections.map((section) => section.label)).toEqual(['Today', '2 days ago', 'Earlier']);
    expect(sections[0]?.requests.map((request) => request.id)).toEqual(['a', 'b']);
    expect(sections[2]?.requests).toHaveLength(1);
  });

  it('gathers every older day under one heading rather than one heading each', () => {
    const sections = groupByFilingDay(
      [filedAt('2026-09-01T09:00:00', 'a'), filedAt('2026-07-04T09:00:00', 'b')],
      NOW,
    );

    expect(sections).toHaveLength(1);
    expect(sections[0]?.label).toBe('Earlier');
  });

  it('has nothing to say about an empty page', () => {
    expect(groupByFilingDay([], NOW)).toEqual([]);
  });

  it('gives each day the window of filings it stands for, half-open', () => {
    /*
     * What each card's own export asks for. Half-open -- from inclusive, to exclusive -- so
     * exporting Today and then Yesterday produces two files with no request in both and none
     * missing from either: yesterday ends exactly where today begins.
     */
    const sections = groupByFilingDay(
      [
        filedAt('2026-09-23T09:00:00', 'a'),
        filedAt('2026-09-22T09:00:00', 'b'),
        filedAt('2026-09-21T09:00:00', 'c'),
        filedAt('2026-06-01T09:00:00', 'd'),
      ],
      NOW,
    );

    const midnight = (day: number) => new Date(`2026-09-${String(day)}T00:00:00`).toISOString();

    // Today runs from midnight with no end, which is also what catches a clock running fast.
    expect(sections[0]).toMatchObject({ filedFrom: midnight(23), filedTo: null });
    expect(sections[1]).toMatchObject({ filedFrom: midnight(22), filedTo: midnight(23) });
    expect(sections[2]).toMatchObject({ filedFrom: midnight(21), filedTo: midnight(22) });
    // Everything older than the three named days, with no beginning.
    expect(sections[3]).toMatchObject({ filedFrom: null, filedTo: midnight(21) });
  });

  it('gives each day a colour, quieter the older it is', () => {
    /*
     * The cards are otherwise identical, so the colour is the only thing telling one day's
     * heading from another's while scrolling. Today is the one that carries the brand blue;
     * everything past the three named days shares the quietest tone.
     */
    const sections = groupByFilingDay(
      [
        filedAt('2026-09-23T09:00:00', 'a'),
        filedAt('2026-09-22T09:00:00', 'b'),
        filedAt('2026-09-21T09:00:00', 'c'),
        filedAt('2026-06-01T09:00:00', 'd'),
      ],
      NOW,
    );

    expect(sections.map((section) => section.tone)).toEqual([
      'text-brand-700',
      'text-ink-900',
      'text-ink-600',
      'text-ink-400',
    ]);
  });
});
