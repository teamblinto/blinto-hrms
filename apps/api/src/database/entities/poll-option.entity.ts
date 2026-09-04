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

import { PollEntity } from './poll.entity';

/**
 * One answer somebody can choose.
 *
 * A row of its own rather than an array on the poll, because votes point at it: a text array
 * would make a vote a position in a list, and reordering or correcting a typo would silently
 * move everybody's answer to a different option.
 *
 * The label is unique within its poll. Two identically-worded answers cannot be told apart
 * on screen, so a result split across them would be unreadable and, worse, would understate
 * both.
 */
@Entity({ name: 'poll_options' })
@Unique('uq_poll_options_poll_label', ['pollId', 'label'])
@Index('idx_poll_options_poll', ['pollId'])
export class PollOptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  pollId!: string;

  @ManyToOne(() => PollEntity, (poll) => poll.options, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'poll_id' })
  poll?: PollEntity;

  @Column({ type: 'varchar', length: 200 })
  label!: string;

  /**
   * The order the options were written in, which is the order they are shown.
   *
   * Never sorted by vote count: an option list that reshuffles as results come in makes the
   * leading answer the easiest one to click, which is a poll measuring its own display order.
   */
  @Column({ type: 'smallint', default: 0 })
  displayOrder!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
