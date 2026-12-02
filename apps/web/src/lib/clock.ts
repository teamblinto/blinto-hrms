import type { IsoDate, Minutes } from '@repo/types';
import { useSyncExternalStore } from 'react';

/**
 * The org's wall clock (SPEC §6.5, `clock.js:2-22`). One shared one-second ticker; the time is
 * the browser clock corrected by the server's (`serverNow` at sign-in), read in the org timezone.
 * Hooks subscribe with a snapshot of the unit they need, so `useNowMinutes` re-renders once a
 * minute although the ticker runs every second.
 */
let skewMs = 0;
let parts: Intl.DateTimeFormat = makeFormat('Asia/Dhaka');

function makeFormat(zone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
}

/** Called by the session provider whenever a session arrives. */
export function setClockBase(orgTimezone: string, serverNow: string): void {
  parts = makeFormat(orgTimezone);
  skewMs = Date.parse(serverNow) - Date.now();
  emit();
}

interface Now {
  date: IsoDate;
  seconds: number;
}

/** The org-timezone date and seconds since midnight for an instant (exported for tests). */
export function orgNow(at: number = Date.now() + skewMs): Now {
  const p = Object.fromEntries(parts.formatToParts(at).map((x) => [x.type, x.value]));

  return {
    date: `${p.year}-${p.month}-${p.day}`,
    seconds: Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second),
  };
}

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  timer ??= setInterval(emit, 1000);

  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** Seconds since local midnight in the org timezone; ticks every second (the clock card). */
export function useNowSeconds(): number {
  return useSyncExternalStore(subscribe, () => orgNow().seconds);
}

/** Minutes since local midnight in the org timezone; re-renders when the minute changes. */
export function useNowMinutes(): Minutes {
  return useSyncExternalStore(subscribe, () => Math.floor(orgNow().seconds / 60));
}

/** Today's business date in the org timezone; re-renders at midnight. */
export function useToday(): IsoDate {
  return useSyncExternalStore(subscribe, () => orgNow().date);
}
