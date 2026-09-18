import { useState } from 'react';

import type { LeaveType } from '@repo/types';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useLeaveTypes } from '@/data/queries';
import { cn } from '@/lib/cn';

/**
 * The rule one leave type follows, in a sentence an employee can act on.
 *
 * Read from the configuration rather than written here, so the guide is the policy that is
 * actually enforced: when HR changes casual leave to seven days' notice in Settings, this
 * says seven, and nobody has to remember to update a page of prose.
 */
function describeRule(type: LeaveType): { headline: string; bands: string[] } {
  if (type.autoApproval === 'ALWAYS') {
    return {
      headline: 'Approved the moment you apply, however short the notice. It is emergency leave.',
      bands: [],
    };
  }

  if (type.autoApproval === 'NEVER') {
    return {
      headline: 'Every request goes to your manager to decide. It never counts as late.',
      bands: [],
    };
  }

  const tiers = [...type.policyTiers].sort((left, right) => left.upToDays - right.upToDays);
  const longest = tiers.at(-1);

  return {
    headline: longest
      ? `Up to ${String(longest.upToDays)} working ${longest.upToDays === 1 ? 'day' : 'days'} at a time. Apply early enough and it is approved on the spot; apply later and your manager decides, and it counts as a late request.`
      : 'No notice bands are set yet, so every request goes to your manager and counts as late.',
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

export interface LeavePolicyDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * The leave policy, as a guide for everybody.
 *
 * Four things an employee needs to know and nowhere else says all of them together: how much
 * notice each kind of leave needs, what happens after they apply, what their manager can do,
 * and how the leave score is counted. The per-type rules are read live from the
 * configuration; the score arithmetic is stated because it is fixed.
 */
export function LeavePolicyDialog({ onClose, open }: LeavePolicyDialogProps): React.JSX.Element {
  const leaveTypes = useLeaveTypes();
  const types = (leaveTypes.data ?? []).filter((type) => type.isActive);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="Leave Policy"
      description="How much notice each kind of leave needs, what happens after you apply, and how the leave score is counted."
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-bold tracking-wide text-ink-500 uppercase">
            1. Notice each kind of leave needs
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
                      <Badge tone="success">Auto-approved</Badge>
                    ) : type.autoApproval === 'BY_NOTICE' ? (
                      <Badge tone="brand">Auto-approved with notice</Badge>
                    ) : (
                      <Badge tone="neutral">Manager decides</Badge>
                    )}
                    {type.requiresHandover ? null : <Badge tone="neutral">No handover</Badge>}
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
            Applying on the 15th for the 18th is three days’ notice.
          </p>
        </section>

        <PolicySection title="2. After you apply">
          <PolicyPoint>
            <strong>Within the policy:</strong> the leave is approved immediately. Your manager, HR
            and the administrators are told; nobody has to sign it off.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Outside the policy:</strong> it goes to your manager to approve or decline, and
            it counts as a late request on your leave score even if they approve it.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Cancelling:</strong> you can cancel your own leave at any stage. The days come
            straight back and your manager is told.
          </PolicyPoint>
        </PolicySection>

        <PolicySection title="3. What your manager can do">
          <PolicyPoint>
            <strong>Suggest different dates.</strong> Nothing moves until you accept; declining
            keeps your leave exactly as approved.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Call the leave off,</strong> with a reason you are shown. The days come back to
            you.
          </PolicyPoint>
          <PolicyPoint>
            <strong>Record the handover.</strong> Every leave needs your work handed over, except
            the types marked “No handover” above. Only your named manager marks Yes or No, once the
            leave is approved, and can change it at any time. It starts as No. HR and the
            administrators can see it but cannot mark it, and if nobody is named as your manager the
            question is not asked.
          </PolicyPoint>
        </PolicySection>

        <PolicySection title="4. The leave score">
          <p className="text-sm text-ink-600">
            Everybody starts each month at 100. Approved leave costs nothing.
          </p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 rounded-xl bg-surface-subtle px-4 py-3 text-sm">
            <dt className="text-ink-700">Each request filed outside the notice policy</dt>
            <dd className="text-right font-semibold text-danger-500 tabular-nums">−10</dd>
            <dt className="text-ink-700">Each leave whose handover is not confirmed</dt>
            <dd className="text-right font-semibold text-danger-500 tabular-nums">−10</dd>
            <dt className="text-ink-700">Each refused leave taken anyway</dt>
            <dd className="text-right font-semibold text-danger-500 tabular-nums">−20</dd>
          </dl>
          <p className="text-xs text-ink-400">
            Example: three days of approved leave, one late request and one missing handover is 100
            − 10 − 10 = <strong className="text-ink-700">80</strong>. The score never goes below 0,
            and it resets to 100 each month. Leave filed before this policy was introduced is not
            counted.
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
