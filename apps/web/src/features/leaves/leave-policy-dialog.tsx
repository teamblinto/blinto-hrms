import { useState } from 'react';

import type { LeaveType } from '@repo/types';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useLeaveTypes } from '@/data/queries';
import { cn } from '@/lib/cn';

/**
 * The notice rule one leave type follows, in a sentence an employee can act on.
 *
 * Read from the configuration rather than written here, so the guide is the policy that is
 * actually enforced: when HR changes casual leave to seven days' notice in Settings, this
 * says seven, and nobody has to remember to update a page of prose.
 */
function describeRule(type: LeaveType): { headline: string; bands: string[] } {
  if (type.autoApproval === 'ALWAYS') {
    return {
      headline:
        'No notice needed: it never counts as a late request, however short the notice. HR still approves every request.',
      bands: [],
    };
  }

  if (type.autoApproval === 'NEVER') {
    return {
      headline:
        'No notice rule: it never counts as a late request. HR still approves every request.',
      bands: [],
    };
  }

  const tiers = [...type.policyTiers].sort((left, right) => left.upToDays - right.upToDays);
  const longest = tiers.at(-1);

  return {
    headline: longest
      ? `Up to ${String(longest.upToDays)} working ${longest.upToDays === 1 ? 'day' : 'days'} at a time. Apply with less notice than below and it counts as a late request on your leave score — HR still decides it like any other.`
      : 'No notice bands are set yet, so every request counts as late.',
    bands: tiers.map((tier, index) => {
      const previous = tiers[index - 1];
      const from = previous ? previous.upToDays + 1 : 1;
      const length =
        from === tier.upToDays
          ? `${String(from)} ${from === 1 ? 'day' : 'days'}`
          : `${String(from)}–${String(tier.upToDays)} days`;

      return `${length}: apply at least ${String(tier.noticeDays)} ${tier.noticeDays === 1 ? 'day' : 'days'} before the leave starts`;
    }),
  };
}

function days(count: number): string {
  return `${String(count)} ${count === 1 || count === 0.5 ? 'day' : 'days'}`;
}

export interface LeavePolicyDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * The leave policy, as a guide for every employee.
 *
 * Everything an employee needs to know about leave, in one place: that HR approves every
 * request, how much notice each kind needs, the monthly casual-leave allowance, half days and
 * where they are paid from, the team rule, cancelling, and the leave score. The per-type
 * figures are read live from the configuration; the rest is stated because it is how the
 * system behaves.
 */
