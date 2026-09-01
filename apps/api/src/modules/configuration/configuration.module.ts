import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AttendancePolicyBreakEntity,
  AttendancePolicyEntity,
  AttendancePolicyVersionEntity,
  DepartmentEntity,
  DesignationEntity,
  EmployeeTypeEntity,
  HolidayEntity,
  LeaveTypeEntity,
} from '../../database/entities';
import { ConfigurationController } from './configuration.controller';
import { ConfigurationService } from './configuration.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DepartmentEntity,
      DesignationEntity,
      EmployeeTypeEntity,
      LeaveTypeEntity,
      HolidayEntity,
      AttendancePolicyEntity,
      AttendancePolicyVersionEntity,
      AttendancePolicyBreakEntity,
    ]),
  ],
  controllers: [ConfigurationController],
  providers: [ConfigurationService],
  exports: [ConfigurationService],
})
export class ConfigurationModule {}
