import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { EmployeeInformationEntity } from '../../database/entities';
import { FirstDayService } from './first-day.service';
import { InformationController, MyInformationController } from './information.controller';
import { InformationService } from './information.service';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';
import { OnboardingSetupService } from './setup.service';

/** Personal information, onboarding checklists and the first day (UPDATE-2027-01 part 4). */
@Module({
  imports: [TypeOrmModule.forFeature([EmployeeInformationEntity])],
  controllers: [MyInformationController, InformationController, OnboardingController],
  providers: [FirstDayService, InformationService, OnboardingService, OnboardingSetupService],
  exports: [FirstDayService, InformationService, OnboardingService],
})
export class OnboardingModule {}
