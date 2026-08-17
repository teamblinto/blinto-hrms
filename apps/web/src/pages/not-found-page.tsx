import { Link } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';

export function NotFoundPage(): React.JSX.Element {
  return (
    <div className="flex flex-1 flex-col items-start justify-center gap-6 py-20">
      <p className="text-sm font-bold tracking-widest text-brand-500 uppercase">404</p>
      <h1 className="font-display text-4xl font-bold text-ink-900 sm:text-5xl">
        That page does not exist.
      </h1>
      <Link
        to={ROUTES.dashboard}
        className="rounded-2xl bg-brand-500 px-6 py-3 font-semibold text-white transition-colors hover:bg-brand-600"
      >
        Return to dashboard
      </Link>
    </div>
  );
}
