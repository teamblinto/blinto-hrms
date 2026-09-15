import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

import { LeaveRequestEntity } from './leave-request.entity';

/**
 * That one day of one person's leave has been announced to the Telegram group.
 *
 * One row per day rather than one per request, which is what the three-day case needs: a
 * person away Monday to Wednesday is announced on each of those mornings, and each of the
 * three has to be remembered separately or the second morning would either repeat the first
 * or be skipped with it.
 *
 * The unique key is the whole mechanism. Announcing claims the row first and sends second, so
 * the key decides which caller sends when two passes overlap -- exactly one insert succeeds
 * and the rest are ignored. A claim whose send then fails transiently is deleted again, so
 * the next pass retries it; a permanent failure keeps the row, because by then the group has
 * been disconnected and there is nothing left to retry against.
 *
 * Deleted with the request: an announcement of leave that no longer exists is a record of
 * nothing, and the row's only purpose is to stop a second send.
 */
@Entity({ name: 'leave_announcements' })
@Unique('uq_leave_announcements_request_date', ['leaveRequestId', 'leaveDate'])
// Every pass asks the same question: what is on for this date.
@Index('idx_leave_announcements_date', ['leaveDate'])
export class LeaveAnnouncementEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  leaveRequestId!: string;

  @ManyToOne(() => LeaveRequestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'leave_request_id' })
  leaveRequest?: LeaveRequestEntity;

  /** The day being announced, not the day it was announced on. They are the same day. */
  @Column({ type: 'date' })
  leaveDate!: string;

  /** Null between the claim and a successful send, and on a send that failed for good. */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  externalMessageId!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  failureReason!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
