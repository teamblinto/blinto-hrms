import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';

import { REMINDER_KIND_VALUES, ReminderKind } from '../enums';

/**
 * One row per reminder actually sent to one person on one day.
 *
 * The table exists to make sending idempotent, not to keep a log -- the log is a side
 * benefit. The scheduler wakes every minute and fires anything whose moment has passed
 * within a short catch-up window, so that a minute the process spent restarting, or garbage
 * collecting, does not silently swallow the day's reminders. That design only works if
 * sending twice is impossible, and the unique key below is what makes it impossible: the row
 * is inserted first, and a conflict means somebody has already been told.
 *
 * Written before the message goes out rather than after, deliberately. Sending first and
 * recording afterwards leaves the failure that matters -- the write failing after a
 * successful send -- looking exactly like a message that was never sent, and the next pass
 * would send it again. A message lost to a failed send is recoverable by a person; a
 * scheduler that messages somebody four times because a table was slow is not.
 */
@Entity({ name: 'reminder_deliveries' })
@Unique('uq_reminder_deliveries_user_kind_date', ['userId', 'reminderKind', 'reminderDate'])
@Index(['reminderDate'])
export class ReminderDeliveryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({
    type: 'enum',
    enum: REMINDER_KIND_VALUES,
    enumName: 'reminder_kind_enum',
  })
  reminderKind!: ReminderKind;

  /** The business date in the organisation's timezone, so "today" cannot drift on a server. */
  @Column({ type: 'date' })
  reminderDate!: string;

  /**
   * Null until the message is accepted by Telegram.
   *
   * A row with no timestamp is a reminder that was claimed and then failed to send. It is
   * deliberately left in place rather than deleted: retrying inside the same day would mean
   * a person who blocked the bot, or whose network hiccuped, receiving a stale "your shift
   * is starting" hours later. The row is also what makes a failure visible afterwards.
   */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  /** Telegram's own message id, kept so a delivery can be traced back to the chat. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  externalMessageId!: string | null;

  /** Why it did not send, when it did not. Truncated: the whole API error is not useful. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  failureReason!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
