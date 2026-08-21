import calendarIcon from '@/assets/icons/calendar.svg';
import usersIcon from '@/assets/icons/users.svg';
import videoIcon from '@/assets/icons/video.svg';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Modal } from '@/components/ui/modal';
import type { CalendarEvent } from '@/data/types';
import { formatLongDate } from '@/lib/format';

export interface EventDetailsDialogProps {
  event: CalendarEvent | null;
  onClose: () => void;
  onEdit?: (event: CalendarEvent) => void;
}

export function EventDetailsDialog({
  event,
  onClose,
  onEdit,
}: EventDetailsDialogProps): React.JSX.Element | null {
  if (!event) return null;

  const timeRange =
    event.startTime && event.endTime ? `${event.startTime} - ${event.endTime}` : undefined;
  // A span reads as a range; a single day reads as one date, which is what the design shows.
  const dateLabel =
    event.endDate && event.endDate !== event.date
      ? `${formatLongDate(event.date)} – ${formatLongDate(event.endDate)}`
      : formatLongDate(event.date);

  return (
    <Modal
      open
      onClose={onClose}
      title="Event Details"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {onEdit ? <Button onClick={() => onEdit(event)}>Edit Event</Button> : null}
        </>
      }
    >
      <h3 className="font-display text-2xl font-bold text-ink-800">{event.title}</h3>

      <dl className="mt-4 flex flex-col gap-4">
        <DetailRow icon={calendarIcon} term={dateLabel} detail={timeRange} />
        {event.location ? (
          <DetailRow icon={videoIcon} term="Location/Link" detail={event.location} />
        ) : null}
        {event.visibility ? (
          <DetailRow icon={usersIcon} term="Visibility" detail={event.visibility} />
        ) : null}
      </dl>

      {event.description ? (
        <div className="mt-6">
          <h4 className="text-base font-semibold text-ink-800">Description</h4>
          <p className="mt-1 text-base leading-relaxed text-ink-700">{event.description}</p>
        </div>
      ) : null}
    </Modal>
  );
}

function DetailRow({
  detail,
  icon,
  term,
}: {
  detail?: string;
  icon: string;
  term: string;
}): React.JSX.Element {
  return (
    <div className="flex gap-3">
      <Icon src={icon} size={16} className="mt-1" />
      <div>
        <dt className="text-base text-ink-800">{term}</dt>
        {detail ? <dd className="text-base text-ink-700">{detail}</dd> : null}
      </div>
    </div>
  );
}
