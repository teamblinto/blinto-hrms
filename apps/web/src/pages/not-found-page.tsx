import { Link } from 'react-router-dom';

export function NotFoundPage(): React.JSX.Element {
  return (
    <main className="not-found">
      <p className="eyebrow">404</p>
      <h1>That page does not exist.</h1>
      <Link className="primary-action" to="/">
        Return home
      </Link>
    </main>
  );
}
