import { type ComponentType, lazy, type LazyExoticComponent, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';

import { type DialogRouteProps, useDialog } from './dialog-url';

type DialogComponent = LazyExoticComponent<ComponentType<DialogRouteProps>>;

const review = lazy(() => import('@/features/attendance/review-correction-dialog'));
const decide = lazy(() => import('@/features/leave/decide-leave-dialog'));

/** `?d=` → dialog component (SPEC §6.1). Each dialog checks its own access. */
const DIALOGS: Partial<Record<string, DialogComponent>> = {
  find: lazy(() => import('@/features/search/search-dialog')),
  notes: lazy(() => import('@/features/notifications/notifications-dialog')),
  details: lazy(() => import('@/features/calendar/event-details-dialog')),
  kind: lazy(() => import('@/features/calendar/kind-dialog')),
  event: lazy(() => import('@/features/calendar/event-dialog')),
  holidays: lazy(() => import('@/features/calendar/holidays-dialog')),
  correct: lazy(() => import('@/features/attendance/correction-dialog')),
  fixyes: review,
  fixno: review,
  attexc: lazy(() => import('@/features/attendance/attendance-exception-dialog')),
  summary: lazy(() => import('@/features/leave/leave-summary-dialog')),
  policy: lazy(() => import('@/features/leave/leave-policy-dialog')),
  approve: decide,
  reject: decide,
  excuse: lazy(() => import('@/features/leave/excuse-dialog')),
  lead: lazy(() => import('@/features/people/lead-dialog')),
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
