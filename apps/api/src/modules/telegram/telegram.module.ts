import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  OnboardingEntity,
  TelegramLinkTokenEntity,
  TelegramTeamInviteEntity,
  UserEntity,
} from '../../database/entities';
import { TeamGroupService } from './team-group.service';
import { TelegramController } from './telegram.controller';
import { TelegramLinkService } from './telegram-link.service';
import { TelegramService } from './telegram.service';

/**
 * The Telegram channel: the API client, and the exchange that ties a chat to an employee.
 *
 * Deliberately knows nothing about shifts or attendance. It can send a message to somebody
 * who has connected a chat, and that is all -- what is worth sending, and when, belongs to
 * whoever has the reason. That keeps the reminders one consumer of this rather than its
 * purpose, and a second use for the channel needs nothing here to change.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      OnboardingEntity,
      TelegramLinkTokenEntity,
      TelegramTeamInviteEntity,
      UserEntity,
    ]),
  ],
  controllers: [TelegramController],
  providers: [TelegramService, TelegramLinkService, TeamGroupService],
  exports: [TelegramService, TelegramLinkService, TeamGroupService],
})
export class TelegramModule {}
