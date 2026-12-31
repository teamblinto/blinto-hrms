import { lineParts, linkHost, linkTitle, noteParts } from '@repo/domain';
import type { OnboardingTask, TeamInfo } from '@repo/types';
import { Fragment, type ReactNode } from 'react';

import { Icon } from '@/design/icons';

const NewTab = () => <span className="sr">, opens in a new tab</span>;

function LinkTo({
  link,
  className,
  children,
}: {
  link: string;
  className: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <a className={className} href={link} target="_blank" rel="noopener noreferrer">
      {children}
      <NewTab />
    </a>
  );
}

/** A link with its title (`linkCard`, sop.js). One click opens the page. */
export function LinkCard({ link }: { link: string }): React.JSX.Element {
  return (
    <LinkTo link={link} className="lcard">
      <span className="sopmark">
        <Icon name="document" size={16} />
      </span>
      <span>
        <b>{linkTitle(link)}</b>
        <small>{linkHost(link)}</small>
      </span>
      <Icon name="newtab" size={16} />
    </LinkTo>
  );
}

type Line = ReturnType<typeof lineParts>;
const lineNode = (line: Line): ReactNode =>
  line.map((p, i) =>
    'link' in p ? (
      <LinkTo key={i} link={p.link} className="link">
        {linkTitle(p.link)}
      </LinkTo>
    ) : (
      <Fragment key={i}>{p.text}</Fragment>
    ),
  );
const linesNode = (lines: Line[]): ReactNode =>
  lines.map((l, i) => (
    <Fragment key={i}>
      {i ? <br /> : null}
      {lineNode(l)}
    </Fragment>
  ));

/** Text in one block, with its links by title (`linked`, sop.js). */
export const LinkedText = ({ text }: { text: string }): React.JSX.Element => (
  <>{linesNode(text.split('\n').map(lineParts))}</>
);

/** What HR wrote (`noteBody`, sop.js): a line with only links becomes cards. */
function NoteBody({ note }: { note: string }): React.JSX.Element {
  return (
    <>
      {noteParts(note).map((p, i) =>
        p.kind === 'cards' ? (
          p.links.map((l, j) => <LinkCard key={`${String(i)}-${String(j)}`} link={l} />)
        ) : (
          <p key={i}>{linesNode(p.lines)}</p>
        ),
      )}
    </>
  );
}

/** "Your team and who to ask" (`fileBody`, onboarding.js), written from the person's record. */
function TeamBody({ team }: { team: TeamInfo }): React.JSX.Element {
  const work = [
    team.departmentName ? `in ${team.departmentName}` : '',
    team.jobTitle ? `as ${team.jobTitle}` : '',
  ].filter(Boolean);

  return (
    <div className="lsample">
      <p>
        <b>Your team and who to ask</b>
      </p>
      {work.length ? <p>You work {work.join(' ')}.</p> : null}
      {team.managerName ? (
        <p>Your line manager is {team.managerName}. Ask them about your work and priorities.</p>
      ) : null}
      <p>
        For attendance, leave or your information, ask {team.hrName ?? 'HR'}
        {team.hrName && team.hrDepartmentName ? ` in ${team.hrDepartmentName}` : ''}.
      </p>
    </div>
  );
}

/** Everything a task says: the instructions, the links and the text the HRMS writes. */
export function TaskBody({
  task,
  team,
}: {
  task: Pick<OnboardingTask, 'note' | 'builtin'>;
  team: TeamInfo;
}): React.JSX.Element | null {
  if (!task.note && !task.builtin) return null;

  return (
    <>
      {task.note ? <NoteBody note={task.note} /> : null}
      {task.builtin ? <TeamBody team={team} /> : null}
    </>
  );
}
