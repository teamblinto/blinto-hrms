import { type PropsWithChildren, useCallback, useId, useState } from 'react';

import { Button } from './button';
import { type ConfirmOptions, ConfirmContext } from './confirm-context';
import { DialogFrame } from './dialog';

/** The confirm alertdialog (screens.js:153-156), driven by `useConfirm()`. */
export function ConfirmProvider({ children }: PropsWithChildren): React.JSX.Element {
  const [asking, setAsking] = useState<{ o: ConfirmOptions; done: (ok: boolean) => void } | null>(
    null,
  );
  const titleId = useId();
  const textId = useId();

  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setAsking({ o, done: resolve });
      }),
    [],
  );

  const answer = (ok: boolean) => {
    asking?.done(ok);
    setAsking(null);
  };

  return (
    <ConfirmContext value={confirm}>
      {children}
      {asking ? (
        <DialogFrame
          className="dlg ask"
          role="alertdialog"
          labelledBy={titleId}
          describedBy={textId}
          onClose={() => {
            answer(false);
          }}
        >
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              answer(true);
            }}
          >
            <h2 id={titleId}>{asking.o.title}</h2>
            <p id={textId}>{asking.o.text}</p>
            <footer>
              <Button
                onClick={() => {
                  answer(false);
                }}
              >
                Cancel
              </Button>
              <Button cls={asking.o.cls ?? 'danger'} type="submit">
                {asking.o.yes}
              </Button>
            </footer>
          </form>
        </DialogFrame>
      ) : null}
    </ConfirmContext>
  );
}
