import { clock, dayLabel, fmt, WARNING_CHIP } from '@repo/domain';
import type { AttendanceWarning, WarningEventKind } from '@repo/types';

import { Chip } from '@/design/chip';
import { Icon } from '@/design/icons';

/** "November 2026". */
export const monthName = (month: string): string =>
  fmt(`${month}-01`, { month: 'long', year: 'numeric' });

const EVENT_TEXT: Record<WarningEventKind, string> = {
  ISSUED: 'Warning issued',
  RESPONDED: 'Employee responded',
  CONFIRMED: 'Warning confirmed',
  WITHDRAWN: 'Warning withdrawn',
  READ: 'Read by employee',
};

/** `warnChip(w)` (late.js). */
export const WarningChip = ({ w }: { w: AttendanceWarning }): React.JSX.Element => (
  <Chip kind={WARNING_CHIP[w.status].kind}>{WARNING_CHIP[w.status].text}</Chip>
);

/** Four steps, so everyone can see where a warning is (`warnSteps`, late.js). */
export function WarningSteps({ w }: { w: AttendanceWarning }): React.JSX.Element {
  const at = (...kinds: WarningEventKind[]) => w.events.find((e) => kinds.includes(e.kind));
  const issued = at('ISSUED');
  const answer = at('RESPONDED');
  const decision = at('CONFIRMED', 'WITHDRAWN');
  const read = at('READ');
  const who = (e: AttendanceWarning['events'][number]) => `${e.byName}, ${fmt(e.on)}`;
  const steps: [title: string, text: string, state: 'done' | 'now' | 'skip' | ''][] = [
    ['Issued', issued ? who(issued) : '', 'done'],
    [
      'Employee responds',
      answer ? who(answer) : decision ? 'No response sent' : 'Waiting',
      answer ? 'done' : decision ? 'skip' : 'now',
    ],
    [
      decision ? `HR ${decision.kind === 'CONFIRMED' ? 'confirmed' : 'withdrawn'}` : 'HR decides',
      decision ? who(decision) : 'Waiting',
      decision ? 'done' : answer ? 'now' : '',
    ],
    [
      'Read by employee',
      read ? fmt(read.on) : decision ? 'Waiting' : 'Not yet',
      read ? 'done' : decision ? 'now' : '',
    ],
  ];

  return (
    <ol className="wsteps">
      {steps.map(([title, text, state]) => (
        <li key={title} className={state}>
          <i>{state === 'done' ? <Icon name="check" size={12} /> : null}</i>
          <span>
            <b>{title}</b>
            <small>{text}</small>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What each side wrote (`warnTalk`, late.js). */
export const WarningTalk = ({ w }: { w: AttendanceWarning }): React.JSX.Element => (
  <ul className="wlog">
    {w.events
      .filter((e) => e.text)
      .map((e) => (
        <li key={e.kind}>
          <b>{e.byName}</b>
          <small>
            {EVENT_TEXT[e.kind]}, {fmt(e.on)}
          </small>
          <p>{e.text}</p>
        </li>
      ))}
  </ul>
);

/** The late days as chips: "Nov 9, 9:10 AM". */
export const LateDayChips = ({ days }: { days: AttendanceWarning['days'] }): React.JSX.Element => (
  <p className="chips">
    {days.map((d) => (
      <Chip key={d.date} kind="neutral">
        {`${fmt(d.date, { month: 'short', day: 'numeric' })}${d.clockIn === null ? '' : `, ${clock(d.clockIn)}`}`}
      </Chip>
    ))}
  </p>
);

/** "5 days late in November 2026." */
export const lateText = (w: AttendanceWarning): string =>
  `${dayLabel(w.lateDays)} late in ${monthName(w.month)}.`;
