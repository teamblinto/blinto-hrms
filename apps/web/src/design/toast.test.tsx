import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithApp } from '@/lib/test-utils';

import { TOAST_MS } from './toast';
import { useToast } from './toast-context';

function Say() {
  const toast = useToast();

  return (
    <input
      aria-label="message"
      onChange={(e) => {
        toast(e.currentTarget.value);
      }}
    />
  );
}

const toast = (m: string) => {
  fireEvent.change(screen.getByLabelText('message'), { target: { value: m } });
};

afterEach(() => {
  vi.useRealTimers();
});

describe('toast (ui.js:129)', () => {
  it('shows one message in a polite live region for 4 seconds', () => {
    vi.useFakeTimers();
    renderWithApp(<Say />);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    act(() => {
      toast('Draft saved');
    });
    expect(region).toHaveTextContent('Draft saved');
    act(() => {
      vi.advanceTimersByTime(TOAST_MS - 1000);
      toast('Draft discarded');
    });
    expect(region).toHaveTextContent('Draft discarded');
    expect(region).not.toHaveTextContent('Draft saved');
    act(() => {
      vi.advanceTimersByTime(TOAST_MS - 1);
    });
    expect(region).toHaveTextContent('Draft discarded');
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(region).toBeEmptyDOMElement();
  });
});
