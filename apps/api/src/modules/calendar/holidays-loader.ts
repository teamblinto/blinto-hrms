import type { IsoDate } from '@repo/types';
import { Between, type EntityManager } from 'typeorm';

import { AuditLogEntity, HolidayEntity } from '../../database/entities';
import type { AuditAction } from '../audit/audit.service';

export interface HolidayLine {
  date: IsoDate;
  name: string;
}

const isRealDate = (d: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);

/**
 * Parses a `date,name` CSV (header row optional, blank lines ignored; the name is everything
 * after the first comma, surrounding quotes removed). Throws with the line number on bad input.
 */
export function parseHolidayCsv(text: string): HolidayLine[] {
  const lines: HolidayLine[] = [];
  const seen = new Set<string>();

  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || (index === 0 && /^date\s*,\s*name$/i.test(line))) return;

    const comma = line.indexOf(',');
    const date = (comma < 0 ? line : line.slice(0, comma)).trim();
    const name = (comma < 0 ? '' : line.slice(comma + 1))
      .trim()
      .replace(/^"(.*)"$/, '$1')
      .trim();
    const where = `Line ${String(index + 1)}`;

    if (!isRealDate(date)) throw new Error(`${where}: "${date}" is not a YYYY-MM-DD date.`);
    if (!name || name.length > 150)
      throw new Error(`${where}: the name must be 1 to 150 characters.`);
    if (seen.has(date)) throw new Error(`${where}: ${date} appears twice.`);

    seen.add(date);
    lines.push({ date, name });
  });

  return lines;
}

export interface LoadResult {
  inserted: number;
  renamed: number;
  unchanged: number;
  deactivated: number;
}

/**
 * Upserts active holidays (one per date) and, with `replaceYear`, deactivates that year's active
 * holidays missing from the file. Idempotent: a second run with the same file changes nothing.
 * Audits `HOLIDAYS_LOADED_BY_SCRIPT` when something changed. Run inside a transaction.
 */
export async function loadHolidays(
  manager: EntityManager,
  lines: HolidayLine[],
  replaceYear?: number,
): Promise<LoadResult> {
  const holidays = manager.getRepository(HolidayEntity);
  const result: LoadResult = { inserted: 0, renamed: 0, unchanged: 0, deactivated: 0 };

  for (const line of lines) {
    const existing = await holidays.findOne({
      where: { holidayDate: line.date, isActive: true },
    });

    if (!existing) {
      await holidays.insert({ holidayDate: line.date, name: line.name, isActive: true });
      result.inserted += 1;
    } else if (existing.name !== line.name) {
      await holidays.update({ id: existing.id }, { name: line.name });
      result.renamed += 1;
    } else {
      result.unchanged += 1;
    }
  }

  if (replaceYear !== undefined) {
    const keep = new Set(lines.map((line) => line.date));
    const stale = (
      await holidays.find({
        where: {
          isActive: true,
          holidayDate: Between(`${String(replaceYear)}-01-01`, `${String(replaceYear)}-12-31`),
        },
      })
    ).filter((row) => !keep.has(row.holidayDate));

    for (const row of stale) await holidays.update({ id: row.id }, { isActive: false });
    result.deactivated = stale.length;
  }

  if (result.inserted + result.renamed + result.deactivated > 0) {
    const repository = manager.getRepository(AuditLogEntity);
    await repository.save(
      repository.create({
        actorUserId: null,
        action: 'HOLIDAYS_LOADED_BY_SCRIPT' satisfies AuditAction,
        entityType: 'holiday',
        entityId: null,
        newValues: { ...result, replaceYear: replaceYear ?? null },
      }),
    );
  }

  return result;
}
