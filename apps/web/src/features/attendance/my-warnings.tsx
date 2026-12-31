import { isWarningOpen } from '@repo/domain';
import type { AttendanceWarning } from '@repo/types';
import type { ReactNode } from 'react';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Icon } from '@/design/icons';
import { Table } from '@/design/table';
import { useToast } from '@/design/toast-context';
import { errorText } from '@/lib/api-client';

import { useMyWarnings, useReadWarning } from './api';
import { lateText, monthName, WarningChip, WarningSteps, WarningTalk } from './warning-parts';

const needsMe = (w: AttendanceWarning): boolean => isWarningOpen(w.status) || !w.acknowledged;

function ReadButton({ w }: { w: AttendanceWarning }): React.JSX.Element {
  const read = useReadWarning();
  const toast = useToast();

  return (
    <Button
      cls="pri"
      disabled={read.isPending}
      onClick={() => {
        read.mutateAsync(w.id).then(
          () => {
            toast('Marked as read');
          },
          (cause: unknown) => {
            toast(errorText(cause));
          },
        );
      }}
    >
      I have read this
    </Button>
  );
}

/** Dashboard: the employee's own open warning (`warnNotice`, late.js). */
export function WarningNotice(): React.JSX.Element | null {
  const list = (useMyWarnings().data ?? []).filter(needsMe);
  const { href } = useDialog();
  if (!list.length) return null;
  const box = (
    w: AttendanceWarning,
    title: string,
    text: string,
    button: ReactNode,
    calm = false,
  ) => (
    <section key={w.id} className={`card wnote${calm ? ' calm' : ''}`}>
      <span className="tile">
        <Icon name="warning" />
      </span>
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      <div className="wnb">
        <Button href="/attendance">View details</Button>
        {button}
      </div>
    </section>
  );

  return (
    <>
      {list.map((w) => {
        const n = lateText(w);
        if (w.status === 'ISSUED')
          return box(
            w,
            'You have an attendance warning',
            `${n} Read it and respond before HR decides.`,
            <Button cls="pri" href={href('warnreply', { id: w.id })}>
              Respond
            </Button>,
          );
        if (w.status === 'EXPLAINED')
          return box(
            w,
            'Your response was sent to HR',
            `${n} HR decides next. The decision will show here.`,
            null,
            true,
          );
        const confirmed = w.status === 'CONFIRMED';
        return box(
          w,
          `HR ${confirmed ? 'confirmed' : 'withdrew'} your attendance warning`,
          (w.events.at(-1)?.text ?? '') || n,
          <ReadButton w={w} />,
          !confirmed,
        );
      })}
    </>
  );
}

/** My Attendance: warnings the employee still has to answer or read (`myWarnings`). */
export function OpenWarnings(): React.JSX.Element | null {
  const list = (useMyWarnings().data ?? []).filter(needsMe);
  const { href } = useDialog();
  if (!list.length) return null;

  return (
    <div className="grid">
      {list.map((w) => (
        <Card
          key={w.id}
          title={`Attendance warning, ${monthName(w.month)}`}
          right={<WarningChip w={w} />}
        >
          <div className="body wbody">
            <WarningSteps w={w} />
            <WarningTalk w={w} />
            {w.status === 'EXPLAINED' ? (
              <p className="small">Your response was sent. HR decides next.</p>
            ) : (
              <div className="actions-row">
                {w.status === 'ISSUED' ? (
                  <Button cls="pri" href={href('warnreply', { id: w.id })}>
                    Respond
                  </Button>
                ) : (
                  <ReadButton w={w} />
                )}
              </div>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}

/** My Attendance: warnings already closed and read (`pastWarnings`). */
export function PastWarnings(): React.JSX.Element | null {
  const list = (useMyWarnings().data ?? []).filter((w) => !needsMe(w));
  if (!list.length) return null;
  const text = (w: AttendanceWarning, ...kinds: string[]) =>
    w.events.find((e) => kinds.includes(e.kind) && e.text)?.text ?? 'None';

  return (
    <div className="grid">
      <Card title="Past warnings">
        <Table
          columns={[
            { label: 'Month' },
            { label: 'Late days' },
            { label: 'Your response', className: 'wrap' },
            { label: 'HR note', className: 'wrap' },
            { label: 'Result' },
          ]}
          rows={list.map((w) => ({
            key: w.id,
            cells: [
              <strong key="m">{monthName(w.month)}</strong>,
              w.lateDays,
              text(w, 'RESPONDED'),
              text(w, 'CONFIRMED', 'WITHDRAWN'),
              <WarningChip key="c" w={w} />,
            ],
          }))}
        />
      </Card>
    </div>
  );
}
