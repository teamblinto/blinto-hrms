import { canManage } from '@repo/domain';
import { Link } from 'react-router-dom';

import { type DialogRouteProps, useDialog } from '@/app/dialog-url';
import { Avatar } from '@/design/avatar';
import { Button } from '@/design/button';
import { Datebox } from '@/design/datebox';
import { Dialog } from '@/design/dialog';
import { Empty } from '@/design/empty';
import { Icon } from '@/design/icons';
import { useActor } from '@/features/auth';

import { useCalendarMonth } from './api';
import { type KindItem, monthItems, monthKinds, monthLong } from './calendar-items';
import { useShownMonth } from './use-shown-month';

/** Everything of one legend kind in the month on screen (screens.js:124-128). */
export default function KindDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const manage = canManage(useActor());
  const [month] = useShownMonth();
  const dialog = useDialog();
  const { data } = useCalendarMonth(month);
  const kind = monthKinds(manage, data).find(([k]) => k === params.get('id'));
  if (!kind) return null;

  const [k, label] = kind;
  const leave = k !== 'event' && k !== 'holiday';
  const list = data ? monthItems(k, data) : [];
  const inner = (x: KindItem) => (
    <>
      {x.person ? <Avatar person={x.person} /> : <Datebox date={x.d} />}
      <span>
        <strong>{x.t}</strong>
        <span className="small">{x.s}</span>
      </span>
    </>
  );

  return (
    <Dialog
      title={manage && leave && k !== 'other' ? `${label} leave` : label}
      sub={`${monthLong(month)}, ${list.length === 1 ? '1 item' : `${list.length} items`}`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {list.length ? (
        <div className="klist">
          {list.map((x, i) =>
            x.eventId ? (
              <Link
                key={`${x.eventId}${i}`}
                className="li"
                to={dialog.href('details', { id: x.eventId, m: month })}
              >
                {inner(x)}
                <Icon name="chevright" size={16} />
              </Link>
            ) : (
              <div key={`${x.d}${x.t}${i}`} className="li">
                {inner(x)}
              </div>
            ),
          )}
        </div>
      ) : (
        <Empty>Nothing in {monthLong(month)}</Empty>
      )}
    </Dialog>
  );
}
