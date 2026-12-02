import { z } from 'zod';

// The CSP has no 'unsafe-eval' (ENGINEERING L8): stop zod probing `new Function` on the first
// parse, which the browser reports as a violation. Set here because this is the first parse.
z.config({ jitless: true });

const clientEnvironmentSchema = z.object({
  VITE_API_URL: z.union([z.url(), z.literal('')]).default(''),
});

const result = clientEnvironmentSchema.safeParse(import.meta.env);

if (!result.success) {
  throw new Error(`Invalid client environment: ${z.prettifyError(result.error)}`);
}

export const env = result.data;
