import { dayLabel, fmt, period, Period, typeLabel } from '@repo/domain';
import type { ApprovalStep, AttendanceDay, LeaveRequestDetail } from '@repo/types';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { useDialog } from '@/app/dialog-url';
import { useOwnActions } from '@/app/shell-context';
import { Avatar } from '@/design/avatar';
import { Breadcrumb } from '@/design/breadcrumb';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Card } from '@/design/card';
import { Chip } from '@/design/chip';
import { useToast } from '@/design/toast-context';
import { useSession } from '@/features/auth';
import { errorText, fileUrl } from '@/lib/api-client';

import { useLeaveRequest, useRequestAction } from './api';
import { decisionNoteStore } from './form-store';
import { LeaveCalendar } from './leave-calendar';
import { ReasonChip, StatusChip } from './parts';

const DAY_LABEL: Record<AttendanceDay['result'], string> = {
  ON_TIME: 'On time',
  GRACE: 'Grace time',
  LATE_ALLOWANCE: 'Late, allowance used',
  LATE_REVIEW: 'Late, HR review',
  LATE: 'Late',
  ON_LEAVE: 'On leave',
  HALF_DAY_LEAVE: 'Half day leave',
  EXCEPTION: 'Exception',
  NOT_CLOCKED_IN: 'Not clocked in',
  NOT_EMPLOYED: 'Not employed yet',
};

/** `by(x, role, label, cls)` (leave.js:112): one approval step. */
function By({ step, fin }: { step: ApprovalStep; fin: string }): React.JSX.Element {
  return (
    <div className="byc">
      {step.person ? (
        <Avatar person={step.person} />
      ) : (
        <span className="av">{step.placeholder}</span>
      )}
      <b>{step.person?.fullName ?? `${fin} approver`}</b>
      <small>{step.role}</small>
      <Chip kind={step.chipKind}>{step.chip}</Chip>
    </div>
  );
}

function Availability({ r }: { r: LeaveRequestDetail }): React.JSX.Element {
  const { user } = useSession();
  const a = r.availability;
  const chip = {
    ON_LEAVE: ['On leave', 'bad'],
    PENDING: ['Leave pending', 'warn'],
    AVAILABLE: ['Available', 'ok'],
  } as const;

  return (
    <>
      {a.short ? null : (
        <>
          <h3>{a.title}</h3>
          {a.summary ? <Call kind={a.summary.kind}>{a.summary.text}</Call> : null}
        </>
      )}
      {a.rows.length && !a.short ? (
        <ul className="avail">
          {a.rows.map((x) => (
            <li key={x.person.id}>
              <Avatar person={x.person} />
              <div>
                <b>
                  {x.person.fullName}
                  {x.person.id === user.id ? ' (you)' : ''}
                </b>
                <small>{x.detail}</small>
              </div>
              <Chip kind={chip[x.state][1]}>{chip[x.state][0]}</Chip>
            </li>
          ))}
        </ul>
      ) : null}
      <details className="astable availcal">
        <summary>Show team leave calendar</summary>
        <LeaveCalendar
          title={`${r.person.departmentName ?? ''} team leave calendar`}
          month={r.from.slice(0, 7)}
          focus={r.id}
        />
      </details>
    </>
  );
}

/** Decision area: note + Reject/Approve, or who decides (leave.js:123-124). */
function Decision({ r }: { r: LeaveRequestDetail }): React.JSX.Element | null {
  const { href } = useDialog();
  const [note, setNote] = useState(decisionNoteStore.get());
  if (r.status !== 'PENDING_MANAGER' && r.status !== 'PENDING_FINAL') return null;
  if (!r.canDecide) return r.decisionInfo ? <Call kind="info">{r.decisionInfo}</Call> : null;

  return (
    <>
      <div className="field">
        <label htmlFor="hrnote">
          Add a note <em>(optional)</em>
        </label>
        <textarea
          className="inp"
          id="hrnote"
          placeholder="Add context for the employee"
          value={note}
          onChange={(e) => {
            setNote(e.currentTarget.value);
            decisionNoteStore.set(e.currentTarget.value);
          }}
        />
      </div>
      <div className="two">
        <Button icon="close" href={href('reject')}>
          Reject request
        </Button>
        <Button cls="pri" icon="check" href={href('approve')}>
          Approve request
        </Button>
      </div>
    </>
  );
}

