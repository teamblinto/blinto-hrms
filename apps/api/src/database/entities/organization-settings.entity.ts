import { Check, Column, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

import { LEAVE_ROUNDING_POLICY_VALUES, LeaveRoundingPolicy } from '../enums';

/**
 * Single-row table holding organisation-wide configuration.
 *
 * The timezone lives here rather than on the attendance policy because it decides what
 * "today" means for every module -- attendance business dates, leave day counting, the
 * calendar -- not just for clock-in classification.
 */
@Entity({ name: 'organization_settings' })
@Check('chk_leave_year_start_month', '"leave_year_start_month" BETWEEN 1 AND 12')
export class OrganizationSettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  organizationName!: string;

  /** IANA identifier, e.g. `Asia/Dhaka`. Never hard-coded in business logic. */
  @Column({ type: 'varchar', length: 64, default: 'Asia/Dhaka' })
  timezone!: string;

  /**
   * Prefix for generated employee codes. The `#` seen in the interface is display-only.
   *
   * The number itself comes from the `employee_code_seq` PostgreSQL sequence rather than
   * a column here: a counter would have to be read and written by the application, and
   * two administrators adding an employee at the same moment would both read the same
   * value. A sequence hands out each number exactly once without any locking.
   */
  @Column({ type: 'varchar', length: 10, default: 'BLT' })
  employeeCodePrefix!: string;

  /**
   * Month the leave year starts in, 1-12. Defaults to January, so a leave year runs
   * 1 January - 31 December. A fiscal year becomes a settings change, not a migration.
   */
  @Column({ type: 'smallint', default: 1 })
  leaveYearStartMonth!: number;

  @Column({ type: 'varchar', length: 3, default: 'BDT' })
  currencyCode!: string;

  /**
   * What to do with the fraction when eligible working days do not divide evenly by the
   * leave cycle.
   *
   * Organisation-wide rather than per leave type: it is a rounding convention, and having
   * two leave types round differently would be a difference nobody could explain to the
   * employee holding both. Stored rather than assumed, because 17.14 becoming 17 or 18 is
   * worth real money and is the organisation's decision.
   */
  @Column({
    type: 'enum',
    enum: LEAVE_ROUNDING_POLICY_VALUES,
    enumName: 'leave_rounding_policy_enum',
    default: LeaveRoundingPolicy.FLOOR,
  })
  leaveRoundingPolicy!: LeaveRoundingPolicy;

  /**
   * The Telegram bot token, when an administrator has saved one here.
   *
   * Stored so that adding a bot is something an administrator can do from a screen. The
   * alternative -- and what this replaces -- was an environment variable, which meant shell
   * access to the host and a restart, and put a feature nobody in the organisation could
   * switch on behind whoever owned the deployment.
   *
   * Null falls back to `TELEGRAM_BOT_TOKEN`, so a deployment can still arrive configured and
   * an installation already using it keeps working.
   *
   * Never leaves the server. It is a credential -- anybody holding it can send as the bot --
   * so no response includes it: the settings endpoint publishes whether one is configured
   * and the bot's public @username, which is all any screen needs. It is also deliberately
   * absent from the audit entry that records the change, for the same reason.
   */
  @Column({ type: 'varchar', length: 200, nullable: true })
  telegramBotToken!: string | null;

  /**
   * The group chat that clock-ins and clock-outs are posted to, when one is connected.
   *
   * A negative number as a string, which is what Telegram uses for group chats -- and the
   * reason the column is text is the same as for an employee's: nothing does arithmetic on
   * one, and the ids exceed the safe integer range.
   *
   * Its presence is the switch. No group connected means nothing is posted anywhere, so
   * there is no separate preference to keep in step with it.
   */
  @Column({ type: 'varchar', length: 32, nullable: true })
  telegramGroupChatId!: string | null;

  /** The group's name as Telegram reported it, so a screen can say which chat is connected. */
  @Column({ type: 'varchar', length: 150, nullable: true })
  telegramGroupTitle!: string | null;

  /**
   * The group the daily leave summary is posted to, when one is connected.
   *
   * A second chat, not a second bot: one bot can be a member of any number of groups and
   * every send names its chat, so the separation is these two columns and the fact that the
   * code reading one never reads the other. Binding the same chat to both is refused, which
   * is what keeps an attendance feed out of the leave room and the reverse.
   *
   * Its presence is the switch, as with the attendance group: no leave group connected means
   * no summary is posted anywhere, so there is no second preference to keep in step.
   */
  @Column({ type: 'varchar', length: 32, nullable: true })
  telegramLeaveGroupChatId!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  telegramLeaveGroupTitle!: string | null;

  /**
   * The group announcements, company events and work anniversaries are posted to.
   *
   * A third chat on the same bot. Its presence is the switch, as with the other two: no
   * group, nothing posted. Only organisation-wide announcements and events go here --
   * a departmental one would otherwise be read by every department in the group.
   */
  @Column({ type: 'varchar', length: 32, nullable: true })
  telegramAnnouncementGroupChatId!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  telegramAnnouncementGroupTitle!: string | null;

  /**
   * The team group every employee is invited into.
   *
   * Not a feed: nothing is posted here. The bot sends each person who connects Telegram a
   * personal join link and approves the request it brings back, so this may be the same chat
   * as any of the feeds. Its presence is the switch -- no team group, no invites, and the
   * onboarding step reads as not applicable.
   */
  @Column({ type: 'varchar', length: 32, nullable: true })
  telegramTeamGroupChatId!: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  telegramTeamGroupTitle!: string | null;

  /**
   * The welcome posted in the team group when a new joiner arrives, as an administrator
   * wrote it, with `{name}`-style placeholders. Null means the built-in message, so a change
   * to that default reaches everybody who never edited theirs.
   */
  @Column({ type: 'text', nullable: true })
  telegramTeamGroupWelcomeTemplate!: string | null;

  /** The note sent to the new joiner in their own chat at the same moment; null likewise. */
  @Column({ type: 'text', nullable: true })
  telegramTeamGroupDirectWelcomeTemplate!: string | null;

  /**
   * Whether clocking in and out is announced at all.
   *
   * Separate from {@link remindersEnabled} because the two are different things to an
   * employee. A reminder is a favour -- it tells you something you wanted to know about your
   * own day. An announcement is visibility: it tells the office you arrived. An organisation
   * may reasonably want one and not the other, and the switch that turns off the nudges
   * should not quietly turn off the attendance feed the office relies on, or the reverse.
   */
  @Column({ type: 'boolean', default: true })
  clockAlertsEnabled!: boolean;

  /**
   * Whether the shift reminders go out at all.
   *
   * One switch for the whole feature rather than one per kind of reminder. The four are a
   * single arrangement -- clock in, you did not clock in, clock out, you did not clock out --
   * and an organisation that wants three of them has a different problem than a settings
   * screen can solve. What it does need to be is switchable: the reminders reach people on
   * their phones, and a bad shift time or a mistaken holiday would otherwise be untellable
   * until somebody redeployed.
   */
  @Column({ type: 'boolean', default: true })
  remindersEnabled!: boolean;

  /**
   * Minutes after the shift starts before somebody who has not clocked in is chased.
   *
   * Stored rather than fixed at thirty because it is a judgement about the office, not about
   * the software: an organisation with a fifteen-minute grace period wants the nudge sooner
   * than one that expects the commute to vary by an hour. It is deliberately independent of
   * the policy's own grace window -- being told you have not clocked in is a favour, and the
   * moment it stops being useful is not the moment lateness begins.
   */
  @Column({ type: 'smallint', default: 30 })
  clockInReminderMinutes!: number;

  /** The same, after the shift ends, for a session still left open. */
  @Column({ type: 'smallint', default: 30 })
  clockOutReminderMinutes!: number;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
