import { fmt } from '@repo/domain';

import { Call } from '@/design/call';
import { Card } from '@/design/card';
import { PageHead } from '@/design/page-head';
import { useToast } from '@/design/toast-context';
import { useSession } from '@/features/auth';
import { firstName } from '@/lib/first-name';

import { useMyInformation, useMyOnboarding } from './api';
import { InformationForm } from './information-form';
import { isDone, onlyRead, stepsOf } from './text';

/** The only page a new employee can open before their information is saved (info.js). */
export default function InformationPage(): React.JSX.Element | null {
  const { user } = useSession();
  const toast = useToast();
  const { data: info } = useMyInformation();
  const { data: first, isPending } = useMyOnboarding();
  if (!info || isPending) return null;

  const steps = first?.board ? stepsOf(first.board) : [];
  const more = !!first?.board && (!first.board.tasks.length || steps.some((t) => !isDone(t)));
  const read = steps.length > 0 && onlyRead(steps);

  return (
    <>
      <PageHead
        title={`Welcome to Blinto, ${firstName(user.fullName)}`}
        sub={`Fill in your information first. ${
          more
            ? `Then you ${read ? 'read the SOPs from HR' : 'finish your first day items'}, and the HRMS opens.`
            : 'Your other pages open as soon as you save it.'
        }`}
      />
      {info.remindedOn ? (
        <div className="obw infopage">
          <Call kind="warn">
            HR sent you a reminder on {fmt(info.remindedOn)}. Please fill in your information.
          </Call>
        </div>
      ) : null}
      <div className="stack infopage">
        <Card title="Your information">
          <InformationForm
            info={info}
            submit="Save and continue"
            // The session then opens the next page (routes.tsx).
            onSaved={() => {
              toast(
                more
                  ? `Information saved. Now ${read ? 'read the SOPs from HR' : 'finish your first day items'}.`
                  : 'Information saved. You can use the HRMS now.',
              );
            }}
          />
        </Card>
      </div>
    </>
  );
}
