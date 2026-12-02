import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import type { DialogRouteProps } from '@/app/dialog-url';
import { DialogFrame } from '@/design/dialog';
import { Empty } from '@/design/empty';
import { Icon } from '@/design/icons';
import { useTodayStatus } from '@/features/attendance';
import { useActor } from '@/features/auth';
import { useToday } from '@/lib/clock';

import { findItems, findMatches } from './search-items';

/** "Search pages and actions" (topbar.js:35-37). Enter opens the first match. */
export default function SearchDialog({ onClose }: DialogRouteProps): React.JSX.Element {
  const actor = useActor();
  const today = useToday();
  const navigate = useNavigate();
  const canCorrect = useTodayStatus().data?.day.canRequestCorrection ?? false;
  const [q, setQ] = useState('');
  const list = findMatches(findItems(actor, canCorrect, today), q);

  return (
    <DialogFrame onClose={onClose} className="dlg" label="Search">
      <label className="findbox">
        <Icon name="search" />
        <span className="sr">Search pages and actions</span>
        <input
          className="inp"
          placeholder="Search pages and actions"
          autoComplete="off"
          value={q}
          onChange={(e) => {
            setQ(e.currentTarget.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const first = list[0];
            if (first) void navigate(first[2]);
          }}
        />
        <button type="button" className="iconbtn sm" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </label>
      <div className="flist">
        {list.length ? (
          list.map(([label, icon, href]) => (
            <Link key={label} to={href}>
              <Icon name={icon} />
              {label}
            </Link>
          ))
        ) : (
          <Empty>No matches</Empty>
        )}
      </div>
    </DialogFrame>
  );
}
