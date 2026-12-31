import { Link } from 'react-router-dom';

const TABS = [
  ['', 'Requests'],
  ['balances', 'Balances'],
  ['rules', 'Leave rules'],
] as const;

/** `leaveTabs(cur)` (rules.js) for HR, Admin and the Owner. */
export function LeaveTabs({ current }: { current: (typeof TABS)[number][0] }): React.JSX.Element {
  return (
    <nav className="seg" aria-label="Leave management">
      {TABS.map(([path, label]) => (
        <Link
          key={path}
          to={path ? `/team/${path}` : '/team'}
          aria-current={current === path ? 'page' : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
