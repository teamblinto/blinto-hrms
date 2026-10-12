import type { Permission } from '@repo/types';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EnumBadge } from '@/components/ui/enum-badge';
import { PageHeader } from '@/components/ui/page-header';
import { can } from '@/features/auth/permissions';
import { useSession } from '@/features/auth/session-context';

import { ApiKeysSection } from './api-keys-section';
import { HolidaysSection } from './holidays-section';
import { LeaveTypesSection } from './leave-types-section';
import { OrganizationSection } from './organization-section';
import { RemindersSection } from './reminders-section';
import { type SettingsTab, TabStrip } from './settings-shared';
import { ShiftPolicySection } from './shift-policy-section';

/**
 * Everything configurable, plus this account.
 *
 * Sections are shown to every role and gated by what each may *change*, rather than hidden
 * from anyone who cannot edit them. An employee has a legitimate reason to read the shift
 * times and their leave allocation -- those rules govern them -- and a settings page that
 * appeared empty would read as a broken page rather than a restricted one. Each section
 * states who can change it instead.
 *
 * The write gates mirror the server's `config:*` capabilities exactly, and the server is
 * still the thing enforcing them: HR runs leave types, holidays, and the attendance policy;
 * the organisation itself and its timezone stay with an administrator.
 */
export function SettingsPage(): React.JSX.Element {
  const { signOut, user } = useSession();
  const navigate = useNavigate();
  const [active, setActive] = useState('leave-types');

  const role = user?.role;
  // One switch per tab, each the same capability the server checks behind it. A signed-out
  // reader holds nothing, which the page never shows anyway.
  const held = (permission: Permission): boolean => (user ? can(user, permission) : false);

  const tabs: SettingsTab[] = [
    { id: 'leave-types', label: 'Leave Types' },
    { id: 'shift', label: 'Shift & Working Days' },
    // Everything the bot does: shift reminders, the group feeds, and the team group. Next to
    // the shift, because that is where the reminders' times come from.
    { id: 'telegram', label: 'Telegram' },
    { id: 'holidays', label: 'Holidays' },
    { id: 'organization', label: 'Organisation' },
    // The one tab that is hidden rather than read-only: the list names what each outside
    // system can read, the server refuses it to anybody without the capability, and a tab
    // whose only content is an error would be worse than no tab.
    ...(held('api-key:manage') ? [{ id: 'integrations', label: 'Integrations' }] : []),
    { id: 'account', label: 'Account' },
  ];

  return (
    <>
      <PageHeader
        title="Settings"
        description="Leave allocations, the working day, holidays, and your account."
      />

      <TabStrip tabs={tabs} active={active} onChange={setActive} />

      <Card className="p-5 sm:p-6 lg:p-8">
        {active === 'leave-types' ? (
          <LeaveTypesSection canEdit={held('config:leave-types')} />
        ) : null}
        {active === 'shift' ? (
          <ShiftPolicySection canEdit={held('config:attendance-policy')} />
        ) : null}
        {active === 'telegram' ? (
          // Two gates, because the tab holds two different kinds of decision. The timings are
          // a judgement about the working day and belong to the attendance policy; the bot
          // token is a credential that can message every employee who has connected a chat,
          // and is its own switch -- the same split the server enforces.
          <RemindersSection
            canEdit={held('config:attendance-policy')}
            canEditToken={held('config:telegram')}
          />
        ) : null}
        {active === 'holidays' ? <HolidaysSection canEdit={held('config:holidays')} /> : null}
        {active === 'organization' ? (
          <OrganizationSection
            canEditDetails={held('config:settings')}
            canEditStructure={held('config:organization')}
          />
        ) : null}
        {active === 'integrations' && held('api-key:manage') ? <ApiKeysSection /> : null}
        {active === 'account' ? (
          <AccountSection
            email={user?.email ?? '—'}
            name={user?.name ?? '—'}
            role={role}
            hasGoogle={user?.hasGoogle ?? false}
            hasPassword={user?.hasPassword ?? false}
            onSignOut={() => {
              void signOut().then(() => navigate(ROUTES.login, { replace: true }));
            }}
          />
        ) : null}
      </Card>
    </>
  );
}

function AccountSection({
  email,
  hasGoogle,
  hasPassword,
  name,
  onSignOut,
  role,
}: {
  name: string;
  email: string;
  role: string | undefined;
  hasGoogle: boolean;
  hasPassword: boolean;
  onSignOut: () => void;
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-lg leading-tight font-bold tracking-tight text-ink-900 sm:text-xl">
          Account
        </h2>
        <p className="mt-1 text-sm text-ink-400">Your details, and this session.</p>
      </div>

      <dl className="divide-y divide-line-200 border-y border-line-200">
        <Row label="Signed in as" value={name} />
        <Row label="Email" value={email} />
        <Row
          label="Access level"
          value={role ? <EnumBadge value={role} /> : '—'}
          hint="Only an administrator can change this."
        />
        <Row
          label="Sign-in methods"
          value={
            <span className="flex flex-wrap items-center gap-2">
              {hasGoogle ? <EnumBadge value="Google" emphasis="quiet" /> : null}
              {hasPassword ? <EnumBadge value="Password" emphasis="quiet" /> : null}
              {hasGoogle || hasPassword ? null : '—'}
            </span>
          }
          hint="Add or change a password from your profile."
        />
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-ink-500">Signing out ends this session on this device only.</p>
        <Button variant="secondary" onClick={onSignOut}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

/** One label/value line in the account list. */
function Row({
  hint,
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
}): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4">
      <dt className="min-w-0">
        <span className="block text-sm font-semibold text-ink-700">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs text-ink-400">{hint}</span> : null}
      </dt>
      <dd className="text-sm font-medium text-ink-800">{value}</dd>
    </div>
  );
}
