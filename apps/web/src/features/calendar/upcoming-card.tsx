import { Link } from 'react-router-dom';

import { Card } from '@/design/card';
import { Datebox } from '@/design/datebox';
import { Empty } from '@/design/empty';

import { useUpcoming } from './api';

/** "Coming up" (attendance.js:29-32): the next 4 events and holidays. */
export function UpcomingCard(): React.JSX.Element {
  const items = useUpcoming().data ?? [];

  return (
    <Card
      title="Coming up"
      right={
        <Link className="link" to="/calendar">
          Open calendar
        </Link>
      }
    >
      {items.length ? (
        items.map((x) => (
          <div key={`${x.date}${x.eventId ?? x.title}`} className="li">
            <Datebox date={x.date} />
            <span>
              <strong>{x.title}</strong>
              <span className="small">{x.sub}</span>
            </span>
          </div>
        ))
      ) : (
        <Empty>Nothing scheduled</Empty>
      )}
    </Card>
  );
}
