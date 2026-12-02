import { fmt } from '@repo/domain';
import { useSearchParams } from 'react-router-dom';

import { type DialogRouteProps, useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';

import { useEvent } from './api';

/** "Event details" (screens.js:129-132). Opened from the calendar and from notifications. */
export default function EventDetailsDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const dialog = useDialog();
  const [query] = useSearchParams();
  const id = params.get('id');
  const { data: e } = useEvent(id);
  if (!id || !e) return null;

  const m = query.get('m');

  return (
    <Dialog
      title="Event details"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {e.canEdit ? (
            <Button cls="pri" href={dialog.href('event', { id: e.id, ...(m ? { m } : {}) })}>
              Edit event
            </Button>
          ) : null}
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <h3 style={{ fontSize: 16, fontWeight: 600 }}>{e.title}</h3>
        <dl className="kv">
          <div>
            <dt>Date</dt>
            <dd>
              {e.startDate === e.endDate
                ? fmt(e.startDate)
                : `${fmt(e.startDate)} to ${fmt(e.endDate)}`}
            </dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>{e.timeText}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>{e.placeText}</dd>
          </div>
          <div>
            <dt>Visible to</dt>
            <dd>{e.audienceText}</dd>
          </div>
        </dl>
        {e.description ? <p>{e.description}</p> : null}
      </div>
    </Dialog>
  );
}
