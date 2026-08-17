import { z } from 'zod';

const clientEnvironmentSchema = z.object({
  VITE_API_URL: z.union([z.url(), z.literal('')]).default(''),
  VITE_APP_NAME: z.string().trim().min(1).default('Production Monorepo'),
});

const result = clientEnvironmentSchema.safeParse(import.meta.env);

if (!result.success) {
  throw new Error(`Invalid client environment: ${z.prettifyError(result.error)}`);
}

export const env = result.data;
