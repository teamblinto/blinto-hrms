import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { HolidayEntity, ReminderDeliveryEntity, UserEntity } from '../../database/entities';
import { AttendanceModule } from '../attendance/attendance.module';
import { TelegramModule } from '../telegram/telegram.module';
import { UsersModule } from '../users/users.module';
import { ClockAlertService } from './clock-alert.service';
import { ShiftReminderService } from './shift-reminder.service';

/**
 * Outbound messaging about attendance: the scheduled reminders, and the announcements when
 * somebody clocks in or out.
 *
 * It sits above both the channel and attendance rather than inside either: Telegram knows
 * how to send and nothing about shifts, attendance knows where people stand and nothing
 * about messaging, and the judgement that connects them -- who is expected today, what has
 * just become due, what would be a nuisance -- lives here. Adding email alongside Telegram
 * would be a change to this module and the new channel, and to nothing else.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ReminderDeliveryEntity, UserEntity, HolidayEntity]),
    AttendanceModule,
    TelegramModule,
    UsersModule,
  ],
  providers: [ClockAlertService, ShiftReminderService],
  exports: [ClockAlertService, ShiftReminderService],
})
export class RemindersModule {}
