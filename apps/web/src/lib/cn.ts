type ClassValue = string | number | null | undefined | false | ClassValue[];

/**
 * Minimal class-name joiner. The app composes Tailwind classes from a small,
 * curated set of variants, so a full `clsx` + `tailwind-merge` pairing would be
 * an unnecessary dependency — conflicting utilities are avoided by construction.
 */
export function cn(...values: ClassValue[]): string {
  const out: string[] = [];

  for (const value of values) {
    if (!value && value !== 0) continue;

    if (Array.isArray(value)) {
      const nested = cn(...value);
      if (nested) out.push(nested);
      continue;
    }

    out.push(String(value));
  }

  return out.join(' ');
}
