import { useState } from 'react';

import { fileUrl } from '@/lib/api-client';
import { cn } from '@/lib/cn';

export interface AvatarPerson {
  id: string;
  fullName: string;
  avatarFileId: string | null;
}

/** Initials: drop a leading "Md ", then the first letter of the first and last word (ui.js:105). */
function initials(name: string): string {
  const w = name.replace(/^Md /, '').trim().split(/\s+/);

  return (w[0]?.[0] ?? '') + (w.length > 1 ? (w[w.length - 1]?.[0] ?? '') : '');
}

/** Tint p0..p5 from the person id, stable across renders and pages. */
function tintOf(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973;

  return h % 6;
}

/**
 * `av(person, cls)` (ui.js:105): photo when uploaded, else initials on a tint. Decorative. A photo
 * that fails to load (deleted, unreadable) falls back to the initials too.
 */
export function Avatar({
  person,
  size,
}: {
  person: AvatarPerson;
  size?: 'xxs' | 'xs' | 'lg';
}): React.JSX.Element {
  const [failed, setFailed] = useState<string | null>(null);
  const photo = person.avatarFileId !== failed ? person.avatarFileId : null;

  return (
    <span className={cn('av', `p${tintOf(person.id)}`, size)} aria-hidden="true">
      {photo ? (
        <img
          src={fileUrl(photo)}
          alt=""
          width="32"
          height="32"
          onError={() => {
            setFailed(photo);
          }}
        />
      ) : (
        initials(person.fullName)
      )}
    </span>
  );
}
