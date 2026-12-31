import type { FileRef, LeaveDraftInput } from '@repo/types';
import { useSyncExternalStore } from 'react';

import { onUserChange } from '@/lib/user-scope';

/** The apply form as typed, with its uploads (the prototype's `S.draft`). */
export interface LeaveFormSnapshot extends LeaveDraftInput {
  attachment: FileRef | null;
}

let snapshot: LeaveFormSnapshot | null = null;
let generation = 0;
const listeners = new Set<() => void>();

/**
 * Keeps what was typed while the Leave summary or Leave policy dialog is open, and while the
 * person moves between /leaves and /leaves/apply (app.js:88, 159). Cleared after Apply and when
 * the session changes.
 */
export const leaveFormStore = {
  get: (): LeaveFormSnapshot | null => snapshot,
  set: (next: LeaveFormSnapshot | null): void => {
    snapshot = next;
    for (const l of listeners) l();
  },
  /** Empties the form after Apply; the page remounts it (`generation` changes). */
  clear: (): void => {
    generation += 1;
    leaveFormStore.set(null);
  },
  generation: (): number => generation,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export const useLeaveFormSnapshot = (): LeaveFormSnapshot | null =>
  useSyncExternalStore(leaveFormStore.subscribe, leaveFormStore.get);

export const useLeaveFormGeneration = (): number =>
  useSyncExternalStore(leaveFormStore.subscribe, leaveFormStore.generation);

/** The detail page's "Add a note" text, pre-filled into the approve/reject dialogs (`S.note`). */
let decisionNote = '';
export const decisionNoteStore = {
  get: (): string => decisionNote,
  set: (text: string): void => {
    decisionNote = text;
  },
};

/** The request whose handover the line manager ticked (`S.hand`). */
let handoverFor = '';
export const handoverStore = {
  get: (): string => handoverFor,
  set: (requestId: string): void => {
    handoverFor = requestId;
  },
};

onUserChange(() => {
  leaveFormStore.clear();
  decisionNote = '';
  handoverFor = '';
});
