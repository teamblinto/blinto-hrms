// Usage: pnpm --filter @repo/api exec tsx scripts/load-holidays.ts <file.csv> [--replace-year YYYY]
// CSV lines `date,name` (header optional). Upserts active holidays; `--replace-year` also
// deactivates that year's active holidays that are not in the file. Safe to run twice.
import 'dotenv/config';

import { readFileSync } from 'node:fs';

import { dataSource } from '../src/database/data-source';
import { loadHolidays, parseHolidayCsv } from '../src/modules/calendar/holidays-loader';

const USAGE = 'Usage: load-holidays.ts <file.csv> [--replace-year YYYY]';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = args.indexOf('--replace-year');
  const yearText = flag >= 0 ? args[flag + 1] : undefined;
  const rest = flag >= 0 ? [...args.slice(0, flag), ...args.slice(flag + 2)] : args;
  const [file] = rest;

  if (rest.length !== 1 || !file || (flag >= 0 && !/^\d{4}$/.test(yearText ?? ''))) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const lines = parseHolidayCsv(readFileSync(file, 'utf8'));
  const replaceYear = yearText ? Number(yearText) : undefined;

  if (replaceYear !== undefined && lines.some((line) => !line.date.startsWith(`${yearText}-`))) {
    console.error(
      `--replace-year ${String(yearText)}: every date in the file must be in that year.`,
    );
    process.exitCode = 1;
    return;
  }

  await dataSource.initialize();

  try {
    const result = await dataSource.transaction((manager) =>
      loadHolidays(manager, lines, replaceYear),
    );
    console.log(
      `Holidays: ${String(result.inserted)} added, ${String(result.renamed)} renamed, ` +
        `${String(result.unchanged)} unchanged, ${String(result.deactivated)} deactivated.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
