import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { PageHeader } from '@/components/ui/page-header';
import { useSession } from '@/features/auth/session-context';

/**
 * The Figma file links "Settings" from every sidebar but ships no frame for it.
 * This placeholder keeps the navigation honest and hosts the sign-out action.
 */
export function SettingsPage(): React.JSX.Element {
  const { signOut, user } = useSession();
  const navigate = useNavigate();

  return (
    <>
      <PageHeader title="Settings" description="Your account, and this session." />

      <Card className="overflow-hidden">
        <div className="border-b border-line-200 px-6 py-5">
          <h2 className="font-display text-base font-bold tracking-tight text-ink-900">Account</h2>
        </div>

        <dl className="divide-y divide-line-200">
          <Row label="Signed in as" value={user?.name ?? '—'} />
          <Row label="Email" value={user?.email ?? '—'} />
          <Row
            label="Access level"
            value={user ? <EnumBadge value={user.role} /> : '—'}
            hint="Only an administrator can change this."
          />
          <Row
            label="Sign-in methods"
            value={
              <span className="flex flex-wrap items-center gap-2">
                {user?.hasGoogle ? <EnumBadge value="Google" emphasis="quiet" /> : null}
                {user?.hasPassword ? <EnumBadge value="Password" emphasis="quiet" /> : null}
              </span>
            }
            hint="Add or change a password from your profile."
          />
        </dl>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line-200 bg-surface-muted px-6 py-4">
          <p className="text-sm text-ink-500">Signing out ends this session on this device only.</p>
          <Button
            variant="secondary"
            onClick={() => {
              void signOut().then(() => navigate(ROUTES.login, { replace: true }));
            }}
          >
            Sign out
          </Button>
        </div>
      </Card>

      {/*
        Stated rather than hidden. The organisation-wide settings exist in the API but have
        no screen yet, and a page called "Settings" that silently omits them invites the
        reader to conclude they are missing from the product.
      */}
      <Card className="p-6">
        <h2 className="font-display text-base font-bold tracking-tight text-ink-900">
          Organisation settings
        </h2>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-ink-500">
          Timezone, working days, leave types, departments, designations, and the attendance
          policy are configured on the server and do not have a screen yet.
        </p>
      </Card>
    </>
  );
}

/** One label/value line in the account list. */
function Row({
  hint,
  label,
  value,
}: {
  hint?: string;
  label: string;
  value: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
      <div className="min-w-0">
        <dt className="text-sm font-semibold text-ink-700">{label}</dt>
        {hint ? <p className="mt-0.5 text-xs text-ink-400">{hint}</p> : null}
      </div>
      <dd className="text-base text-ink-800">{value}</dd>
    </div>
  );
}
