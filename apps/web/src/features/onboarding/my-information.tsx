import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

import { Button } from '@/design/button';
import { Card } from '@/design/card';
import { Icon } from '@/design/icons';
import { useToast } from '@/design/toast-context';
import { useSession } from '@/features/auth';
import { cn } from '@/lib/cn';

import { useMyInformation } from './api';
import { InformationForm } from './information-form';
import { myInformationNote } from './information-parts';

/** "Personal information" on Profile (screens.js); `/profile?at=info` opens there. */
export function MyInformationCard(): React.JSX.Element | null {
  const [query] = useSearchParams();
  const toast = useToast();
  const card = useRef<HTMLDivElement>(null);
  const { data: info } = useMyInformation();
  const { user } = useSession();
  const here = query.get('at') === 'info' && !!info;

  useEffect(() => {
    if (here) card.current?.scrollIntoView({ block: 'start' });
  }, [here]);

  if (!info || user.isSystemAccount) return null;

  return (
    <div ref={card} style={{ scrollMarginTop: 80 }}>
      <Card title="Personal information">
        <InformationForm
          info={info}
          submit="Save changes"
          note={myInformationNote(info)}
          onSaved={(saved) => {
            toast(
              saved.status === 'CHECK' && info.status !== 'CHECK'
                ? 'Information saved. HR will check it.'
                : 'Information saved',
            );
          }}
        />
      </Card>
    </div>
  );
}

/** On the dashboard: HR asked again (`infoAlert`), or it was never filled in. */
export function InformationNotice({ className }: { className?: string }): React.JSX.Element | null {
  const { user } = useSession();
  const { data: info } = useMyInformation();
  if (!info || user.role === 'OWNER' || user.isSystemAccount) return null;
  const again = info.status === 'AGAIN';
  if (!again && info.status !== 'MISSING') return null;

  return (
    <div className={cn('call icheck', className)}>
      <Icon name="warning" size={16} />
      <span>
        <b>{again ? 'HR needs your information again.' : 'Fill in your information.'}</b>{' '}
        {again
          ? info.askedNote
          : 'HR needs your phone number, blood group, address and an emergency contact.'}
      </span>
      <span className="acts">
        <Button cls="sm pri" href="/profile?at=info">
          {again ? 'Update' : 'Fill in'}
        </Button>
      </span>
    </div>
  );
}
