import type { Holiday } from '@repo/types';

const isRealDate = (d: string): boolean =>
  !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) &&
  new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/**
 * "Add many at once" (app.js:186-196): one holiday per line, a date then the name, split by a
 * comma, tab, semicolon or spaces. Dates as YYYY-MM-DD or DD/MM/YYYY. `bad` = 1-based lines.
 */
export function parseHolidayLines(text: string): { lines: Holiday[]; bad: number[] } {
  const lines: Holiday[] = [];
  const bad: number[] = [];
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((l, i) => {
      const m = /^(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})(?:\s*[,\t;]\s*|\s+)(.+)$/.exec(l);
      if (!m?.[1] || !m[2]) return void bad.push(i + 1);
      let date = m[1];
      if (date.includes('/')) {
        const [dd = '', mm = '', yy = ''] = date.split('/');
        date = `${yy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
      }
      const name = m[2].trim();
      if (!isRealDate(date) || name.length > 150) return void bad.push(i + 1);
      lines.push({ date, name });
    });
  return { lines, bad };
}
