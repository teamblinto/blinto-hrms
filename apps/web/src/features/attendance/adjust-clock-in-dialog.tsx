import type { AttendanceStatus } from '@repo/types';
import { type FormEvent, useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast-context';
import { useAdjustClockIn, useDirectory, useEmployeeAttendance } from '@/data/queries';
import { can } from '@/features/auth/permissions';
import { useCurrentUser } from '@/features/auth/session-context';
import { ApiError } from '@/lib/api-client';

/** How a day reads once its clock-in is set. */
const STATUS_WORDS: Partial<Record<AttendanceStatus, string>> = {
  ON_TIME: 'on time',
  BUFFER: 'within the grace period',
  LATE: 'late',
};

/** Today on the reader's own calendar, `YYYY-MM-DD`. */
function localToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

export interface AdjustClockInDialogProps {
  onClose: () => void;
}

/**
 * Setting when somebody clocked in: who, which day, what time. Nothing else -- no reason is
 * asked for, by request; the audit log keeps the before and after and who changed it.
 *
 * The day's current clock-in is shown beside the form when the reader may see it, so the
 * change is made against what is there. The server judges the day again by that day's rules,
 * and the confirmation says how it now reads.
 */
export function AdjustClockInDialog({ onClose }: AdjustClockInDialogProps): React.JSX.Element {
  const viewer = useCurrentUser();
  const toast = useToast();
  const adjust = useAdjustClockIn();
  const directory = useDirectory();
  const employeeId = useId();
  const [userId, setUserId] = useState('');
  const [date, setDate] = useState(localToday);
  const [time, setTime] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Only for a reader who may see a colleague's days; the form works without it.
  const current = useEmployeeAttendance(
    userId,
    date,
    date,
    can(viewer, 'attendance:read:any') && userId !== '' && date !== '',
  );
  const day = current.data?.find((entry) => entry.attendanceDate === date) ?? null;
  const people = directory.data ?? [];
  const person = people.find((entry) => entry.id === userId);

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);

    try {
      const result = await adjust.mutateAsync({ userId, date, time });
      const reads = result.attendanceStatus ? STATUS_WORDS[result.attendanceStatus] : undefined;

      toast.success('Clock-in updated', {
        description: `${person?.fullName ?? 'Their'} clock-in is now ${
          result.firstClockInAt ? CLOCK.format(new Date(result.firstClockInAt)) : time
        }${reads ? `, ${reads}` : ''}.`,
      });
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not update the clock-in.');
    }
  }

  return (
    <Modal open onClose={onClose} title="Adjust clock-in" size="sm">
      <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-danger-50 px-3 py-2 text-sm font-medium text-danger-700"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor={employeeId} className="text-sm font-medium text-ink-700">
            Employee
          </label>
          <Select
            id={employeeId}
            required
            value={userId}
            onChange={(event) => setUserId(event.target.value)}
            placeholder={directory.isPending ? 'Loading…' : 'Choose an employee'}
            options={people.map((entry) => ({ value: entry.id, label: entry.fullName }))}
          />
          {directory.isError ? (
            <p className="text-xs text-danger-700">
              The employee list could not be loaded. Seeing it needs access to the employee
              directory, which an administrator can grant in Permissions.
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date">
            {(props) => (
              <Input
                {...props}
                type="date"
                required
                max={localToday()}
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            )}
          </Field>
          <Field label="Clock-in time">
            {(props) => (
              <Input
                {...props}
                type="time"
                required
                value={time}
                onChange={(event) => setTime(event.target.value)}
              />
            )}
          </Field>
        </div>

        {userId && can(viewer, 'attendance:read:any') ? (
          <p className="text-sm text-ink-500" role="status">
            {current.isPending
              ? 'Checking that day…'
              : day?.firstClockInAt
                ? `Currently clocked in at ${CLOCK.format(new Date(day.firstClockInAt))}${
                    day.attendanceStatus && STATUS_WORDS[day.attendanceStatus]
                      ? `, ${STATUS_WORDS[day.attendanceStatus] ?? ''}`
                      : ''
                  }.`
                : 'No clock-in recorded that day.'}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={adjust.isPending || !userId || !date || !time}>
            {adjust.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
