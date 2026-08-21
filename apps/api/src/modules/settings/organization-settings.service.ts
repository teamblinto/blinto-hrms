import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationSettings } from '@repo/types';
import { Repository } from 'typeorm';

import { OrganizationSettingsEntity } from '../../database/entities';

/**
 * Reads the single organisation-settings row.
 *
 * Almost every request needs the timezone -- it decides what "today" means -- so the row
 * is cached in memory after the first read and the cache is dropped on update. The table
 * holds exactly one row for the lifetime of the deployment, which makes this safe; a
 * multi-tenant version would key the cache by tenant instead.
 */
@Injectable()
export class OrganizationSettingsService {
  private cached: OrganizationSettingsEntity | null = null;

  constructor(
    @InjectRepository(OrganizationSettingsEntity)
    private readonly settings: Repository<OrganizationSettingsEntity>,
  ) {}

  async get(): Promise<OrganizationSettingsEntity> {
    this.cached ??= await this.settings.findOne({ where: {} });

    if (!this.cached) {
      // The seed creates this row; its absence means the deployment was never prepared.
      throw new InternalServerErrorException(
        'Organization settings are missing. Run the database seed.',
      );
    }

    return this.cached;
  }

  /** IANA timezone that anchors business dates, leave years, and clock-in classification. */
  async timezone(): Promise<string> {
    return (await this.get()).timezone;
  }

  async leaveYearStartMonth(): Promise<number> {
    return (await this.get()).leaveYearStartMonth;
  }

  async update(changes: Partial<OrganizationSettingsEntity>): Promise<OrganizationSettingsEntity> {
    const current = await this.get();
    await this.settings.update({ id: current.id }, changes);
    this.cached = null;

    return this.get();
  }

  toResponse(entity: OrganizationSettingsEntity): OrganizationSettings {
    return {
      organizationName: entity.organizationName,
      timezone: entity.timezone,
      employeeCodePrefix: entity.employeeCodePrefix,
      leaveYearStartMonth: entity.leaveYearStartMonth,
      currencyCode: entity.currencyCode,
    };
  }
}
