import {
  canEditLeaveRules,
  dayLabel,
  finalBy,
  fmt,
  goodToKnow,
  Period,
  typeLabel,
} from '@repo/domain';
import { Link } from 'react-router-dom';

import type { DialogRouteProps } from '@/app/dialog-url';
import { Dialog } from '@/design/dialog';
import { useActor, useSession } from '@/features/auth';
import { useToday } from '@/lib/clock';

import { useLeaveOverview, useLeaveRules } from './api';

const days = (n: number): string => (n === 1 ? '1 day' : `${String(n)} days`);

function Section({
  title,
  at,
  rows,
}: {
  title: string;
  at?: 'cats' | 'limits' | 'notes';
  rows: [string, string][];
}): React.JSX.Element | null {
  const actor = useActor();
  if (!rows.length) return null;
  return (
    <section>
      <h3>
        {title}
        {at && canEditLeaveRules(actor) ? (
          <>
            {' '}
            <Link
              className="link"
              to={`/team/rules?at=${at}`}
              aria-label={`Edit ${title.toLowerCase()}`}
            >
              Edit
            </Link>
          </>
        ) : null}
      </h3>
      <ul>
        {rows.map(([a, b]) => (
          <li key={a}>
            <span>{a}</span>
            <b>{b}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Leave policy (leave.js:137-145): the rules that apply to the signed-in person. */
export default function LeavePolicyDialog({ onClose }: DialogRouteProps): React.JSX.Element | null {
  const { user } = useSession();
  const actor = useActor();
  const today = useToday();
  const rules = useLeaveRules().data;
  const o = useLeaveOverview('me').data;
  if (!rules || !o) return null;
  const R = rules.rules;
  const tr = user.employmentType === 'FULL_TIME' ? null : user.employmentType;
  const fin = finalBy(user);
  const ends = user.trialEndsOn ?? '';

  return (
    <Dialog title="Leave policy" onClose={onClose}>
      <div className="stack sum pol">
        {tr ? (
          <Section
            title="Your leave"
            rows={[
              ['Leave type', 'Casual'],
              ['Paid leave in total', days(o.balances[0]?.total ?? R.trial[tr])],
              ['For', 'Emergency or sickness'],
              [`${Period(tr)} ${ends < today ? 'ended' : 'ends'}`, ends ? fmt(ends) : ''],
            ]}
          />
        ) : null}
        <Section
          title="Leave you can take"
          at="cats"
          rows={[
            ...(tr
              ? []
              : o.balances.map((b): [string, string] => [
                  typeLabel(b.name),
                  `${dayLabel(b.total - b.carried)} a year`,
                ])),
            ...o.events.map((e): [string, string] => [
              typeLabel(e.name),
              `${dayLabel(e.days)} each time`,
            ]),
          ]}
        />
        {tr ? null : (
          <>
            <Section
              title="Notice"
              at="limits"
              rows={[
                ['Annual leave', days(R.notice.ANNUAL)],
                ['Casual leave', days(R.notice.CASUAL)],
                ['Wedding leave', days(R.notice.WEDDING)],
              ]}
            />
            <Section
              title="Limits"
              at="limits"
              rows={[
                ['Annual leave at one time', `Up to ${days(R.maxAnnualAtOnce)}`],
                ['Casual leave in a month', `Up to ${days(R.maxCasualPerMonth)}`],
              ]}
            />
          </>
        )}
        <Section
          title="Leave approval"
          rows={[
            ...(o.hasManagerStep ? [['First approval', 'Line manager'] as [string, string]] : []),
            ['Final approval', fin],
          ]}
        />
        <section>
          <h3>
            Good to know
            {canEditLeaveRules(actor) ? (
              <>
                {' '}
                <Link className="link" to="/team/rules?at=notes" aria-label="Edit good to know">
                  Edit
                </Link>
              </>
            ) : null}
          </h3>
          <ul className="plist">
            {goodToKnow(R, rules.notes, !!tr, fin).map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}
