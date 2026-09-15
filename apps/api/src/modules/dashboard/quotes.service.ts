import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DailyQuote } from '@repo/types';
import { Repository } from 'typeorm';

import { businessDate } from '../../common/time/business-date';
import { QuoteEntity } from '../../database/entities';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { quoteIndexFor } from './daily-quote';

@Injectable()
export class QuotesService {
  constructor(
    @InjectRepository(QuoteEntity)
    private readonly quotes: Repository<QuoteEntity>,
    private readonly settings: OrganizationSettingsService,
  ) {}

  /**
   * The quotation for today, or null when none are configured.
   *
   * Only the id and the ordering are read to find the position -- the whole active list is a
   * few dozen short rows, and reading it is what lets the choice be "the nth of the active
   * ones" rather than "the one whose stored day matches", which would need a row written per
   * day and would leave gaps the moment nothing ran.
   *
   * Null rather than a fallback string: an empty table means the seed has not run, and a
   * dashboard that quietly showed a hard-coded line would hide that.
   */
  async today(): Promise<DailyQuote | null> {
    const active = await this.quotes.find({
      where: { isActive: true },
      // `id` after `displayOrder` so two rows sharing an order still have a stable position;
      // without it PostgreSQL may return them in either order and the rotation would jitter.
      order: { displayOrder: 'ASC', id: 'ASC' },
      select: { text: true, author: true },
    });

    const index = quoteIndexFor(businessDate(await this.settings.timezone()), active.length);
    const quote = index < 0 ? undefined : active[index];

    return quote ? { text: quote.text, author: quote.author } : null;
  }
}
