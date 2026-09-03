import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A single-use token that proves a Telegram chat belongs to a particular employee.
 *
 * Telegram has no way to tell the application who somebody is: a bot learns a chat id the
 * first time a person messages it, and a chat id is not an identity anybody can type into a
 * form. The exchange is therefore run the other way round. The employee, already signed in,
 * asks for a link; that produces this row, and the token is carried into the chat as the
 * payload of `/start`, which Telegram delivers to the bot along with the chat id. The bot
 * then knows both halves at once.
 *
 * Single-use and short-lived because the token is a bearer credential for one account's
 * notifications: anyone who obtained the link before it was used could point their own
 * Telegram at somebody else's reminders. Neither property is enforced by the type -- both
 * are checked on redemption, which is where the race would otherwise be.
 */
@Entity({ name: 'telegram_link_tokens' })
@Index(['userId'])
export class TelegramLinkTokenEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  /** Random, URL-safe, and unique: it travels as the `?start=` payload of a public link. */
  @Column({ type: 'varchar', length: 64, unique: true })
  token!: string;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  /** Set the moment it is redeemed, which is what makes a second redemption fail. */
  @Column({ type: 'timestamptz', nullable: true })
  usedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
