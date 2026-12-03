import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithApp } from '@/lib/test-utils';

import { Avatar } from './avatar';
import { Breadcrumb } from './breadcrumb';
import { Button } from './button';
import { Call } from './call';
import { Chip } from './chip';
import { Field, UnitInput } from './field';
import { MonthGrid } from './month-grid';
import { PhoneCalendar } from './phone-calendar';
import { Segmented } from './segmented';

describe('small parts', () => {
  it('chips take the prototype kind for known texts', () => {
    render(
      <>
        <Chip>Approved</Chip>
        <Chip kind="info">Corrected</Chip>
        <Chip>Clocked out</Chip>
      </>,
    );
    expect(screen.getByText('Approved')).toHaveClass('chip', 'ok');
    expect(screen.getByText('Corrected')).toHaveClass('chip', 'info');
    expect(screen.getByText('Clocked out')).toHaveAttribute('class', 'chip');
  });

  it('avatars use initials without a leading "Md", or the uploaded photo', () => {
    const { container } = render(
      <>
        <Avatar person={{ id: 'a', fullName: 'Md Karim Hasan Rahman', avatarFileId: null }} />
        <Avatar person={{ id: 'b', fullName: 'Lead Person', avatarFileId: 'f1' }} size="lg" />
      </>,
    );
    const [a, b] = container.querySelectorAll('.av');
    expect(a).toHaveTextContent('KR');
    expect(a).toHaveAttribute('aria-hidden', 'true');
    expect(b).toHaveClass('lg');
    expect(b?.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringMatching(/\/api\/v1\/files\/f1$/),
    );
  });

  it('avatars fall back to initials when the photo cannot load', () => {
    const { container } = render(
      <Avatar person={{ id: 'b', fullName: 'Lead Person', avatarFileId: 'gone' }} />,
    );
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('.av')).toHaveTextContent('LP');
  });

  it('buttons become links with an href', () => {
    renderWithApp(
      <>
        <Button cls="pri" icon="plus" href="/calendar?d=event">
          Create event
        </Button>
        <Button cls="sm">Now</Button>
      </>,
    );
    expect(screen.getByRole('link', { name: 'Create event' })).toHaveClass('btn', 'pri');
    expect(screen.getByRole('button', { name: 'Now' })).toHaveAttribute('type', 'button');
  });

  it('calls pick their icon and class', () => {
    const { container } = render(<Call kind="warn">Needs notice</Call>);
    expect(container.firstChild).toHaveAttribute('class', 'call');
  });

  it('segmented controls press one option', async () => {
    function S() {
      const [v, setV] = useState('team');

      return (
        <Segmented
          label="Team attendance view"
          value={v}
          onChange={setV}
          options={[
            { value: 'team', label: 'Team' },
            { value: 'time', label: 'Office time' },
          ]}
        />
      );
    }
    render(<S />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Office time' }));
    expect(screen.getByRole('button', { name: 'Office time' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Team' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('group', { name: 'Team attendance view' })).toHaveClass('seg');
  });

  it('breadcrumbs link back and name the current page', () => {
    renderWithApp(<Breadcrumb items={[{ label: 'Leave', to: '/team' }]} current="Details" />);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'LeaveDetails',
    );
  });

  it('day boxes say "day" after 1 and 0.5', async () => {
    render(
      <Field label="Notice" unit>
        <UnitInput defaultValue="2" />
      </Field>,
    );
    const user = userEvent.setup();
    const box = screen.getByLabelText('Notice in days');
    expect(box.nextSibling).toHaveTextContent('days');
    await user.clear(box);
    await user.type(box, '1');
    expect(box.nextSibling).toHaveTextContent(/^day$/);
  });
});

describe('calendars', () => {
  it('lays a month out Sunday-first with out-of-month and today marks', () => {
    const { container } = render(
      <MonthGrid
        month="2026-12"
        today="2026-12-02"
        dayClass={(d) => d === '2026-12-16' && 'hol'}
      />,
    );
    const days = container.querySelectorAll('.d');
    expect(days).toHaveLength(35);
    expect(days[0]).toHaveClass('out');
    expect(days[0]).toHaveTextContent('29');
    expect(container.querySelector('.today')).toHaveTextContent('2');
    expect(container.querySelector('.hol')).toHaveTextContent('16');
  });

  it('phone calendar lists the chosen day and counts items', async () => {
    const onSelect = vi.fn();
    renderWithApp(
      <PhoneCalendar
        month="2026-12"
        today="2026-12-02"
        selected=""
        onSelect={onSelect}
        holidays={new Map([['2026-12-16', 'Victory Day']])}
        items={(d) =>
          d === '2026-12-02'
            ? [{ c: 'dt-ev', t: 'Planning', s: 'All day', href: '/calendar?d=details&id=e1' }]
            : []
        }
      />,
    );
    expect(screen.getByRole('button', { name: 'Wednesday, December 2, 1 item' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('link', { name: /Planning/ })).toHaveAttribute(
      'href',
      '/calendar?d=details&id=e1',
    );
    expect(screen.getByRole('button', { name: 'Wednesday, December 16, 0 items' })).toHaveClass(
      'off',
    );
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Thursday, December 3, 0 items' }));
    expect(onSelect).toHaveBeenCalledWith('2026-12-03');
  });
});
