import type { ApiHealthResponse } from '@repo/types';
import { joinUrl } from '@repo/utils';

import { env } from './env';

export async function getApiHealth(signal?: AbortSignal): Promise<ApiHealthResponse> {
  const response = await fetch(joinUrl(env.VITE_API_URL, '/api/v1/health'), {
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Health request failed with status ${response.status}`);
  }

  return (await response.json()) as ApiHealthResponse;
}
