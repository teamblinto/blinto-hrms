import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { TEAM_INVITE_STATUS_VALUES, TeamInviteStatus } from '../enums';
import { UserEntity } from './user.entity';

const STATUSES = TEAM_INVITE_STATUS_VALUES.map((status) => `'${status}'`).join(', ');

/**
 * One personal invite into the team's Telegram group, and what became of it.
 *
 * Telegram cannot tie a link to a person -- anybody holding it can use it -- so the link is
 * created as a join *request*: tapping it asks to join, and the bot approves only the
 * Telegram account this row's employee connected. A forwarded link therefore gets a stranger
 * nowhere.
 *
 * A history rather than a status column on the user. A new link is a new row and the old one
 * is marked revoked, so the record shows every link sent, who sent it, and who actually used
 * it. Nothing here is ever deleted.
 */
@Entity({ name: 'telegram_team_invites' })
@Index('idx_team_invite_user', ['userId', 'createdAt'])
// One live link per person and group: a second request reuses or replaces it, and two
// links in flight would leave the older one usable after the newer was sent.
@Index('uq_team_invite_live', ['userId', 'chatId'], {
  unique: true,
  where: `"status" = 'SENT'`,
})
// Join requests arrive carrying the link they came through; this is how they are matched.
@Index('idx_team_invite_link', ['inviteLink'])
@Check('chk_team_invite_status', `"status" IN (${STATUSES})`)
export class TelegramTeamInviteEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  /** The group, kept on the row so changing the team group later does not rewrite history. */
  @Column({ type: 'varchar', length: 32 })
  chatId!: string;

  /** Null for a row that records somebody found already in the group, with no link sent. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  inviteLink!: string | null;

  @Column({ type: 'varchar', length: 10 })
  status!: TeamInviteStatus;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  joinedAt!: Date | null;

  /** The Telegram account that used the link, which is how a forwarded one would show. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  requesterTelegramId!: string | null;

  /** Who sent it. Null when the bot sent it by itself, as the person connected. */
  @Column({ type: 'uuid', nullable: true })
  createdById!: string | null;

  @ManyToOne(() => UserEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by_id' })
  createdBy?: UserEntity | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
