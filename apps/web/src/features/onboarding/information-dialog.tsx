import { fmt } from '@repo/domain';

import { type DialogRouteProps, useDialog } from '@/app/dialog-url';
import { Button } from '@/design/button';
import { Dialog } from '@/design/dialog';

import { usePersonInformation } from './api';
import { InformationRows, useApproveInformation } from './information-parts';

/** "Employee information" (`infocheck`, info.js): HR reads or checks it on the checklist. */
export default function InformationDialog({
  params,
  onClose,
}: DialogRouteProps): React.JSX.Element | null {
  const id = params.get('id');
  const dialog = useDialog();
  const { data: info } = usePersonInformation(id);
  const { approve, pending } = useApproveInformation(id ?? '');
  if (!id || !info?.fields) return null;
  const name = info.person.fullName;

  return (
    <Dialog
      title="Employee information"
      sub={info.sentOn ? `${name}, sent ${fmt(info.sentOn)}` : name}
      onClose={onClose}
      footer={
        info.canCheck ? (
          <>
            <Button href={dialog.href('again', { id })}>Ask again</Button>
            <Button
              cls="pri"
              disabled={pending}
              onClick={() => {
                approve(onClose);
              }}
            >
              Approve
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="infochk">
        <InformationRows info={info} />
      </div>
    </Dialog>
  );
}
