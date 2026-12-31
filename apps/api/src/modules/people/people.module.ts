import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DepartmentEntity, EmploymentTypeChangeEntity, UserEntity } from '../../database/entities';
import { FilesModule } from '../files/files.module';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';
import { MeController } from './me.controller';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { OffboardingService } from './offboarding.service';
import { PeopleController } from './people.controller';
import { PeopleService } from './people.service';
import { ProfileService } from './profile.service';

/** Team members, department leads and the own profile (SPEC §4.9, §7.13). */
@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, DepartmentEntity, EmploymentTypeChangeEntity]),
    FilesModule,
    OnboardingModule,
  ],
  controllers: [PeopleController, DepartmentsController, MeController],
  providers: [PeopleService, OffboardingService, DepartmentsService, ProfileService],
})
export class PeopleModule {}
