import { range, typeLabel, wd } from '@repo/domain';
import { UNPAID_LEAVE, UNPAID_LEAVE_NAME } from '@repo/types';
import { useNavigate, useLocation, Link } from 'react-router-dom';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Chip } from '@/design/chip';
import { Dialog } from '@/design/dialog';
import { FileLink } from '@/design/file-viewer';
import { useToast } from '@/design/toast-context';
import { ApiError } from '@/lib/api-client';

import { useLeaveOverview, useLeavePreview, useSubmitLeave } from './api';
import { leaveFormStore, useLeaveFormSnapshot } from './form-store';

const PART = { FULL: 'Full day', AM: 'First half', PM: 'Second half' } as const;

/** Leave summary (leave.js:146-153); Apply sends the request (app.js:79). */
export default function LeaveSummaryDialog({
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const d = useLeaveFormSnapshot();
  const toast = useToast();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const submit = useSubmitLeave();
  const ready = !!(d?.type && d.from && d.to);
  const preview = useLeavePreview(
    {
      type: d?.type ?? null,
      half: d?.half ?? null,
      from: d?.from ?? null,
      to: d?.to ?? null,
      urgency: d?.urgency ?? 'REGULAR',
      hasAttachment: !!d?.attachment,
    },
    ready,
  );
  const types = useLeaveOverview('me').data?.types;
  const s = preview.data?.summary;
  if (!d?.type || !d.from || !d.to || !s || !types) return null;
  const { type, from, to } = d;
  const name =
    type === UNPAID_LEAVE ? UNPAID_LEAVE_NAME : (types.find((t) => t.type === type)?.name ?? type);
  const days = s.breakdown;
  const edit = (
    <Link className="link" to={pathname}>
      Edit
    </Link>
  );

  const apply = async () => {
    try {
      const res = await submit.mutateAsync({ ...d, type, from, to });
      leaveFormStore.clear();
      void navigate('/leaves');
      toast(`Request sent to ${res.sentTo}`);
    } catch (cause) {
      toast(cause instanceof ApiError ? cause.message : String(cause));
      onClose();
    }
  };

  return (
    <Dialog
      title="Leave summary"
      wide
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button href={pathname}>Back and edit</Button>
          <Button cls="pri" disabled={submit.isPending} onClick={() => void apply()}>
            Apply
          </Button>
        </>
      }
    >
      <div className="stack sum">
        <div className="sumtop">
          <div>
            <b>{typeLabel(name)}</b>
            <span>
              {range({ from, to, half: d.half })}
              {d.urgency === 'EMERGENCY'
                ? ', emergency'
                : d.urgency === 'SICKNESS'
                  ? ', sickness'
                  : ''}
            </span>
          </div>
          <div>
            <b>{s.days}</b>
            <span>{s.days > 1 ? 'days' : 'day'} in total</span>
          </div>
        </div>
        <section>
          <h3>Days breakdown</h3>
          <ul>
            {days.slice(0, 12).map((x) => (
              <li key={x.date}>
                <span>{wd(x.date)}</span>
                <Chip kind="neutral">{PART[x.part]}</Chip>
              </li>
            ))}
            {days.length > 12 ? (
              <li>
                <span>{days.length - 12} more working days</span>
              </li>
            ) : null}
          </ul>
          <p className="small">{s.notCounted || 'All selected days are working days.'}</p>
        </section>
        <section>
          <h3>Reason {edit}</h3>
          <p>{d.reason}</p>
        </section>
        {d.handover ? (
          <section>
            <h3>Handover {edit}</h3>
            <p>{d.handover}</p>
          </section>
        ) : null}
        {d.attachment ? (
          <section>
            <h3>Attachment {edit}</h3>
            <p>
              {d.attachment.name} <FileLink file={d.attachment} />
            </p>
          </section>
        ) : null}
        {s.checks.length ? (
          <div className="calls">
            {s.checks.map((c) => (
              <Call key={c.text} kind={c.kind}>
                {c.text}
              </Call>
            ))}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
