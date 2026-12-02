type ClassValue = string | number | null | undefined | false | ClassValue[];

/** Joins class names, skipping falsy values (the prototype's `${x ? 'cls' : ''}` pattern). */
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
