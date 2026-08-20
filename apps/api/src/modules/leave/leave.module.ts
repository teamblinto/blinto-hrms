import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  HolidayEntity,
  LeaveBalanceEntity,
  LeaveBalanceTransactionEntity,
  LeaveRequestEntity,
  LeaveTypeEntity,
} from '../../database/entities';
import { UsersModule } from '../users/users.module';
import { LeaveController } from './leave.controller';
import { LeaveService } from './leave.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      LeaveRequestEntity,
      LeaveBalanceEntity,
      LeaveBalanceTransactionEntity,
      LeaveTypeEntity,
      HolidayEntity,
    ]),
    UsersModule,
  ],
  controllers: [LeaveController],
  providers: [LeaveService],
  exports: [LeaveService],
})
export class LeaveModule {}
