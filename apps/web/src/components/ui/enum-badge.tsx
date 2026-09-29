import { cn } from '@/lib/cn';
import { humanizeEnum } from '@/lib/labels';

/**
 * How much weight a value should carry on screen.
 *
 * Not the same axis as good/bad. `strong` is for the values that change what somebody may
 * do — an Admin role, a suspended account — and `quiet` is for the ordinary case that
 * makes up most rows. A directory where thirty employees each wear a coloured pill teaches
 * the reader to ignore pills entirely, so the common value is deliberately the dullest.
 */
type Emphasis = 'brand' | 'positive' | 'attention' | 'critical' | 'quiet';

/*
 * Each style is a tint, a hairline ring, and — the part that does the work — a distinct
 * *text* colour. Fill alone is too coarse to separate five states at pill size; the letters
 * are what the eye actually reads, so `Approved` is green ink on green, `Rejected` red on
 * red, and neither depends on the reader distinguishing two pale backgrounds.
 */
const STYLES: Record<Emphasis, string> = {
  attention: 'bg-warning-50 text-warning-600 ring-warning-500/25',
  brand: 'bg-brand-50 text-brand-700 ring-brand-100',
  critical: 'bg-danger-50 text-danger-700 ring-danger-500/20',
  positive: 'bg-success-50 text-success-500 ring-success-500/25',
  quiet: 'bg-surface-subtle text-ink-500 ring-line-300',
};

/**
 * The emphasis each known value earns.
 *
 * One table for roles, account states, leave decisions, urgency, and attendance, because a
 * reader does not care which enum a value came from — they care whether it is fine, needs
 * attention, or is a problem. Keeping it in one place is also what stops `REJECTED` being
 * red in one table and grey in another.
 */
const EMPHASIS: Record<string, Emphasis> = {
  // Access level. Admin is the one worth noticing in a directory; employee is the norm.
  ADMIN: 'brand',
  HR: 'brand',
  EMPLOYEE: 'quiet',

  // Account state.
  ACTIVE: 'positive',
  PENDING: 'attention',
  SUSPENDED: 'critical',

  // Leave and announcement lifecycles.
  APPROVED: 'positive',
  // Approved leave somebody has asked to undo. Attention rather than positive: it is still
  // approved, but somebody is waiting on a decision about it.
  'CANCELLATION-REQUESTED': 'attention',
  CANCELLATION_REQUESTED: 'attention',
  REJECTED: 'critical',
  // Quiet, not critical. Nothing went wrong: the employee changed their mind.
  WITHDRAWN: 'quiet',
  CANCELLED: 'quiet',
  DRAFT: 'quiet',
  SCHEDULED: 'brand',
  LIVE: 'positive',
  ARCHIVED: 'quiet',

  // Where an announcement or event sits relative to today. Past is quiet, not critical:
  // something being over is its natural end, and it stays readable as a record.
  CURRENT: 'positive',
  UPCOMING: 'brand',
  PAST: 'quiet',

  // A poll. `CLOSED` is quiet rather than critical: the voting finished, which is what a
  // poll is supposed to do, and a red pill would read as though something had gone wrong.
  OPEN: 'positive',
  CLOSED: 'quiet',

  // Urgency.
  REGULAR: 'quiet',
  EMERGENCY: 'critical',

  // A day's attendance. `LATE` is attention rather than critical: it is a fact to notice,
  // not a failure, and colouring it red would make an ordinary morning look like an
  // incident.
  ON_TIME: 'positive',
  BUFFER: 'positive',
  LATE: 'attention',
  ABSENT: 'critical',
  ON_LEAVE: 'brand',
  HOLIDAY: 'quiet',
};

export interface EnumBadgeProps {
  /**
   * The value, in whatever case the caller happens to hold.
   *
   * Normalised here rather than at each call site: the API sends `ADMIN` while the client's
   * own session type lower-cases it to `admin`, and a component that only accepted one of
   * those would put a `.toUpperCase()` at half its usages.
   */
  value: string;
  /** Overrides the tone chosen from the value. Rarely needed. */
  emphasis?: Emphasis;
  /** A leading dot, for a status column where the pills sit in a vertical run. */
  dot?: boolean;
  className?: string;
}

/**
 * A pill that renders a persisted enum as readable text in a colour that matches what it
 * means.
 *
 * Takes the raw value rather than a label so a call site cannot drift from the contract:
 * there is exactly one place that decides `SUSPENDED` reads "Suspended" and looks red.
 */
export function EnumBadge({
  className,
  dot = false,
  emphasis,
  value,
}: EnumBadgeProps): React.JSX.Element {
  const key = value.toUpperCase();
  const tone = emphasis ?? EMPHASIS[key] ?? 'quiet';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ring-1',
        STYLES[tone],
        className,
      )}
    >
      {dot ? (
        // `currentColor` so the dot is always exactly the ink of its own label — one colour
        // per state to maintain instead of two that can fall out of step.
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
      ) : null}
      {humanizeEnum(key)}
    </span>
  );
}
