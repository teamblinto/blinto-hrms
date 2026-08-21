import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useToast } from './toast-context';
import { ToastProvider } from './toast-provider';

/** A bare consumer, so these test the toast system rather than a screen that happens to use it. */
function Harness(): React.JSX.Element {
  const toast = useToast();

  return (
    <div>
      <button
        type="button"
        onClick={() => toast.success('Leave approved', { description: 'Imran has been notified.' })}
      >
        raise success
      </button>
      <button
        type="button"
        onClick={() => toast.error('That failed', { description: 'Try again.' })}
      >
        raise error
      </button>
      <button type="button" onClick={() => toast.info('Heads up')}>
        raise info
      </button>
    </div>
  );
}

function renderHarness(): void {
  render(
    <ToastProvider>
      <Harness />
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('toasts', () => {
  it('shows a confirmation with its detail', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHarness();

    await user.click(screen.getByRole('button', { name: 'raise success' }));

    expect(await screen.findByText('Leave approved')).toBeInTheDocument();
    expect(screen.getByText('Imran has been notified.')).toBeInTheDocument();
  });

  it('announces a failure assertively and a confirmation politely', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHarness();

    await user.click(screen.getByRole('button', { name: 'raise error' }));
    // `alert` cuts across whatever a screen reader is saying, which is right for a failure
    // and rude for "Saved" -- so the two tones must not share a role.
    expect(await screen.findByRole('alert')).toHaveTextContent('That failed');

    await user.click(screen.getByRole('button', { name: 'raise success' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Leave approved');
  });

  it('dismisses itself after its time is up', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHarness();

    await user.click(screen.getByRole('button', { name: 'raise info' }));
    expect(await screen.findByText('Heads up')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3_500);
    });

    await waitFor(() => {
      expect(screen.queryByText('Heads up')).not.toBeInTheDocument();
    });
  });

  it('draws a countdown tied to the same duration as the dismissal', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHarness();

    await user.click(screen.getByRole('button', { name: 'raise success' }));
    const title = await screen.findByText('Leave approved');

    const bar = title.closest('[role="status"]')?.querySelector('.toast-timer');
    expect(bar).not.toBeNull();
    // Tied to the same 3s the dismissal uses, so the bar cannot empty early or run on after
    // the toast has gone.
    expect((bar as HTMLElement).style.animation).toContain('3000ms');
    expect((bar as HTMLElement).style.animationPlayState).toBe('running');
  });

  it('freezes the countdown while the pointer rests on the toast', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHarness();

    await user.click(screen.getByRole('button', { name: 'raise success' }));
    const title = await screen.findByText('Leave approved');

    await user.hover(title);

    const bar = title.closest('[role="status"]')?.querySelector('.toast-timer');
    // The bar and the dismissal have to pause together, or the line empties while the toast
    // is still on screen.
    expect((bar as HTMLElement).style.animationPlayState).toBe('paused');
  });

  it('can be dismissed by hand before it expires', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHarness();

    await user.click(screen.getByRole('button', { name: 'raise success' }));
    await screen.findByText('Leave approved');

    await user.click(screen.getByRole('button', { name: /dismiss: leave approved/i }));

    await waitFor(() => {
      expect(screen.queryByText('Leave approved')).not.toBeInTheDocument();
    });
  });

  it('holds a toast while the pointer rests on it', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHarness();

    await user.click(screen.getByRole('button', { name: 'raise info' }));
    const toast = await screen.findByText('Heads up');

    await user.hover(toast);

    // Well past its 5s life. The first implementation used one `setTimeout` per toast, which
    // cannot be paused, so this is the assertion that would have caught it.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });

    expect(screen.getByText('Heads up')).toBeInTheDocument();

    // And it leaves once the pointer does.
    await user.unhover(toast);
    act(() => {
      vi.advanceTimersByTime(3_500);
    });

    await waitFor(() => {
      expect(screen.queryByText('Heads up')).not.toBeInTheDocument();
    });
  });

  it('keeps at most three on screen', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderHarness();

    for (let index = 0; index < 5; index += 1) {
      await user.click(screen.getByRole('button', { name: 'raise info' }));
    }

    await waitFor(() => {
      expect(screen.getAllByText('Heads up')).toHaveLength(3);
    });
  });
});
