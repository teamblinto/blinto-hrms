import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { OnboardingDocumentEntity, OnboardingEntity, UserEntity } from '../../database/entities';
import { TelegramModule } from '../telegram/telegram.module';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';

/**
 * New joiners' checklists. Reads the Telegram module for the two lines that tick themselves;
 * nothing there depends on this, so the arrow only points one way.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([OnboardingEntity, OnboardingDocumentEntity, UserEntity]),
    TelegramModule,
  ],
  controllers: [OnboardingController],
  providers: [OnboardingService],
})
export class OnboardingModule {}
