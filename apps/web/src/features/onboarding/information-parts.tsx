import { fmt } from '@repo/domain';
import type { InformationState, MyInformation, PersonInformation } from '@repo/types';

import { useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Call } from '@/design/call';
import { Card } from '@/design/card';
import { useConfirm } from '@/design/confirm-context';
import { Icon } from '@/design/icons';
import { useToast } from '@/design/toast-context';
import { errorText } from '@/lib/api-client';
import { runSave } from '@/lib/run-save';

import { useInformationStep, usePersonInformation } from './api';

/** `infoRows` (info.js) */
export function InformationRows({ info }: { info: MyInformation }): React.JSX.Element {
  const x = info.fields;
  const rows: [string, string | null | undefined][] = [
    ['Phone number', info.phone],
    ['Blood group', x?.bloodGroup],
    ['Date of birth', x && fmt(x.birthDate)],
    ['Emergency phone number', x?.emergencyPhone],
    ['Relation', x?.relation],
    ['Address', x?.address],
  ];

  return (
    <dl className="body persinfo">
      {rows.map(([dt, dd]) => (
        <div key={dt}>
          <dt>{dt}</dt>
          <dd>{dd ?? <span className="small">None</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** For the person: where their information stands (`myInfoNote`). */
export function myInformationNote(info: InformationState): React.JSX.Element | null {
  if (info.status === 'AGAIN')
    return <Call kind="warn">HR asked you to change this: {info.askedNote}</Call>;
  if (info.status === 'CHECK') return <Call kind="info">HR is checking your information.</Call>;

  return null;
}

/** "Remind" (`remindBtn`): the person sees it in the Inbox and on their information page. */
export function RemindButton({ info }: { info: PersonInformation }): React.JSX.Element | null {
  const confirm = useConfirm();
  const toast = useToast();
  const step = useInformationStep(info.person.id);
  if (!info.canRemind) return null;
  const name = info.person.fullName;

  return (
    <Button
      cls="sm"
      aria-label={`Remind ${name} to fill in their information`}
      disabled={step.isPending}
      onClick={() => {
        void confirm({
          title: 'Send a reminder?',
          text: `${name} gets an Inbox message, and sees the reminder on their information page.`,
          yes: 'Send reminder',
          cls: 'pri',
        }).then((yes) => {
          if (!yes) return;
          runSave(
            step,
            { step: 'remind' },
            {
              onSuccess: () => {
                toast(`Reminder sent to ${name}`);
              },
              onError: (cause) => {
                toast(errorText(cause));
              },
            },
          );
        });
      }}
    >
      {info.remindedOn ? 'Remind again' : 'Remind'}
    </Button>
  );
}

/** "Approve" for HR, on the member page and in the dialog. */
export function useApproveInformation(id: string) {
  const toast = useToast();
  const step = useInformationStep(id);

  return {
    pending: step.isPending,
    approve: (then?: () => void) => {
      runSave(
        step,
        { step: 'approve' },
        {
          onSuccess: () => {
            then?.();
            toast('Information approved');
          },
          onError: (cause) => {
            toast(errorText(cause));
          },
        },
      );
    },
  };
}

/** For HR: the check itself, or what was asked (`infoCheck`). */
function Check({ info }: { info: PersonInformation }): React.JSX.Element | null {
  const dialog = useDialog();
  const { approve, pending } = useApproveInformation(info.person.id);
  if (info.canCheck)
    return (
      <div className="call info icheck">
        <Icon name="info" size={16} />
        <span>
          <b>Check this information.</b> {info.person.fullName} sent it
          {info.sentOn ? ` on ${fmt(info.sentOn)}` : ''}.
        </span>
        <span className="acts">
          <Button cls="sm" href={dialog.href('again', { id: info.person.id })}>
            Ask again
          </Button>
          <Button
            cls="sm pri"
            disabled={pending}
            onClick={() => {
              approve();
            }}
          >
            Approve
          </Button>
        </span>
      </div>
    );
  if (info.status === 'AGAIN')
    return (
      <Call kind="warn">
        Asked for it again{info.askedOn ? ` on ${fmt(info.askedOn)}` : ''}: {info.askedNote}
      </Call>
    );
  if (info.status === 'CHECK') return <Call kind="info">Waiting for a check by HR or Admin.</Call>;

  return null;
}

/** "Personal information" on a team member's page (`infoCard`); nothing without the right. */
export function InformationCard({ userId }: { userId: string }): React.JSX.Element | null {
  const { data: info } = usePersonInformation(userId);
  if (!info) return null;
  const check = <Check info={info} />;

  return (
    <div className="grid">
      <Card title="Personal information">
        {info.fields ? (
          <>
            {info.canCheck || info.status === 'AGAIN' || info.status === 'CHECK' ? (
              <div className="body icbody">{check}</div>
            ) : null}
            <InformationRows info={info} />
            {info.approvedByName && info.approvedOn ? (
              <div className="foot">
                Approved by {info.approvedByName}, {fmt(info.approvedOn)}
              </div>
            ) : null}
          </>
        ) : (
          <div className="body">
            <div className="call icheck">
              <Icon name="warning" size={16} />
              <span>
                {info.person.fullName} has not filled in their information yet.
                {info.locked ? " They can't use the other pages until they do." : ''}
                {info.remindedOn ? ` Reminded on ${fmt(info.remindedOn)}.` : ''}
              </span>
              <span className="acts">
                <RemindButton info={info} />
              </span>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