function Review({ r }: { r: LeaveRequestDetail }): React.JSX.Element | null {
  const toast = useToast();
  const keep = useRequestAction('keep');
  const reopen = useRequestAction('reopen');
  if (r.status !== 'REJECTED' || r.reviewState !== 'REQUESTED') return null;

  return (
    <>
      <Call kind="info">The employee asked for a review of this decision.</Call>
      {r.canKeepOrReopen ? (
        <div className="two">
          <Button
            onClick={() => {
              keep.mutateAsync(r.id).then(
                () => {
                  toast('Decision kept, review closed');
                },
                (cause: unknown) => {
                  toast(errorText(cause));
                },
              );
            }}
          >
            Keep rejected
          </Button>
          <Button
            cls="pri"
            onClick={() => {
              reopen.mutateAsync(r.id).then(
                () => {
                  toast('Request reopened for a decision');
                },
                (cause: unknown) => {
                  toast(errorText(cause));
                },
              );
            }}
          >
            Reopen request
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** Leave request details (leave.js:110-126). */
export default function LeaveRequestPage(): React.JSX.Element {
  const { requestId = '' } = useParams();
  const q = useLeaveRequest(requestId);
  useOwnActions(!!q.data?.canDecide);
  const r = q.data;

  if (q.isError)
    return (
      <div className="card empty">
        <b>Request not found</b>
        <p>
          <Link to="/team">Back to team leave requests</Link>
        </p>
      </div>
    );
  if (!r) return <></>;
  const p = r.person;
  const trial = p.employmentType === 'FULL_TIME' ? null : p.employmentType;
  const day = r.personToday;
  const decision = r.approvals.byManager ? r.managerNote : r.finalNote;

  return (
    <>
      <Breadcrumb items={[{ label: 'Leave', to: '/team' }]} current="Details" />
      <div className="head">
        <h1>Leave request details</h1>
        <div className="right">
          <StatusChip status={r.status} text={r.statusText} />
        </div>
      </div>
      <section className="card pcard">
        <Avatar person={p} size="lg" />
        <div>
          <b>{p.fullName}</b>
          <p>{p.jobTitle}</p>
          <span className="pair">
            <Chip kind={day.clockIn !== null ? 'ok' : 'neutral'}>
              {day.clockIn !== null ? 'Clocked in' : DAY_LABEL[day.result]}
            </Chip>
            <Chip kind="neutral">{p.departmentName}</Chip>
            {trial ? (
              <Chip kind="info">{Period(trial) === 'Internship' ? 'Intern' : 'Probation'}</Chip>
            ) : null}
          </span>
        </div>
        <dl>
          {trial && p.trialEndsOn ? (
            <>
              <dt>{Period(trial)} ends</dt>
              <dd>{fmt(p.trialEndsOn)}</dd>
            </>
          ) : null}
          <dt>Employee ID</dt>
          <dd>{p.employeeCode}</dd>
        </dl>
      </section>
      <div className="grid g-det">
        <div className="stack">
          <section className="card body det">
            <h2>Current leave request</h2>
            <dl className="bar3">
              <div>
                <dt>Leave type</dt>
                <dd>
                  {typeLabel(r.type)}
                  <ReasonChip urgency={r.urgency} />
                </dd>
              </div>
              <div>
                <dt>From</dt>
                <dd>{fmt(r.from)}</dd>
              </div>
              <div>
                <dt>To</dt>
                <dd>{fmt(r.to)}</dd>
              </div>
              <div>
                <dt>Duration</dt>
                <dd>
                  {dayLabel(r.days)}
                  {r.half ? `, ${r.half}` : ''}
                </dd>
              </div>
              {r.attachment ? (
                <div>
                  <dt>Attachment</dt>
                  <dd>
                    <a className="link" href={fileUrl(r.attachment.id)}>
                      {r.attachment.name}
                    </a>
                  </dd>
                </div>
              ) : null}
              {r.certificate ? (
                <div>
                  <dt>Medical certificate</dt>
                  <dd>
                    <a className="link" href={fileUrl(r.certificate.id)}>
                      {r.certificate.name}
                    </a>
                  </dd>
                </div>
              ) : null}
            </dl>
            {r.notCounted ? <p className="small">{r.notCounted}</p> : null}
            <h3>Reason</h3>
            <p className="quote">{r.reason}</p>
            {r.handover ? (
              <>
                <h3>Handover</h3>
                <p className="quote">{r.handover}</p>
              </>
            ) : null}
            <h3>Policy checks</h3>
            <div className="calls">
              {r.checks.length ? (
                r.checks.map((c) => (
                  <Call key={c.text} kind={c.kind}>
                    {c.text}
                  </Call>
                ))
              ) : (
                <Call kind="ok">Notice, balance and team coverage are within policy.</Call>
              )}
            </div>
            <Availability r={r} />
            {r.approvals.auto ? (
              <>
                <h3>Approval</h3>
                <Call kind="ok">{r.approvals.autoText}</Call>
              </>
            ) : (
              <>
                <h3>Approval by</h3>
                <div className="bys">
                  {r.approvals.manager ? (
                    <By step={r.approvals.manager} fin={r.finalByLabel} />
                  ) : null}
                  <By step={r.approvals.final} fin={r.finalByLabel} />
                </div>
              </>
            )}
            {r.approvals.managerNoteLine ? (
              <p className="small">{r.approvals.managerNoteLine}</p>
            ) : null}
            {decision ? (
              <>
                <h3>{r.approvals.byManager ? 'Line manager note' : 'Approver note'}</h3>
                <p className="quote">{decision}</p>
              </>
            ) : null}
            <Review r={r} />
            <Decision r={r} />
          </section>
        </div>
        <Card title="Leave summary">
          <div className="body sumlist">
            {r.balances.map((x) => (
              <div key={x.type}>
                <span>{typeLabel(x.type)} left</span>
                <p>
                  <b>{x.left}</b>/{x.total} <Chip kind="neutral">{`Used ${String(x.used)}`}</Chip>
                </p>
              </div>
            ))}
            {trial ? (
              <p className="small">
                Paid days for the whole {period(trial)} period. No annual or sick balance yet.
              </p>
            ) : null}
          </div>
        </Card>
      </div>
    </>
  );
}
