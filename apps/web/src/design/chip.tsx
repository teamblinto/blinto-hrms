import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export type ChipKind = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';

/** Default kinds by text (`CHIP`, ui.js:107). */
const CHIP: Partial<Record<string, ChipKind>> = {
  Approved: 'ok',
  'On time': 'ok',
  'Clocked in': 'ok',
  'Pending manager': 'warn',
  Pending: 'warn',
  Rejected: 'bad',
};

/** `chip()` (ui.js:108). Without `kind`, the prototype's text → kind map applies. */
export function Chip({
  kind,
  children,
}: {
  kind?: ChipKind;
  children: ReactNode;
}): React.JSX.Element {
  const k = kind ?? (typeof children === 'string' ? CHIP[children] : undefined);

  return <span className={cn('chip', k !== 'neutral' && k)}>{children}</span>;
}
