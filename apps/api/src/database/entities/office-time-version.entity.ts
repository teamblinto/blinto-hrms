import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** SPEC §1.6. `officeTimeOn(d)` = the row with the greatest `effectiveFrom <= d`. */
@Entity({ name: 'office_time_versions' })
export class OfficeTimeVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'date', unique: true })
  effectiveFrom!: string;

  @Column({ type: 'smallint' })
  startMinute!: number;

  @Column({ type: 'smallint' })
  endMinute!: number;

  @Column({ type: 'smallint' })
  breakStartMinute!: number;

  @Column({ type: 'smallint' })
  breakEndMinute!: number;

  @Column({ type: 'smallint' })
  graceMinutes!: number;

  @Column({ type: 'smallint' })
  latestArrivalMinute!: number;

  @Column({ type: 'smallint' })
  monthlyLateLimit!: number;

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
