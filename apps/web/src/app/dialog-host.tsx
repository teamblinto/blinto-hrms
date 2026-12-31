import { type ComponentType, lazy, type LazyExoticComponent, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';

import { type DialogRouteProps, useDialog } from './dialog-url';

type DialogComponent = LazyExoticComponent<ComponentType<DialogRouteProps>>;

const review = lazy(() => import('@/features/attendance/review-correction-dialog'));
const decide = lazy(() => import('@/features/leave/decide-leave-dialog'));

/** `?d=` → dialog component (SPEC §6.1). Each dialog checks its own access. */
const DIALOGS: Partial<Record<string, DialogComponent>> = {
  broadcast: lazy(() => import('@/features/inbox/announcement-dialog')),
  details: lazy(() => import('@/features/calendar/event-details-dialog')),
  kind: lazy(() => import('@/features/calendar/kind-dialog')),
  event: lazy(() => import('@/features/calendar/event-dialog')),
  holidays: lazy(() => import('@/features/calendar/holidays-dialog')),
  correct: lazy(() => import('@/features/attendance/correction-dialog')),
  fixyes: review,
  fixno: review,
  warnnew: lazy(() => import('@/features/attendance/issue-warning-dialog')),
  warn: lazy(() => import('@/features/attendance/decide-warning-dialog')),
  warnreply: lazy(() => import('@/features/attendance/warning-response-dialog')),
  attexc: lazy(() => import('@/features/attendance/attendance-exception-dialog')),
  summary: lazy(() => import('@/features/leave/leave-summary-dialog')),
  policy: lazy(() => import('@/features/leave/leave-policy-dialog')),
  approve: decide,
  reject: decide,
  excuse: lazy(() => import('@/features/leave/excuse-dialog')),
  cat: lazy(() => import('@/features/leave/category-dialog')),
  catppl: lazy(() => import('@/features/leave/category-people-dialog')),
  ladj: lazy(() => import('@/features/leave/adjust-balance-dialog')),
  lassign: lazy(() => import('@/features/leave/assign-categories-dialog')),
  infocheck: lazy(() => import('@/features/onboarding/information-dialog')),
  again: lazy(() => import('@/features/onboarding/ask-again-dialog')),
  otodo: lazy(() => import('@/features/onboarding/task-view-dialog')),
  otask: lazy(() => import('@/features/onboarding/task-dialog')),
  tpl: lazy(() => import('@/features/onboarding/template-dialog')),
  hrlist: lazy(() => import('@/features/onboarding/hr-list-dialog')),
  hrpick: lazy(() => import('@/features/onboarding/hr-pick-dialog')),
  lead: lazy(() => import('@/features/people/lead-dialog')),
  dept: lazy(() => import('@/features/people/department-dialog')),
  dmem: lazy(() => import('@/features/people/department-members-dialog')),
  offboard: lazy(() => import('@/features/people/offboard-dialog')),
};

/** Renders the dialog named by `?d=`, so dialogs deep-link (app.js:42-43). */
export function DialogHost(): React.JSX.Element | null {
  const [params] = useSearchParams();
  const { close } = useDialog();
  const d = params.get('d') ?? '';
  const Component = DIALOGS[d];
  if (!Component) return null;

  return (
    <Suspense fallback={null}>
      <Component key={d} d={d} params={params} onClose={close} />
    </Suspense>
  );
}
