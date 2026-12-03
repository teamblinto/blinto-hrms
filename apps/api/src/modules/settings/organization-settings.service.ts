import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { IsoDate, Minutes } from '@repo/types';
import { Repository } from 'typeorm';

import { businessDate, businessTime } from '../../common/time/business-date';
import { OrganizationSettingsEntity } from '../../database/entities';

/**
 * The single organisation-settings row (cached; it is DB-only in V2) and the business clock.
 * `today()` and `nowMinutes()` are the only places the API reads the wall clock for business
 * dates, so integration tests can freeze them.
 */
@Injectable()
export class OrganizationSettingsService {
  private cached: OrganizationSettingsEntity | null = null;

  constructor(
    @InjectRepository(OrganizationSettingsEntity)
    private readonly settings: Repository<OrganizationSettingsEntity>,
  ) {}

  private async get(): Promise<OrganizationSettingsEntity> {
    this.cached ??= await this.settings.findOne({ where: {} });

    if (!this.cached) {
      throw new InternalServerErrorException(
        'Organization settings are missing. Run the database seed.',
      );
    }

    return this.cached;
  }

  /** IANA timezone that anchors business dates. */
  async timezone(): Promise<string> {
    return (await this.get()).timezone;
  }

  async employeeCodePrefix(): Promise<string> {
    return (await this.get()).employeeCodePrefix;
  }

  /** Today's business date in the org timezone. */
  async today(): Promise<IsoDate> {
    return businessDate(await this.timezone());
  }

  /** Minutes since local midnight in the org timezone, seconds dropped. */
  async nowMinutes(): Promise<Minutes> {
    const [hours = 0, minutes = 0] = businessTime(await this.timezone())
      .split(':')
      .map(Number);

    return hours * 60 + minutes;
  }

  /** An instant as minutes since local midnight in the org timezone (floor; seconds dropped). */
  async minutesOf(at: Date): Promise<Minutes> {
    const [hours = 0, minutes = 0] = businessTime(await this.timezone(), at)
      .split(':')
      .map(Number);

    return hours * 60 + minutes;
  }
}
