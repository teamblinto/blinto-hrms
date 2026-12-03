import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** SPEC §1.7. The "Changes" log of the Office time tab. */
@Entity({ name: 'office_time_changes' })
export class OfficeTimeChangeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  versionId!: string;

  @Column({ type: 'varchar', length: 60 })
  setting!: string;

  @Column({ type: 'varchar', length: 60 })
  beforeText!: string;

  @Column({ type: 'varchar', length: 60 })
  afterText!: string;

  @Column({ type: 'date' })
  startsOn!: string;

  @Column({ type: 'uuid', nullable: true })
  changedById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  changedAt!: Date;
}
