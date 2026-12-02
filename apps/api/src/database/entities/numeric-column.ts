import type { ValueTransformer } from 'typeorm';

/** pg returns `numeric` as a string; map it to a JS number (values here are small day counts). */
export const numericColumn: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => (value === null ? null : Number(value)),
};
