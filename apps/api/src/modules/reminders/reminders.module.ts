import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  AnnouncementEntity,
  CompanyEventEntity,
  HolidayEntity,
  LeaveAnnouncementEntity,
  LeaveRequestDayEntity,
  ReminderDeliveryEntity,
  TelegramDigestDeliveryEntity,
  UserEntity,
} from '../../database/entities';
import { AttendanceModule } from '../attendance/attendance.module';
import { TelegramModule } from '../telegram/telegram.module';
import { UsersModule } from '../users/users.module';
import { ClockAlertService } from './clock-alert.service';
import { GroupBroadcastService } from './group-broadcast.service';
import { LeaveAnnouncementService } from './leave-announcement.service';
import { ShiftReminderService } from './shift-reminder.service';

/**
 * Outbound messaging: the scheduled shift reminders, the announcements when somebody clocks
 * in or out, and and the announcements of who is on leave.
 *
 * The two group feeds are deliberately separate chats. An attendance room fills up with
 * arrivals all morning, and a leave summary posted into it would be missed by exactly the
 * people who needed it -- so the clock alerts read one chat id and the digest reads the
 * other, and neither reads both.
 *
 * It sits above both the channel and attendance rather than inside either: Telegram knows
 * how to send and nothing about shifts, attendance knows where people stand and nothing
 * about messaging, and the judgement that connects them -- who is expected today, what has
 * just become due, what would be a nuisance -- lives here. Adding email alongside Telegram
 * would be a change to this module and the new channel, and to nothing else.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ReminderDeliveryEntity,
      TelegramDigestDeliveryEntity,
      LeaveAnnouncementEntity,
      UserEntity,
      HolidayEntity,
      // Read directly rather than through the leave module, which would import this one
      // back: the announcements ask one question of the per-day rows and nothing else.
      LeaveRequestDayEntity,
      // Read for the announcement group, whose claim columns live on these rows.
      AnnouncementEntity,
      CompanyEventEntity,
    ]),
    AttendanceModule,
    TelegramModule,
    UsersModule,
  ],
  providers: [
    ClockAlertService,
    GroupBroadcastService,
    LeaveAnnouncementService,
    ShiftReminderService,
  ],
  exports: [ClockAlertService, LeaveAnnouncementService, ShiftReminderService],
})
export class RemindersModule {}
