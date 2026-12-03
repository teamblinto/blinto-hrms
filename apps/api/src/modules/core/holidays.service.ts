import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isOff, workingDays } from '@repo/domain';
import type { Holiday, IsoDate } from '@repo/types';
import { Between, Repository } from 'typeorm';

import { HolidayEntity } from '../../database/entities';

/** Active holidays and the working-day calendar (weekend = Saturday and Sunday). */
@Injectable()
export class HolidaysService {
  constructor(
    @InjectRepository(HolidayEntity) private readonly holidays: Repository<HolidayEntity>,
  ) {}

  /** Active holidays in [from, to], date order. */
  async holidaysBetween(from: IsoDate, to: IsoDate): Promise<Holiday[]> {
    const rows = await this.holidays.find({
      where: { isActive: true, holidayDate: Between(from, to) },
      order: { holidayDate: 'ASC' },
    });

    return rows.map((row) => ({ date: row.holidayDate, name: row.name }));
  }

  /** Date → holiday name for [from, to]; satisfies `@repo/domain`'s `HolidayLookup`. */
  async lookup(from: IsoDate, to: IsoDate): Promise<Map<IsoDate, string>> {
    return new Map((await this.holidaysBetween(from, to)).map((h) => [h.date, h.name]));
  }

  async isOff(date: IsoDate): Promise<boolean> {
    return isOff(date, await this.lookup(date, date));
  }

  /** Working dates in [from, to] (capped at 400 days, like `eachDay`). */
  async workingDays(from: IsoDate, to: IsoDate): Promise<IsoDate[]> {
    return workingDays(from, to, await this.lookup(from, to));
  }
}