export function LeavePolicyDialog({ onClose, open }: LeavePolicyDialogProps): React.JSX.Element {
  const leaveTypes = useLeaveTypes();
  const types = (leaveTypes.data ?? []).filter((type) => type.isActive);
  const capped = types.filter((type) => type.monthlyLimitDays !== null);
  const halfDayFunders = types
    .filter((type) => type.halfDayFundingOrder !== null)
    .sort((left, right) => (left.halfDayFundingOrder ?? 0) - (right.halfDayFundingOrder ?? 0));
  const halfDayNames = halfDayFunders.map((type) => type.name);
  const first = halfDayFunders[0]?.name ?? 'Casual Leave';
  const second = halfDayFunders[1]?.name ?? 'Annual Leave';
  const casualCap = capped[0];

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="Leave Policy"
      description="How leave is approved and counted: notice, the monthly casual-leave allowance, half days, team rules, cancelling, and the leave score."
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <div className="flex flex-col gap-6">
        <PolicySection title="1. Every request is approved by HR">
          <PolicyPoint>
            <strong>Nothing is approved automatically.</strong> Every leave request — casual,
            annual, sick and every other kind — stays pending until HR approves or rejects it.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Meeting the policy is not an approval.</strong> A request inside the notice
            policy costs no points, but it still waits for HR.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Nothing is deducted while you wait.</strong> A pending request holds its days so
            you cannot apply for more than you have, but your balance only goes down when HR
            approves — and exactly once. A rejected request deducts nothing.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Rejected?</strong> HR always gives a reason, and you can read it on the request
            in My Leaves.
          </PolicyPoint>
        </PolicySection>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-bold tracking-wide text-ink-500 uppercase">
            2. Notice each kind of leave needs
          </h3>

          {leaveTypes.isPending ? (
            <p role="status" className="text-sm text-ink-400">
              Loading…
            </p>
          ) : null}

          {types.length === 0 && !leaveTypes.isPending ? (
            <p className="text-sm text-ink-400">No leave types are configured yet.</p>
          ) : null}

          <ul className="flex flex-col gap-3">
            {types.map((type) => {
              const rule = describeRule(type);

              return (
                <li
                  key={type.id}
                  className="rounded-xl border border-line-300 px-4 py-3.5"
                  data-testid={`policy-${type.code}`}
                >
                  <p className="flex flex-wrap items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: type.color }}
                    />
                    <span className="text-sm font-bold text-ink-800">{type.name}</span>
                    {type.autoApproval === 'ALWAYS' ? (
                      <Badge tone="success">Any notice</Badge>
                    ) : type.autoApproval === 'BY_NOTICE' ? (
                      <Badge tone="brand">Notice by length</Badge>
                    ) : (
                      <Badge tone="neutral">No notice rule</Badge>
                    )}
                    <Badge tone="neutral">HR approves</Badge>
                    {type.monthlyLimitDays !== null ? (
                      <Badge tone="warning">{`Max ${days(type.monthlyLimitDays)} a month`}</Badge>
                    ) : null}
                    {type.halfDayFundingOrder !== null ? (
                      <Badge tone="brand">Half days allowed</Badge>
                    ) : null}
                  </p>
                  <p className="mt-1.5 text-sm text-ink-600">{rule.headline}</p>
                  {rule.bands.length > 0 ? (
                    <ul className="mt-2 flex flex-col gap-1 text-sm text-ink-700">
                      {rule.bands.map((band) => (
                        <li key={band} className="flex gap-2">
                          <span aria-hidden="true" className="text-ink-300">
                            •
                          </span>
                          {band}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <p className="text-xs text-ink-400">
            Notice is counted in calendar days from the day you apply to the first day of leave.
            Applying on the 15th for the 18th is three days’ notice. Leave cannot start in the past.
          </p>
        </section>

        <PolicySection title={`3. ${casualCap?.name ?? 'Casual Leave'} monthly allowance`}>
          <PolicyPoint>
            <strong>
              {`Up to ${days(casualCap?.monthlyLimitDays ?? 2)} of ${casualCap?.name ?? 'Casual Leave'} per calendar month.`}
            </strong>{' '}
            You can use one day or two; once the allowance is used you cannot apply for more that
            month — not even for HR to decide.
          </PolicyPoint>
          <PolicyPoint>
            <strong>A half day counts as 0.5.</strong> Two half days are one day; one full day and
            two half days are two days.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Pending requests count.</strong> A request waiting for HR uses its share of the
            month straight away. If it is rejected or cancelled, the share comes back.
          </PolicyPoint>
          <PolicyPoint>
            <strong>It resets on the 1st of each month</strong>, counted by the date of the leave
            itself — leave on 2 January counts towards January even if you applied in December.
          </PolicyPoint>
          <PolicyPoint>
            <strong>The allowance is not your balance.</strong> You also need enough{' '}
            {casualCap?.name ?? 'Casual Leave'} balance for the year; both limits apply.
          </PolicyPoint>
        </PolicySection>

        <PolicySection title="4. Half-day leave">
          <PolicyPoint>
            <strong>
              {`Available for ${halfDayNames.length > 0 ? halfDayNames.join(' and ') : `${first} and ${second}`}.`}
            </strong>{' '}
            A half day is one date, either the first half (morning) or the second half (afternoon),
            and uses exactly 0.5 day.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Where it is paid from:</strong>{' '}
            {`a half day comes out of ${first} while you have at least half a day of it left, and out of ${second} otherwise. It is never split between the two, and your balance never goes below zero — if neither can cover it, it cannot be approved.`}
          </PolicyPoint>
          <PolicyPoint>
            <strong>There is no separate half-day balance.</strong> Half days come out of the same
            balances as full days.
          </PolicyPoint>
          <PolicyPoint>
            <strong>You see the source before you submit.</strong> The form tells you which balance
            it is expected to come out of. HR’s approval checks the balances again; if the source
            changes by then, you are told.
          </PolicyPoint>
        </PolicySection>

        <PolicySection title="5. Team leave">
          <PolicyPoint>
            <strong>One person per team on approved leave at a time.</strong> By default only one
            member of a team can have approved leave on any date. A morning half day and an
            afternoon half day do not clash.
          </PolicyPoint>
          <PolicyPoint>
            <strong>You can still apply.</strong> If a team-mate is already on leave on your dates,
            the form warns you: “One of your team members is already on leave on your selected date.
            Please coordinate with your team before submitting your request.” It also shows
            team-mates whose requests for those dates are still waiting for HR.
          </PolicyPoint>
          <PolicyPoint>
            <strong>HR sees the clash.</strong> Requests from one team on the same dates are grouped
            together. HR approves one; the others can be rejected with the reason “Team leave
            capacity reached; another team member’s leave was approved.”
          </PolicyPoint>
          <PolicyPoint>
            <strong>Exceptions are possible</strong> when the work allows it, but only if HR
            explicitly authorises one and records why.
          </PolicyPoint>
          <PolicyPoint>
            Only the names and dates of team-mates on leave are shown — never the kind of leave or
            the reason.
          </PolicyPoint>
        </PolicySection>

        <PolicySection title="6. Cancelling and changing leave">
          <PolicyPoint>
            <strong>You can cancel your own leave until it starts</strong> — pending or approved,
            without anybody’s permission. The days come straight back to the balance they came from,
            exactly once, and HR and your manager are told.
          </PolicyPoint>
          <PolicyPoint>
            <strong>HR cannot cancel your approved leave without you.</strong> HR can ask, with a
            reason; nothing changes unless you agree. If you agree the leave is cancelled and the
            days come back; if you decline it stays as approved.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Your manager can suggest different dates.</strong> Nothing moves until you
            accept, and the new dates must still fit the rules above.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Past leave is locked.</strong> Once a leave has started it can no longer be
            edited or cancelled, and once its last day has passed it is read-only for good. It stays
            in your history.
          </PolicyPoint>
        </PolicySection>

        <PolicySection title="7. The leave score">
          <p className="text-sm text-ink-600">
            Everybody starts each month at 100. Taking leave you are entitled to costs nothing.
          </p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-xl bg-surface-subtle px-4 py-3 text-sm">
            <dt className="text-ink-700">A request inside the notice policy</dt>
            <dd className="text-right font-semibold text-ink-400 tabular-nums">0</dd>
            <dt className="text-ink-700">
              Each request filed with less notice than the policy asks — pending, approved or
              rejected
            </dt>
            <dd className="text-right font-semibold text-danger-500 tabular-nums">−10</dd>
            <dt className="text-ink-700">Each refused leave taken anyway</dt>
            <dd className="text-right font-semibold text-danger-500 tabular-nums">−20</dd>
          </dl>
          <p className="text-xs text-ink-400">
            A late request costs its 10 points once, when you file it: approval adds nothing more
            and rejection takes nothing away. Cancelling the request gives the 10 points back. The
            score never goes below 0, resets to 100 each month, and leave filed before this policy
            was introduced is not counted.
          </p>
        </PolicySection>
      </div>
    </Modal>
  );
}

function PolicySection({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="text-sm font-bold tracking-wide text-ink-500 uppercase">{title}</h3>
      {children}
    </section>
  );
}

function PolicyPoint({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <p className="flex gap-2 text-sm text-ink-600">
      <span aria-hidden="true" className="text-ink-300">
        •
      </span>
      <span>{children}</span>
    </p>
  );
}

export interface LeavePolicyLinkProps {
  className?: string;
  children?: React.ReactNode;
}

/**
 * The underlined "See leave policy" that opens the guide.
 *
 * One component owning its own dialog, so any screen can drop the link in without wiring
 * state: the request form, the score card, wherever a question about the rules is likely to
 * be asked.
 */
export function LeavePolicyLink({
  children = 'See leave policy',
  className,
}: LeavePolicyLinkProps): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'rounded text-sm font-medium text-brand-600 underline decoration-brand-300 underline-offset-4 transition-colors hover:text-brand-700 hover:decoration-brand-600',
          className,
        )}
      >
        {children}
      </button>
      {open ? <LeavePolicyDialog open onClose={() => setOpen(false)} /> : null}
    </>
  );
}
