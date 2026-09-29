import { lifecycleCondition, lifecycleOf } from './lifecycle';

describe('lifecycleOf', () => {
  const today = '2026-09-29';

  it('reads a span that starts after today as upcoming', () => {
    expect(lifecycleOf({ startDate: '2026-09-30', endDate: '2026-09-30' }, today)).toBe('UPCOMING');
    expect(lifecycleOf({ startDate: '2026-10-05', endDate: '2026-10-07' }, today)).toBe('UPCOMING');
  });

  it('reads today, and any span containing it, as current', () => {
    expect(lifecycleOf({ startDate: today, endDate: today }, today)).toBe('CURRENT');
    // Both edges are inclusive: the first day and the last day of a span are part of it.
    expect(lifecycleOf({ startDate: '2026-09-27', endDate: today }, today)).toBe('CURRENT');
    expect(lifecycleOf({ startDate: today, endDate: '2026-10-01' }, today)).toBe('CURRENT');
    expect(lifecycleOf({ startDate: '2026-09-01', endDate: '2026-10-31' }, today)).toBe('CURRENT');
  });

  it('reads a span that ended before today as past', () => {
    expect(lifecycleOf({ startDate: '2026-09-20', endDate: '2026-09-20' }, today)).toBe('PAST');
    expect(lifecycleOf({ startDate: '2026-09-20', endDate: '2026-09-28' }, today)).toBe('PAST');
  });

  it('turns over at the start of the next day and not before', () => {
    const span = { startDate: '2026-09-29', endDate: '2026-09-29' };

    expect(lifecycleOf(span, '2026-09-28')).toBe('UPCOMING');
    expect(lifecycleOf(span, '2026-09-29')).toBe('CURRENT');
    expect(lifecycleOf(span, '2026-09-30')).toBe('PAST');
  });
});

describe('lifecycleCondition', () => {
  const bounds = { start: 's', end: 'e' };

  it('writes each status as the same comparison lifecycleOf makes', () => {
    expect(lifecycleCondition(['UPCOMING'], bounds)).toBe('((s > :today))');
    expect(lifecycleCondition(['CURRENT'], bounds)).toBe('((s <= :today AND e >= :today))');
    expect(lifecycleCondition(['PAST'], bounds)).toBe('((e < :today))');
  });

  it('ORs several statuses, so a dashboard can ask for everything not over yet', () => {
    expect(lifecycleCondition(['CURRENT', 'UPCOMING'], bounds)).toBe(
      '((s <= :today AND e >= :today) OR (s > :today))',
    );
  });
});
