import { MAX_FILE_BYTES, type FilePurpose, type FileRef } from '@repo/types';
import { useState } from 'react';

import { ApiError, uploadFile } from '@/lib/api-client';

import { Field } from './field';
import { useFieldAttrs } from './field-context';

const FILE_TYPE_MESSAGE = 'Attach an image or a PDF.';
const FILE_SIZE_MESSAGE = 'The file is larger than 5 MB.';

/** The client-side check, with the server's messages (app.js:166-168). */
function checkFile(file: File): string | null {
  if (!(
    file.type.startsWith('image/') ||
    file.type === 'application/pdf' ||
    /\.pdf$/i.test(file.name)
  ))
    return FILE_TYPE_MESSAGE;
  if (file.size > MAX_FILE_BYTES) return FILE_SIZE_MESSAGE;

  return null;
}

function FileInput({
  accept,
  disabled,
  onFile,
}: {
  accept: string | undefined;
  disabled: boolean;
  onFile: (f: File | undefined) => void;
}): React.JSX.Element {
  return (
    <input
      type="file"
      className="inp"
      accept={accept}
      disabled={disabled}
      {...useFieldAttrs()}
      onChange={(e) => {
        onFile(e.currentTarget.files?.[0]);
      }}
    />
  );
}

/**
 * A file field (leave.js:59-60, attendance.js:145): checks type and size, uploads at once
 * (`uploadFile`), then reads "Attached: {name}. Choose a file to replace it."
 */
export function FileField({
  label,
  purpose,
  value,
  onChange,
  help,
  optional,
  full,
  accept,
  subjectUserId,
  error,
}: {
  label: string;
  purpose: Exclude<FilePurpose, 'AVATAR'>;
  value: FileRef | null;
  onChange: (file: FileRef | null) => void;
  /** Shown while nothing is attached, e.g. "Only authorized HR staff can open it." */
  help?: string;
  optional?: boolean;
  full?: boolean;
  accept?: string;
  /** For exception evidence uploaded about someone else. */
  subjectUserId?: string;
  error?: string | undefined;
}): React.JSX.Element {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const bad = checkFile(file);
    setProblem(bad);
    if (bad) return;
    setBusy(true);
    try {
      onChange(await uploadFile(purpose, file, subjectUserId ? { subjectUserId } : {}));
    } catch (cause) {
      setProblem(cause instanceof ApiError ? cause.message : 'The file could not be uploaded.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Field
      label={label}
      optional={optional}
      full={full}
      error={problem ?? error}
      help={value ? `Attached: ${value.name}. Choose a file to replace it.` : help}
    >
      <FileInput
        accept={accept}
        disabled={busy}
        onFile={(f) => {
          void onFile(f);
        }}
      />
    </Field>
  );
}
