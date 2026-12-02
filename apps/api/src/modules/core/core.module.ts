import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  DepartmentEntity,
  HolidayEntity,
  LeaveRequestEntity,
  UserEntity,
} from '../../database/entities';
import { ApprovedLeaveReader } from './approved-leave.reader';
import { DirectoryService } from './directory.service';
import { HolidaysService } from './holidays.service';

/** Cross-domain reads every V2 module may use (SPEC §5.1–5.2). */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, DepartmentEntity, HolidayEntity, LeaveRequestEntity]),
  ],
  providers: [DirectoryService, HolidaysService, ApprovedLeaveReader],
  exports: [DirectoryService, HolidaysService, ApprovedLeaveReader],
})
export class CoreModule {}
