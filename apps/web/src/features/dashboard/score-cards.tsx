import { Link } from 'react-router-dom';

import { Card } from '@/design/card';
import { Meter } from '@/design/meter';
import { useAttendanceMonth } from '@/features/attendance';
import { useSession } from '@/features/auth';
import { useLeaveOverview } from '@/features/leave';
import { useToday } from '@/lib/clock';

import { attendanceScore, type Part } from './score';

/** `scoreCard()` (home.js:18-20). */
export function ScoreCard({
  title,
  score,
  note,
  parts,
  total,
  link,
}: {
  title: string;
  score: number | 'N/A';
  note?: string;
  parts: readonly Part[];
  total: number;
  link: readonly [label: string, href: string];
}): React.JSX.Element {
  const na = score === 'N/A';
  const first = parts[0];

  return (
    <Card
      title={title}
      right={
        <Link className="link" to={link[1]}>
          {link[0]}
        </Link>
      }
    >
      <div className="body score">
        <div className="sc-n">
          <b>{score}</b>
          {na ? null : <span>out of 100</span>}
        </div>
        <div className="sc-d">
          <Meter
            // A full bar for the 100 everyone starts with.
            parts={score === 100 && first && !first[1] ? [[first[0], total, first[2]]] : parts}
            total={total}
            label={`${title} ${String(score)}${na ? '' : ' out of 100'}`}
          />
          <ul className="keys">
            {parts.map(([cls, n, name]) => (
              <li key={name}>
                <i className={cls} />
                {name} <b>{n}</b>
              </li>
            ))}
          </ul>
          {note ? <p className="small">{note}</p> : null}
        </div>
      </div>
    </Card>
  );
}

/** Attendance and leave score cards (home.js:41-46). */
export function ScoresRow(): React.JSX.Element {
  const { user } = useSession();
  const today = useToday();
  const kpis = useAttendanceMonth(user.id, today.slice(0, 7)).data?.kpis;
  const leave = useLeaveOverview(user.id).data?.score;
  const att = attendanceScore(kpis ?? { scored: 0, scoredOk: 0, scoredLate: 0 });
  const good = leave?.good ?? 0;
  const broke = leave?.broke ?? 0;
  const total = leave?.total ?? 0;

  return (
    <div className="grid g2">
      <ScoreCard
        title="Attendance score"
        score={att.score}
        note={att.score === 'N/A' ? 'No workdays recorded yet.' : ''}
        parts={att.parts}
        total={att.total}
        link={['View attendance', '/attendance']}
      />
      <ScoreCard
        title="Leave score"
        score={leave?.score ?? 100}
        note={total ? '' : 'You start at 100. Each leave request updates it.'}
        parts={[
          ['c-blue', good, 'Followed policy'],
          ['c-warn', broke, 'Did not follow'],
        ]}
        total={total || 1}
        link={['View details', '/leaves']}
      />
    </div>
  );
}
