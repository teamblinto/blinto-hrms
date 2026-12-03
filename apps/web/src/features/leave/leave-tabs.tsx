import { Link } from 'react-router-dom';

/** `leaveTabs(cur)` (rules.js:36): Requests | Leave rules for HR, Admin and the Owner. */
export function LeaveTabs({ current }: { current: '' | 'rules' }): React.JSX.Element {
  return (
    <nav className="seg" aria-label="Leave management">
      <Link to="/team" aria-current={current === '' ? 'page' : undefined}>
        Requests
      </Link>
      <Link to="/team/rules" aria-current={current === 'rules' ? 'page' : undefined}>
        Leave rules
      </Link>
    </nav>
  );
}
