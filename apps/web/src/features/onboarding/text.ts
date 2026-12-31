import type { InformationState, OnboardingBoard, OnboardingTask } from '@repo/types';

/** Groups of tasks by when they are due, counted from the joining day (`PHASES`). */
export const PHASES = ['Day 1', 'First week', 'First month', 'Later'] as const;
/** Days after joining → the group it falls in (template page). */
export const phaseOfDays = (days: number): number =>
  days <= 0 ? 0 : days <= 7 ? 1 : days <= 30 ? 2 : 3;
/** `HR_WHEN` (hrlist.js). */
export const HR_WHEN = ['Before they start', 'First day', 'First week'] as const;

export const isDone = (t: OnboardingTask): boolean => t.state === 'DONE';
/** The items that keep the HRMS locked (`steps`, sop.js): every one, except the free ones. */
export const stepsOf = (b: OnboardingBoard): OnboardingTask[] => b.tasks.filter((t) => !t.free);
export const onlyRead = (list: readonly OnboardingTask[]): boolean =>
  list.every((t) => t.kind === 'READ');
export const isFull = (b: OnboardingBoard): boolean => b.tasks.length > 0 && b.done === b.total;
export const infoDone = (i: InformationState): boolean => i.status === 'DONE';
export const infoLate = (b: OnboardingBoard, today: string): boolean =>
  b.information.status === 'MISSING' && b.startsOn < today;

export type TaskView = '' | 'pend' | 'done' | 'over';

/** The tasks of one view, open ones first, then by due date (`shown`). */
export const tasksIn = (b: OnboardingBoard, view: TaskView): OnboardingTask[] =>
  b.tasks
    .filter((t) =>
      view === 'pend'
        ? !isDone(t)
        : view === 'done'
          ? isDone(t)
          : view === 'over'
            ? t.state === 'OVERDUE'
            : true,
    )
    .sort((a, c) => Number(isDone(a)) - Number(isDone(c)) || a.dueOn.localeCompare(c.dueOn));

/** Does the information row belong to the view (`infoShown`)? */
export const infoIn = (b: OnboardingBoard, view: TaskView, today: string): boolean =>
  view === 'pend'
    ? !infoDone(b.information)
    : view === 'done'
      ? infoDone(b.information)
      : view === 'over'
        ? infoLate(b, today)
        : true;
