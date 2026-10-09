import type { Onboarding, OnboardingItem } from '@repo/types';
import { Link } from 'react-router-dom';

import { ROUTES } from '@/app/navigation';
import { Avatar } from '@/components/ui/avatar';
import { EnumBadge } from '@/components/ui/enum-badge';
import { useMyTeamGroup } from '@/data/queries';
import { useCurrentUser } from '@/features/auth/session-context';

import { OnboardingChecklist, OnboardingProgress } from './onboarding-checklist';
import { TeamGroupJoin } from './team-group-join';
import { useOnboardingFreshness } from './use-onboarding-freshness';
import { welcomeMessage, wordsForToday } from './welcome-copy';

export interface WelcomeCardProps {
  onboarding: Onboarding;
}

/**
 * The first thing a new joiner sees: a proper welcome, who they report to, what they do
 * here, and what is left to settle in.
 *
 * Shown on the dashboard in place of the everyday panels until the checklist is done, and
 * then gone for good -- the ordinary dashboard returns by itself the moment the last line
 * ticks, because the checklist is re-read whenever the page is.
 *
 * The two Telegram lines carry their own controls, since they are the two things here the
 * employee does themselves. Everything else is HR's to tick, and says so.
 */
export function WelcomeCard({ onboarding }: WelcomeCardProps): React.JSX.Element {
  const user = useCurrentUser();
  const teamGroup = useMyTeamGroup();

  useOnboardingFreshness(onboarding, {
    telegramLinked: user.telegramLinked,
    joinedTeamGroup: teamGroup.data?.state === 'JOINED',
  });

  const reportsTo = !user.managerUserId
    ? 'HR'
    : user.managerUserId === user.id
      ? 'You (your own manager)'
      : (user.managerName ?? 'Your manager');

  const facts: { label: string; value: React.ReactNode; icon: React.ReactNode; tint: string }[] = [
    {
      label: 'Line manager',
      value: reportsTo,
      icon: <PersonIcon />,
      tint: 'bg-brand-50 text-brand-700',
    },
    {
      label: 'Designation',
      value: user.title || 'Not set yet',
      icon: <BriefcaseIcon />,
      tint: 'bg-success-50 text-success-500',
    },
    {
      label: 'Department',
      value: user.department || 'Not set yet',
      icon: <BuildingIcon />,
      tint: 'bg-warning-50 text-warning-600',
    },
    {
      label: 'Role',
      value: <EnumBadge value={user.role} />,
      icon: <ShieldIcon />,
      tint: 'bg-brand-150 text-brand-800',
    },
  ];

  function action(item: OnboardingItem): React.ReactNode {
    if (item.state !== 'PENDING') {
      return null;
    }

    if (item.kind === 'TELEGRAM_CONNECTED') {
      return (
        <Link
          to={ROUTES.profile}
          className="inline-flex items-center rounded-lg border border-line-400 bg-white px-3 py-1.5 text-sm font-semibold text-ink-800 hover:border-brand-200 hover:text-brand-700"
        >
          Connect
        </Link>
      );
    }

    if (item.kind === 'TELEGRAM_GROUP' && teamGroup.data) {
      return <TeamGroupJoin status={teamGroup.data} compact />;
    }

    return null;
  }

  return (
    <section
      aria-labelledby="welcome-heading"
      className="flex flex-col overflow-hidden rounded-2xl border border-line-300 bg-white shadow-panel"
    >
      {/*
        The hero. The brand gradient the profile banner uses, with two soft circles of
        light behind the text so a large block of blue reads as a celebration rather than
        a header bar.
      */}
      <div className="relative isolate overflow-hidden bg-gradient-to-br from-brand-600 via-brand-700 to-brand-800 px-5 py-6 text-white sm:px-8 sm:py-8">
        <div
          aria-hidden="true"
          className="absolute -top-16 -right-10 -z-10 size-56 rounded-full bg-accent-500/30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-20 left-1/3 -z-10 size-56 rounded-full bg-brand-200/20 blur-3xl"
        />

        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4 sm:gap-5">
            <Avatar
              name={user.name}
              src={user.avatarUrl}
              size={64}
              className="shrink-0 ring-4 ring-white/25 sm:size-20"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-[0.14em] text-brand-100 uppercase">
                Your first steps with us
              </p>
              <h2
                id="welcome-heading"
                className="mt-1 font-display text-2xl leading-tight font-bold tracking-tight sm:text-[28px]"
              >
                Welcome aboard, {user.firstName}!<span aria-hidden="true"> 🎉</span>
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-brand-50 sm:text-base">
                {welcomeMessage(onboarding.doneCount, onboarding.totalCount)}
              </p>
            </div>
          </div>

          <ProgressRing done={onboarding.doneCount} total={onboarding.totalCount} />
        </div>
      </div>

      <div className="flex flex-col gap-6 p-5 sm:p-6">
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {facts.map((fact) => (
            <div
              key={fact.label}
              className="flex items-center gap-3 rounded-xl border border-line-300 bg-white p-3"
            >
              <span
                aria-hidden="true"
                className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${fact.tint}`}
              >
                {fact.icon}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs font-semibold tracking-wide text-ink-400 uppercase">
                  {fact.label}
                </dt>
                <dd className="text-sm font-semibold wrap-break-word text-ink-800">{fact.value}</dd>
              </div>
            </div>
          ))}
        </dl>

        <div className="flex flex-col gap-4 rounded-xl border border-line-300 bg-surface-subtle p-4 sm:p-5">
          <div className="flex flex-col gap-1">
            <h3 className="text-base font-semibold text-ink-900">Your onboarding checklist</h3>
            <p className="text-xs leading-relaxed text-ink-400">
              Connect Telegram and join the team group yourself. HR ticks the documents and the
              welcome gift when they reach them.
            </p>
          </div>
          <OnboardingProgress onboarding={onboarding} />
          <OnboardingChecklist items={onboarding.items} renderAction={action} />
        </div>

        <figure className="flex items-start gap-3 rounded-xl bg-brand-50 px-4 py-3">
          <span aria-hidden="true" className="text-lg leading-6">
            💡
          </span>
          <blockquote className="text-sm leading-6 font-medium text-brand-800 italic">
            {wordsForToday(new Date())}
          </blockquote>
        </figure>
      </div>
    </section>
  );
}

/**
 * The share of the checklist that is done, as a ring.
 *
 * Decorative: the same figure is in words on the progress bar below, which is the one a
 * screen reader is given.
 */
function ProgressRing({ done, total }: { done: number; total: number }): React.JSX.Element {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const share = total > 0 ? Math.min(done / total, 1) : 1;

  return (
    <div aria-hidden="true" className="relative size-24 shrink-0 self-start sm:self-center">
      <svg viewBox="0 0 80 80" className="size-full -rotate-90">
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          stroke="white"
          strokeOpacity={0.2}
          strokeWidth={8}
        />
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          stroke="white"
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - share)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl leading-none font-bold">{Math.round(share * 100)}%</span>
        <span className="mt-1 text-[11px] font-medium text-brand-100">settled in</span>
      </div>
    </div>
  );
}

function FactIcon({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function PersonIcon(): React.JSX.Element {
  return (
    <FactIcon>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
    </FactIcon>
  );
}

function BriefcaseIcon(): React.JSX.Element {
  return (
    <FactIcon>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
    </FactIcon>
  );
}

function BuildingIcon(): React.JSX.Element {
  return (
    <FactIcon>
      <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20" />
      <path d="M8 7h4M8 11h4M8 15h4" />
    </FactIcon>
  );
}

function ShieldIcon(): React.JSX.Element {
  return (
    <FactIcon>
      <path d="M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6l-7-3Z" />
      <path d="m9 12 2 2 4-4" />
    </FactIcon>
  );
}
