import type { EventType } from '@repo/types';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** SPEC §1.16. Rows with `cancelledAt` set are hidden; cancelling is DB-only. */
@Entity({ name: 'company_events' })
export class CompanyEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'COMPANY' })
  eventType!: EventType;

  @Column({ type: 'date' })
  startDate!: string;

  @Column({ type: 'date' })
  endDate!: string;

  @Column({ type: 'time', nullable: true })
  startTime!: string | null;

  @Column({ type: 'time', nullable: true })
  endTime!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  location!: string | null;

  /** V1 enum column kept as is; V2 only writes ALL. */
  @Column({
    type: 'enum',
    enum: ['ALL', 'DEPARTMENT'],
    enumName: 'company_events_visibility_scope_enum',
    default: 'ALL',
  })
  visibilityScope!: 'ALL' | 'DEPARTMENT';

  @Column({ type: 'uuid', nullable: true })
  departmentId!: string | null;

  @Column({ type: 'uuid' })
  createdById!: string;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
