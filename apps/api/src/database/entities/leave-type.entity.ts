import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Configurable leave categories. Never hard-code a check against one of these.
 *
 * Retired types are deactivated rather than deleted so that historical requests and
 * balances keep rendering the category they were filed under.
 */
@Entity({ name: 'leave_types' })
export class LeaveTypeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Stable machine identifier, e.g. `ANNUAL`. Never shown to users. */
  @Column({ type: 'varchar', length: 40, unique: true })
  code!: string;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'boolean', default: true })
  isPaid!: boolean;

  /** Days granted per leave year when a balance is opened for a new user. */
  @Column({ type: 'numeric', precision: 5, scale: 2, default: 0 })
  defaultDays!: string;

  /**
   * Reserved. Nothing enforces this yet because there is no way to attach a document, so
   * supporting evidence is optional for every leave type. Enforcement waits on a file
   * storage decision.
   */
  @Column({ type: 'boolean', default: false })
  requiresAttachment!: boolean;

  /**
   * Hex colour used by the progress bars and calendar chips. Stored because the palette
   * has to extend to leave types added after the front end ships.
   */
  @Column({ type: 'varchar', length: 7, default: '#0048b5' })
  color!: string;

  @Column({ type: 'int', default: 0 })
  displayOrder!: number;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
