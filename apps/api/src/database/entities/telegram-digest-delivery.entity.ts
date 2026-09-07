import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

/**
 * One row per daily group summary actually sent, on one date.
 *
 * The table exists to make sending idempotent, not to keep a log -- the log is a side
 * benefit. The scheduler wakes every minute and fires anything whose moment has passed
 * within a short catch-up window, so that a minute the process spent restarting does not
 * silently swallow the day's summary. That only works if sending twice is impossible, and
 * the unique key below is what makes it impossible: the row is inserted first, and a
 * conflict means somebody has already sent it.
 *
 * Written before the message goes out, deliberately, for the same reason the per-person
 * reminders are: sending first and recording afterwards leaves a failed write looking
 * exactly like a message that was never sent, and the next pass would send it again. A
 * summary lost to a failed send is noticed by a person; a group told three times who is on
 * leave is a channel people mute.
 *
 * Deliberately not a row per employee. The point of a digest is that it is one message, so
 * the thing that must not happen twice is the message -- and a per-person key could not
 * express that.
 */
@Entity({ name: 'telegram_digest_deliveries' })
@Unique('uq_telegram_digest_kind_date', ['digestKind', 'digestDate'])
export class TelegramDigestDeliveryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /**
   * Which summary this was.
   *
   * A plain string rather than an enum type: nothing outside the digest service writes it,
   * and a second digest -- birthdays, tomorrow's holidays -- should not need a migration
   * merely to name itself.
   */
  @Column({ type: 'varchar', length: 40 })
  digestKind!: string;

  /** The business date in the organisation's timezone, so "today" cannot drift on a server. */
  @Column({ type: 'date' })
  digestDate!: string;

  /**
   * Null until Telegram accepts the message.
   *
   * A row with no timestamp is a summary that was claimed and then failed to send. It is
   * left in place rather than deleted: retrying later the same day would post "who is on
   * leave today" in the afternoon, when the group has already worked it out.
   */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  externalMessageId!: string | null;

  /** Why it did not send, when it did not. Truncated: the whole API error is not useful. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  failureReason!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
