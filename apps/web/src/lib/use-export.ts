import { useCallback, useState } from 'react';

import { ApiError } from '@/lib/api-client';

export interface ExportState {
  /** Starts the download. Never rejects -- failures land in `error` instead. */
  run: (download: () => Promise<void>) => void;
  isPending: boolean;
  error: string | null;
}

/**
 * Drives an export button: a pending flag while the file is being built, and a message if
 * it fails.
 *
 * Deliberately not a mutation. There is nothing to invalidate and nothing to cache -- the
 * result leaves the application entirely -- so all a caller needs is "is it working" and
 * "did it fail", which is what this holds.
 */
export function useExport(): ExportState {
  const [isPending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback((download: () => Promise<void>) => {
    setError(null);
    setPending(true);

    download()
      .catch((cause: unknown) => {
        setError(
          cause instanceof ApiError ? cause.message : 'Could not build the export. Please retry.',
        );
      })
      .finally(() => {
        setPending(false);
      });
  }, []);

  return { run, isPending, error };
}
