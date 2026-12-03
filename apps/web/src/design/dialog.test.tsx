import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { renderWithApp } from '@/lib/test-utils';

import { Button } from './button';
import { useConfirm } from './confirm-context';
import { Dialog } from './dialog';
import { Field, Input } from './field';

describe('Dialog (ui.js:127, app.js:106-115)', () => {
  it('focuses the first field, traps Tab and closes on Escape', async () => {
    const onClose = vi.fn();
    document.body.insertAdjacentHTML('afterbegin', '<div id="root"><button>Outside</button></div>');
    renderWithApp(
      <Dialog
        title="Event"
        sub="Add details"
        onClose={onClose}
        footer={<Button cls="pri">Save event</Button>}
      >
        <Field label="Event title">
          <Input />
        </Field>
      </Dialog>,
    );
    const user = userEvent.setup();
    const dialog = screen.getByRole('dialog', { name: 'Event' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByLabelText('Event title')).toHaveFocus();
    expect(document.getElementById('root')?.inert).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Save event' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Save event' })).toHaveFocus();
    const shellEscape = vi.fn();
    document.addEventListener('keydown', shellEscape);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(shellEscape).not.toHaveBeenCalled(); // the shell's drawer/menu handler (app.js:108)
    document.removeEventListener('keydown', shellEscape);
    document.getElementById('root')?.remove();
  });

  it('closes on a backdrop click but not on a click inside', async () => {
    const onClose = vi.fn();
    renderWithApp(
      <Dialog title="Details" onClose={onClose}>
        <p>Inside</p>
      </Dialog>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByText('Inside'));
    expect(onClose).not.toHaveBeenCalled();
    const back = document.querySelector('.back');
    if (back) await user.click(back);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function Asker({ onAnswer }: { onAnswer: (ok: boolean) => void }) {
  const confirm = useConfirm();

  return (
    <Button
      onClick={() => {
        void confirm({
          title: 'Clock out?',
          text: 'Your day ends at 5:00 PM.',
          yes: 'Clock out',
          cls: 'pri',
        }).then(onAnswer);
      }}
    >
      Ask
    </Button>
  );
}

describe('useConfirm (screens.js:153-156)', () => {
  it('resolves true on the confirming button and false on Cancel', async () => {
    const onAnswer = vi.fn();
    renderWithApp(<Asker onAnswer={onAnswer} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    const ask = screen.getByRole('alertdialog', { name: 'Clock out?' });
    expect(ask).toHaveAccessibleDescription('Your day ends at 5:00 PM.');
    expect(screen.getByRole('button', { name: 'Clock out' })).toHaveClass('btn', 'pri');
    await user.click(screen.getByRole('button', { name: 'Clock out' }));
    expect(onAnswer).toHaveBeenLastCalledWith(true);
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onAnswer).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
