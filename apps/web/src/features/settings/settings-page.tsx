import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { useSession } from '@/features/auth/session-context';

/**
 * The Figma file links "Settings" from every sidebar but ships no frame for it.
 * This placeholder keeps the navigation honest and hosts the sign-out action.
 */
export function SettingsPage(): React.JSX.Element {
  const { signOut, user } = useSession();
  const navigate = useNavigate();

  return (
    <Card className="p-6">
      <CardHeader
        title="Settings"
        description="Account preferences for this workspace."
        size="lg"
      />

      <dl className="mt-6 grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-ink-400">Signed in as</dt>
          <dd className="text-base text-ink-800">{user?.name}</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-400">Access level</dt>
          <dd className="text-base text-ink-800 capitalize">{user?.role}</dd>
        </div>
      </dl>

      <Button
        variant="secondary"
        className="mt-8"
        onClick={() => {
          signOut();
          void navigate(ROUTES.login, { replace: true });
        }}
      >
        Sign out
      </Button>
    </Card>
  );
}
