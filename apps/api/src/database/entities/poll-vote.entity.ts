import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

import { PollOptionEntity } from './poll-option.entity';
import { PollEntity } from './poll.entity';
import { UserEntity } from './user.entity';

/**
 * One person's answer to one poll.
 *
 * The unique key is the whole rule: one vote per person per poll, enforced by the database
 * rather than by a check in the service. Anything weaker turns two clicks on a slow
 * connection into two votes, and a poll that can be voted in twice reports a percentage of
 * nothing.
 *
 * Changing your mind updates this row rather than inserting another, so the count is always
 * the number of people who answered and never the number of times they clicked.
 *
 * `poll_id` is derivable from the option, and stored anyway: it is what makes
 * "one vote per person per poll" expressible as a constraint at all. The pair is kept honest
 * by the service, which only ever writes an option belonging to the poll it names.
 *
 * On identity. The voter is recorded because the constraint above needs it and because
 * somebody returning to the page has to be shown the answer they gave. It is deliberately
 * never published: the API returns counts, and no endpoint reports how a named person voted.
 * A workplace poll whose individual answers are visible to management is not measuring
 * opinion, it is measuring what people are willing to be seen saying.
 */
@Entity({ name: 'poll_votes' })
@Unique('uq_poll_votes_poll_user', ['pollId', 'userId'])
// The tally groups by option, so this is the column the counting query reads.
@Index('idx_poll_votes_option', ['pollOptionId'])
export class PollVoteEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  pollId!: string;

  @ManyToOne(() => PollEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'poll_id' })
  poll?: PollEntity;

  @Column({ type: 'uuid' })
  pollOptionId!: string;

  @ManyToOne(() => PollOptionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'poll_option_id' })
  pollOption?: PollOptionEntity;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  /** Moves when somebody changes their answer, which is the only edit a vote allows. */
  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
