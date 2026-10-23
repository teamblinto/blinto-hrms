import type {
  AttendanceScore,
  LeaveScore,
  ScoreAdjustment,
  ScoreCriterion,
  ScoreCriterionLine,
  ScoreType,
} from '@repo/types';
import { type FormEvent, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import {
  useCreateScoreAdjustment,
  useRemoveScoreAdjustment,
  useScoreAdjustments,
  useUpdateScoreAdjustment,
} from '@/data/queries';
import { ApiError } from '@/lib/api-client';
import { formatMonth } from '@/lib/format';

import { COUNT_LABELS, CRITERION_LABELS, deductionLabel } from './score-labels';

export interface ScoreAdjustmentDialogProps {
  scoreType: ScoreType;
  /** The score as the list last read it; the dialog refreshes along with the list. */
  score: AttendanceScore | LeaveScore;
  onClose: () => void;
}

/**
 * Correcting one person's score for one month, deduction by deduction. Administrators only.
 *
 * Each deduction is shown as calculated and as it stands, so the administrator is always
 * adjusting against the number the records produced rather than against a previous
 * correction. Saving never touches those records: it overrides what the one deduction takes
 * off, with a reason, and resetting removes the override. The server enforces all of it --
 * this screen only asks.
 */
export function ScoreAdjustmentDialog({
  onClose,
  score,
  scoreType,
}: ScoreAdjustmentDialogProps): React.JSX.Element {
  const adjustments = useScoreAdjustments({
    scoreType,
    month: score.month,
    userId: score.employee.id,
  });
  const [editing, setEditing] = useState<ScoreCriterion | null>(null);

  const byCriterion = new Map(
    (adjustments.data ?? []).map((adjustment) => [adjustment.criterion, adjustment]),
  );
  /*
   * The missing-handover deduction is disabled and always counts nothing; it is listed only
   * when an administrator's adjustment from before is still on it, so that can be removed.
   */
  const lines = (score.criteria as ScoreCriterionLine[]).filter(
    (line) => line.criterion !== 'MISSING_HANDOVER' || line.adjusted,
  );

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Adjust ${scoreType === 'ATTENDANCE' ? 'attendance' : 'leave'} score`}
      description={`${score.employee.fullName} · ${formatMonth(score.month)}. Attendance and leave records are not changed; each adjustment overrides one deduction -- its count, its points, or both -- and is recorded with your reason.`}
    >
      <div className="flex flex-col gap-4">
        <p className="flex flex-wrap items-baseline gap-2 text-sm text-ink-500">
          <span className="text-2xl font-bold text-ink-900 tabular-nums">{score.score}</span>
          {score.adjusted ? (
            <span>adjusted · calculated {score.calculatedScore}</span>
          ) : (
            <span>as calculated</span>
          )}
        </p>

        <ul className="flex flex-col gap-3">
          {lines.map((line) => (
            <li key={line.criterion} className="rounded-xl border border-line-300 p-4">
              <CriterionRow
                line={line}
                adjustment={byCriterion.get(line.criterion) ?? null}
                editing={editing === line.criterion}
                loading={adjustments.isPending}
                onEdit={() => setEditing(line.criterion)}
                onDone={() => setEditing(null)}
                scoreType={scoreType}
                score={score}
              />
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

interface CriterionRowProps {
  line: ScoreCriterionLine;
  adjustment: ScoreAdjustment | null;
  editing: boolean;
  loading: boolean;
  onEdit: () => void;
  onDone: () => void;
  scoreType: ScoreType;
  score: AttendanceScore | LeaveScore;
}

function CriterionRow({
  adjustment,
  editing,
  line,
  loading,
  onDone,
  onEdit,
  score,
  scoreType,
}: CriterionRowProps): React.JSX.Element {
  const toast = useToast();
  const remove = useRemoveScoreAdjustment();
  const label = CRITERION_LABELS[line.criterion];

  async function reset(): Promise<void> {
    if (!adjustment) {
      return;
    }

    try {
      await remove.mutateAsync(adjustment.id);
      toast.success('Adjustment removed', {
        description: `${label} is back to its calculated ${String(line.calculatedCount)} · ${deductionLabel(line.calculatedDeduction)}.`,
      });
    } catch (cause) {
      toast.error('Not removed', {
        description: cause instanceof ApiError ? cause.message : 'Could not remove it.',
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-800">
            {label}
            {line.adjusted ? <Badge tone="brand">Adjusted</Badge> : null}
          </p>
          <p className="mt-1 text-sm text-ink-500 tabular-nums">
            Calculated {line.calculatedCount} · {deductionLabel(line.calculatedDeduction)}
            {line.adjusted
              ? ` → now ${String(line.count)} · ${deductionLabel(line.deduction)}`
              : ''}
          </p>
          {adjustment ? (
            <p className="mt-1 text-xs text-ink-400">
              “{adjustment.reason}” — {adjustment.adjustedBy?.fullName ?? 'an administrator'}
            </p>
          ) : null}
        </div>

        {editing ? null : (
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={loading} onClick={onEdit}>
              {adjustment ? 'Change' : 'Adjust'}
            </Button>
            {adjustment ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={remove.isPending}
                onClick={() => void reset()}
              >
                Reset
              </Button>
            ) : null}
          </div>
        )}
      </div>

      {editing ? (
        <AdjustmentForm
          line={line}
          adjustment={adjustment}
          scoreType={scoreType}
          score={score}
          onDone={onDone}
        />
      ) : null}
    </div>
  );
}

interface AdjustmentFormProps {
  line: ScoreCriterionLine;
  adjustment: ScoreAdjustment | null;
  scoreType: ScoreType;
  score: AttendanceScore | LeaveScore;
  onDone: () => void;
}

function AdjustmentForm({
  adjustment,
  line,
  onDone,
  score,
  scoreType,
}: AdjustmentFormProps): React.JSX.Element {
  const toast = useToast();
  const create = useCreateScoreAdjustment();
  const update = useUpdateScoreAdjustment();
  // A new adjustment starts as a waiver -- none of them, nothing taken off -- which is what
  // most corrections are. An existing one starts where it was left.
  const [count, setCount] = useState(String(adjustment ? line.count : 0));
  const [deduction, setDeduction] = useState(String(adjustment?.adjustedDeduction ?? 0));
  // Once the points are typed by hand they are the administrator's, and a later change to
  // the count no longer reprices them.
  const [pointsTouched, setPointsTouched] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const saving = create.isPending || update.isPending;

  function changeCount(next: string): void {
    setCount(next);

    const parsed = Number(next);

    if (!pointsTouched && next !== '' && Number.isInteger(parsed) && parsed >= 0) {
      setDeduction(String(Math.min(100, parsed * line.pointsEach)));
    }
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    const adjustedDeduction = Number(deduction);
    // The calculated count is stored as "not overridden", so the record only claims a
    // correction when there is one.
    const adjustedCount = Number(count) === line.calculatedCount ? null : Number(count);

    try {
      const result = adjustment
        ? await update.mutateAsync({
            id: adjustment.id,
            body: { adjustedDeduction, adjustedCount, reason },
          })
        : await create.mutateAsync({
            userId: score.employee.id,
            scoreType,
            month: score.month,
            criterion: line.criterion,
            adjustedDeduction,
            ...(adjustedCount === null ? {} : { adjustedCount }),
            reason,
          });

      toast.success('Score adjusted', {
        description: `${score.employee.fullName}'s score is now ${String(result.score.score)}.`,
      });
      onDone();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not save the adjustment.');
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="flex flex-col gap-3">
      {error ? (
        <p role="alert" className="rounded-lg bg-danger-50 px-3 py-2 text-sm text-danger-700">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Field
          label={COUNT_LABELS[line.criterion]}
          hint={`Calculated ${String(line.calculatedCount)}. ${String(line.pointsEach)} points each.`}
          className="sm:w-64"
        >
          {(props) => (
            <Input
              {...props}
              type="number"
              min={0}
              max={100}
              step={1}
              required
              value={count}
              onChange={(event) => changeCount(event.target.value)}
            />
          )}
        </Field>
        <Field label="Deduction (points)" className="sm:w-48">
          {(props) => (
            <Input
              {...props}
              type="number"
              min={0}
              max={100}
              step={1}
              required
              value={deduction}
              onChange={(event) => {
                setPointsTouched(true);
                setDeduction(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <Field label="Reason">
        {(props) => (
          <Textarea
            {...props}
            rows={2}
            required
            minLength={3}
            maxLength={300}
            placeholder="Why the calculated figure is wrong, e.g. the absence was an approved site visit."
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? 'Saving…' : 'Save adjustment'}
        </Button>
        <Button variant="secondary" size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
