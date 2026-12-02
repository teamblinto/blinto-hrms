import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** SPEC §1.3. `changedById` null = the cut-over script ("System"). */
@Entity({ name: 'department_lead_changes' })
export class DepartmentLeadChangeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  departmentId!: string;

  @Column({ type: 'uuid', nullable: true })
  previousLeadId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  newLeadId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  changedById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  changedAt!: Date;
}
