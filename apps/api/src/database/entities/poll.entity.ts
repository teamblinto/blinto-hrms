import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { PollOptionEntity } from './poll-option.entity';
import { UserEntity } from './user.entity';

/**
 * A question put to the whole organisation, with a fixed set of answers to choose from.
 *
 * Deliberately organisation-wide, unlike an announcement, which can be addressed to a single
 * department. A poll reports percentages, and a percentage is only meaningful if the reader
 * knows who was asked -- "68% in favour" of an audience nobody can see is a statistic that
 * invites the wrong conclusion. Every employee is asked, so the figure always describes the
 * same population.
 *
 * Like the announcement board, the state is derived rather than stored: a poll is closed
 * once somebody closes it or once its deadline passes, and both readings are taken at query
 * time. A stored `status` would be wrong from the instant a deadline passed until something
 * got round to correcting it, which would mean running a job whose only purpose is to fix a
 * column the database can already answer.
 */
@Entity({ name: 'polls' })
// The board is ordered newest-first and the dashboard reads the same way, so this is the
// column worth indexing.
@Index('idx_poll_created_at', ['createdAt'])
export class PollEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 300 })
  question!: string;

  /** Optional context: why the question is being asked, what the answers will decide. */
  @Column({ type: 'text', nullable: true })
  description!: string | null;

  /**
   * When voting stops on its own, or null for a poll that stays open until closed by hand.
   *
   * A deadline is the honest way to run a poll whose result feeds a decision: everybody can
   * see how long they have, and the result stops moving at a moment nobody chose after the
   * fact. Closing by hand is still available, which is what `closedAt` records.
   */
  @Column({ type: 'timestamptz', nullable: true })
  closesAt!: Date | null;

  /** Set when somebody closes the poll early. Kept separate from the deadline it overrides. */
  @Column({ type: 'timestamptz', nullable: true })
  closedAt!: Date | null;

  /**
   * Withdrawn rather than deleted.
   *
   * People have already voted, and deleting the poll would erase both the question the
   * organisation asked and the answers it was given. An archived poll leaves the board and
   * keeps its rows.
   */
  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;

  @Column({ type: 'uuid' })
  createdById!: string;

  /**
   * Who asked. Shown on the poll rather than kept for the audit trail alone: a question about
   * the office move reads differently depending on whether HR or a colleague is asking, and a
   * poll whose author is hidden invites people to guess.
   */
  @ManyToOne(() => UserEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: UserEntity;

  @OneToMany(() => PollOptionEntity, (option) => option.poll)
  options?: PollOptionEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
