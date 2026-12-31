import type { InformationStatus } from '@repo/types';
import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Personal information (info.js). Never logged or audited by value. A row without `filledAt` only
 * keeps a reminder.
 */
@Entity({ name: 'employee_information' })
export class EmployeeInformationEntity {
  @PrimaryColumn({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 3, nullable: true })
  bloodGroup!: string | null;

  @Column({ type: 'date', nullable: true })
  birthDate!: string | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  address!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  emergencyPhone!: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  relation!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  filledAt!: Date | null;

  @Column({ type: 'varchar', length: 8, default: 'DONE' })
  status!: Exclude<InformationStatus, 'MISSING'>;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  /** Goes up with every submission and request, so each one is a new Inbox message. */
  @Column({ type: 'int', default: 0 })
  submissions!: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  askedNote!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  askedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  askedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  approvedById!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  remindedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  remindedById!: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
