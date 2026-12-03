import type { ReactNode } from 'react';

import { Avatar, type AvatarPerson } from './avatar';

/** `who(person, sub)` (ui.js:106): avatar, name and a second line. */
export function Who({ person, sub }: { person: AvatarPerson; sub: ReactNode }): React.JSX.Element {
  return (
    <span className="who">
      <Avatar person={person} />
      <span>
        <strong>{person.fullName}</strong>
        <small>{sub}</small>
      </span>
    </span>
  );
}
