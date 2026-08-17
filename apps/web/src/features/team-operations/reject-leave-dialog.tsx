import { type FormEvent, useState } from 'react';

import closeDark from '@/assets/icons/close-dark.svg';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Textarea } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';

const MAX_COMMENT = 200;

export interface RejectLeaveDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (comment: string) => void;
}

export function RejectLeaveDialog({
  onClose,
  onConfirm,
  open,
}: RejectLeaveDialogProps): React.JSX.Element {
  const [comment, setComment] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onConfirm(comment);
    setComment('');
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Do You Want To Reject The Leave Application?"
      description="Please note that once Rejected it can’t be changed."
      size="md"
      className="bg-white"
      icon={
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-danger-50">
          <Icon src={closeDark} size={12} />
        </span>
      }
      footer={
        <>
          <Button variant="secondary" className="min-w-[130px]" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="reject-leave-form" className="min-w-[130px]">
            Yes
          </Button>
        </>
      }
    >
      <form id="reject-leave-form" onSubmit={handleSubmit}>
        <Field label="Add a comment">
          {(props) => (
            <div className="relative">
              <Textarea
                {...props}
                rows={4}
                maxLength={MAX_COMMENT}
                placeholder="Write comment here"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
              <span className="pointer-events-none absolute right-4 bottom-3 text-xs text-ink-400">
                {`${comment.length}/${MAX_COMMENT}`}
              </span>
            </div>
          )}
        </Field>
      </form>
    </Modal>
  );
}
