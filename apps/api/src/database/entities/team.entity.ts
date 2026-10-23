import {
  Check,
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

import { UserEntity } from './user.entity';

/**
 * A team: the group within which leave conflicts are judged.
 *
 * Teams once routed leave to a lead; managers replaced that, and teams now answer one
 * question -- who else would be away at the same time. By default only one member of a team
 * may hold approved leave on any date, HR sees overlapping requests from one team grouped
 * together, and an employee filing leave is warned when a team-mate is already away.
 *
 * Deliberately not a department. A department is a label on a person; a team is who covers
 * for whom. Two people in the same department can sit in different teams, and a team can
 * draw from several departments.
 *
 * Membership is exclusive -- {@link UserEntity.teamId} is a single column -- so an employee
 * belongs to at most one team and there is no rule to invent for which team's capacity a
 * request counts against.
 *
 * Deactivated rather than deleted, like every other structural row here. An inactive team
 * imposes no capacity rule and accepts no new members; its existing members keep the link so
 * reactivating it restores the team as it was.
 *
 * `leadUserId` is a remnant of the routing era. Nothing reads it.
 */
@Entity({ name: 'teams' })
// One person leads at most one team. Without this an administrator could quietly hand
// somebody two queues, and "the lead of this person's team" would still be well defined
// while "the team this lead runs" would not.
@Index('uq_teams_lead', ['leadUserId'], { unique: true, where: '"lead_user_id" IS NOT NULL' })
@Check('chk_teams_planned_size', '"planned_size" IS NULL OR "planned_size" > 0')
export class TeamEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  /**
   * The headcount the team is planned at, or null when nobody has said.
   *
   * Shown against the real count and never enforced. Refusing a member because the figure
   * says seven would make the figure the thing people work around rather than a plan, and a
   * team that is briefly over strength is an ordinary fact about a company.
   */
  @Column({ type: 'int', nullable: true })
  plannedSize!: number | null;

  /**
   * Who decides this team's leave. Null until somebody is appointed.
   *
   * `SET NULL` on delete rather than cascade: offboarding the lead must not take the team
   * and its membership with it. The team is then simply leaderless, which the routing already
   * has an answer for -- its members' requests go to HR until somebody else is appointed.
   */
  @Column({ type: 'uuid', nullable: true })
  leadUserId!: string | null;

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'lead_user_id' })
  lead!: UserEntity | null;

  @OneToMany(() => UserEntity, (user) => user.team)
  members!: UserEntity[];
}
