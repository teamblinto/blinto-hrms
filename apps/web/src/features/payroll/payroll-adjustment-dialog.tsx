import { type FormEvent, useId, useState } from 'react';

import payrollIcon from '@/assets/icons/payroll.svg';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Input, Radio, SearchInput, Select, Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { ADJUSTMENT_TYPE_OPTIONS } from '@/data/fixtures';

export interface PayrollAdjustmentDialogProps {
  open: boolean;
  onClose: () => void;
  onApply: () => void;
}

export function PayrollAdjustmentDialog({
  onApply,
  onClose,
  open,
}: PayrollAdjustmentDialogProps): React.JSX.Element {
  const periodName = useId();
  const [type, setType] = useState('');
  const [period, setPeriod] = useState('current');

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onApply();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Payroll Adjustments"
      description="Record a manual modification to employee compensation."
      size="lg"
      icon={
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50">
          <Icon src={payrollIcon} size={20} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="payroll-adjustment-form">
            Apply Adjustment
          </Button>
        </>
      }
    >
      <form id="payroll-adjustment-form" onSubmit={handleSubmit} className="flex flex-col gap-6">
        <Field label="Employee">
          {(props) => (
            <SearchInput
              {...props}
              label="Search employee by name or ID"
              placeholder="Search by name or ID..."
              className="rounded-lg py-3 text-base"
            />
          )}
        </Field>

        <div className="grid gap-6 sm:grid-cols-2">
          <Field label="Adjustment Type">
            {(props) => (
              <Select
                {...props}
                required
                options={ADJUSTMENT_TYPE_OPTIONS}
                placeholder="Select type"
                value={type}
                onChange={(event) => setType(event.target.value)}
              />
            )}
          </Field>

          <Field label="Amount">
            {(props) => (
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-400">
                  $
                </span>
                <Input
                  {...props}
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  className="pl-8"
                />
              </div>
            )}
          </Field>
        </div>

        <fieldset className="rounded-lg bg-surface-subtle p-4">
          <legend className="px-1 text-base font-semibold text-ink-800">Effective Period</legend>
          <div className="mt-2 flex flex-wrap items-center gap-6">
            <Radio
              name={periodName}
              value="current"
              label="Current Cycle (Oct 1 - Oct 31)"
              checked={period === 'current'}
              onChange={() => setPeriod('current')}
            />
            <Radio
              name={periodName}
              value="next"
              label="Next Cycle (Nov 01 - Nov 30)"
              checked={period === 'next'}
              onChange={() => setPeriod('next')}
            />
          </div>
        </fieldset>

        <Field label="Reason / Notes">
          {(props) => (
            <Textarea
              {...props}
              rows={3}
              placeholder="Provide administrative justification for this adjustment..."
            />
          )}
        </Field>
      </form>
    </Modal>
  );
}
