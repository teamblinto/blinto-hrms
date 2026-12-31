import type { AnnouncementCategory } from '@repo/types';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A message HR sends to everyone or one department; it shows in the Inbox from `publishAt`. */
@Entity({ name: 'announcements_v2' })
export class AnnouncementEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  title!: string;

  @Column({ type: 'varchar', length: 2000 })
  body!: string;

  @Column({ type: 'varchar', length: 12, default: 'GENERAL' })
  category!: AnnouncementCategory;

  /** null = all employees. */
  @Column({ type: 'uuid', nullable: true })
  departmentId!: string | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  publishAt!: Date;

  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  removedAt!: Date | null;
}
