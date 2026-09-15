import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  CreateTeamInput,
  PersonSummary,
  Team,
  TeamSummary,
  UpdateTeamInput,
} from '@repo/types';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';

import { TeamEntity, UserEntity } from '../../database/entities';
import { UserStatus } from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { toPersonSummary } from '../users/user.mapper';
import { type LeaveRoute, routeLeaveApproval } from './leave-approver';

/** Enough of a user row to summarise. The two names every summary shows ride along. */
const MEMBER_RELATIONS = { department: true, designation: true } as const;

/**
 * Teams, their leads, and the routing that falls out of both.
 *
 * Two jobs that look separate and are not. The administrative half creates teams and moves
 * people between them; the routing half answers "who decides this person's leave". They live
 * together because the second is a pure reading of the first -- there is no separate table of
 * approvers to keep in step, and appointing a lead is the only act that grants one.
 */
@Injectable()
export class TeamsService {
  constructor(
    @InjectRepository(TeamEntity)
    private readonly teams: Repository<TeamEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    private readonly audit: AuditService,
    private readonly dataSource: DataSource,
  ) {}

  async list(includeInactive = false): Promise<Team[]> {
    const rows = await this.teams.find({
      where: includeInactive ? {} : { isActive: true },
      relations: { lead: MEMBER_RELATIONS, members: MEMBER_RELATIONS },
      order: { name: 'ASC' },
    });

    return rows.map((row) => toTeam(row));
  }

  async findOne(id: string): Promise<Team> {
    return toTeam(await this.load(id));
  }

  /**
   * Creates a team, optionally with its members and lead in the same act.
   *
   * Members and lead are applied through the same paths an edit uses, so a team created with
   * a lead and a team given one afterwards cannot end up in different states -- the rule that
   * a lead is one of their own team's members is enforced once rather than twice.
   */
  async create(input: CreateTeamInput, actorUserId: string): Promise<Team> {
    const name = input.name.trim();

    if (!name) {
      throw new BadRequestException('A team needs a name.');
    }

    await this.assertNameFree(name, null);

    const created = await this.teams.save(
      this.teams.create({
        name,
        description: input.description?.trim() ?? null,
        plannedSize: normalisePlannedSize(input.plannedSize),
        isActive: true,
      }),
    );

    await this.audit.record({
      actorUserId,
      action: AuditAction.TEAM_CREATED,
      entityType: 'team',
      entityId: created.id,
      newValues: { name, plannedSize: created.plannedSize },
    });

    if (input.memberIds) {
      await this.setMembers(created.id, input.memberIds, actorUserId);
    }

    if (input.leadUserId) {
      await this.setLead(created.id, input.leadUserId, actorUserId);
    }

    return this.findOne(created.id);
  }

  async update(id: string, input: UpdateTeamInput, actorUserId: string): Promise<Team> {
    const team = await this.load(id);
    const changes: Partial<TeamEntity> = {};

    if (input.name !== undefined) {
      const name = input.name.trim();

      if (!name) {
        throw new BadRequestException('A team needs a name.');
      }

      await this.assertNameFree(name, id);
      changes.name = name;
    }

    if (input.description !== undefined) {
      changes.description = input.description?.trim() ?? null;
    }

    if (input.plannedSize !== undefined) {
      changes.plannedSize = normalisePlannedSize(input.plannedSize);
    }

    if (input.isActive !== undefined) {
      changes.isActive = input.isActive;
    }

    if (Object.keys(changes).length > 0) {
      await this.teams.update({ id }, changes);
      await this.audit.record({
        actorUserId,
        action: AuditAction.TEAM_UPDATED,
        entityType: 'team',
        entityId: id,
        oldValues: { name: team.name, plannedSize: team.plannedSize, isActive: team.isActive },
        newValues: changes,
      });
    }

    if (input.memberIds !== undefined) {
      await this.setMembers(id, input.memberIds, actorUserId);
    }

    if (input.leadUserId !== undefined) {
      await this.setLead(id, input.leadUserId, actorUserId);
    }

    return this.findOne(id);
  }

  /**
   * Replaces the team's membership with exactly this list.
   *
   * A replacement rather than an add-and-remove pair, because the screen presents the team as
   * a list and that is the edit being made. Membership is exclusive, so anybody named here is
   * moved out of whatever team they were in -- silently, and deliberately: refusing the move
   * would make an administrator go and empty the other team first to achieve the same thing.
   *
   * The planned size is not consulted. It is a figure somebody wrote down, and refusing the
   * eighth member of a team planned at seven would only teach people to write a larger number.
   *
   * One transaction, so a team can never briefly hold a lead who is no longer a member.
   */
  async setMembers(id: string, memberIds: string[], actorUserId: string): Promise<void> {
    const team = await this.load(id);
    const wanted = [...new Set(memberIds)];

    if (wanted.length > 0) {
      const found = await this.users.count({ where: { id: In(wanted) } });

      if (found !== wanted.length) {
        throw new BadRequestException('One of those people no longer has an account.');
      }
    }

    const before = team.members.map((member) => member.id);
    const removed = before.filter((memberId) => !wanted.includes(memberId));

    await this.dataSource.transaction(async (manager) => {
      const users = manager.getRepository(UserEntity);

      if (removed.length > 0) {
        await users.update({ id: In(removed) }, { teamId: null });
      }

      if (wanted.length > 0) {
        await users.update({ id: In(wanted) }, { teamId: id });
      }

      /*
       * A lead who has just been moved out of their own team stops being its lead.
       *
       * The alternative is a team whose approver no longer belongs to it, which is not a
       * hierarchy anybody described. Cleared rather than refused, because removing somebody
       * from a team is an ordinary thing to do and appointing their replacement is the
       * administrator's next act, not a precondition of this one.
       */
      if (team.leadUserId && !wanted.includes(team.leadUserId)) {
        await manager.getRepository(TeamEntity).update({ id }, { leadUserId: null });
      }
    });

    await this.audit.record({
      actorUserId,
      action: AuditAction.TEAM_MEMBERS_CHANGED,
      entityType: 'team',
      entityId: id,
      oldValues: { memberIds: before },
      newValues: { memberIds: wanted },
    });
  }

  /**
   * Appoints the team's lead, or removes the one it has.
   *
   * The lead must already be a member, and is not silently added: naming somebody who is not
   * in the team is more likely a mistake than an instruction, and the screen offers only the
   * team's own members anyway.
   *
   * Leading is exclusive, enforced by a unique index as well as by this check -- two
   * administrators appointing the same person to two teams at once would otherwise both pass
   * the read and both write.
   */
  async setLead(id: string, leadUserId: string | null, actorUserId: string): Promise<void> {
    const team = await this.load(id);

    if (leadUserId) {
      const lead = team.members.find((member) => member.id === leadUserId);

      if (!lead) {
        throw new BadRequestException('A team lead has to be one of the team’s own members.');
      }

      if (lead.status !== UserStatus.ACTIVE) {
        throw new BadRequestException('Only an active account can lead a team.');
      }

      const elsewhere = await this.teams.findOne({
        where: { leadUserId, id: Not(id) },
        select: { id: true, name: true },
      });

      if (elsewhere) {
        throw new BadRequestException(`They already lead ${elsewhere.name}.`);
      }
    }

    if (team.leadUserId === leadUserId) {
      return;
    }

    await this.teams.update({ id }, { leadUserId });
    await this.audit.record({
      actorUserId,
      action: AuditAction.TEAM_LEAD_CHANGED,
      entityType: 'team',
      entityId: id,
      oldValues: { leadUserId: team.leadUserId },
      newValues: { leadUserId },
    });
  }

  /** Who decides this person's leave. The one question the rest of the system asks. */
  async routeFor(userId: string): Promise<LeaveRoute> {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, teamId: true },
    });

    if (!user?.teamId) {
      return routeLeaveApproval(userId, null);
    }

    const team = await this.teams.findOne({
      where: { id: user.teamId },
      select: { id: true, isActive: true, leadUserId: true },
    });

    return routeLeaveApproval(userId, team ?? null);
  }

  /**
   * The people whose leave this lead decides: their team, minus themselves.
   *
   * Ids rather than rows, because that is what both callers want -- one filters a query by
   * them, the other addresses a notification. An empty list is a real answer rather than a
   * missing one: the lead of an empty team has an empty queue.
   */
  async memberIdsLedBy(leadUserId: string): Promise<string[]> {
    const team = await this.teams.findOne({
      where: { leadUserId, isActive: true },
      select: { id: true },
    });

    if (!team) {
      return [];
    }

    const members = await this.users.find({
      where: { teamId: team.id, id: Not(leadUserId) },
      select: { id: true },
    });

    return members.map((member) => member.id);
  }

  /** This person's team and approver, for the profile and the directory. */
  async summaryFor(userId: string): Promise<TeamSummary | null> {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, teamId: true },
    });

    if (!user?.teamId) {
      return null;
    }

    const team = await this.teams.findOne({
      where: { id: user.teamId },
      relations: { lead: MEMBER_RELATIONS },
    });

    if (!team) {
      return null;
    }

    const route = routeLeaveApproval(userId, team);

    return {
      id: team.id,
      name: team.name,
      isLead: team.leadUserId === userId,
      approver: route.to === 'LEAD' && team.lead ? toPersonSummary(team.lead) : null,
    };
  }

  /** Everybody not already in a team, for the "add members" picker. */
  async unassigned(): Promise<PersonSummary[]> {
    const rows = await this.users.find({
      where: { teamId: IsNull(), status: UserStatus.ACTIVE },
      relations: MEMBER_RELATIONS,
      order: { firstName: 'ASC', lastName: 'ASC' },
    });

    return rows.map((row) => toPersonSummary(row));
  }

  private async load(id: string): Promise<TeamEntity> {
    const team = await this.teams.findOne({
      where: { id },
      relations: { lead: MEMBER_RELATIONS, members: MEMBER_RELATIONS },
    });

    if (!team) {
      throw new NotFoundException('That team no longer exists.');
    }

    return team;
  }

  private async assertNameFree(name: string, exceptId: string | null): Promise<void> {
    const clash = await this.teams.findOne({
      where: exceptId ? { name, id: Not(exceptId) } : { name },
      select: { id: true },
    });

    if (clash) {
      throw new BadRequestException(`There is already a team called ${name}.`);
    }
  }
}

/** Null, absent, and anything non-positive all mean "nobody has said". */
function normalisePlannedSize(value: number | null | undefined): number | null {
  if (value === null || value === undefined || value <= 0) {
    return null;
  }

  return Math.floor(value);
}

function toTeam(row: TeamEntity): Team {
  const members = [...(row.members ?? [])].sort((left, right) =>
    `${left.firstName} ${left.lastName}`.localeCompare(`${right.firstName} ${right.lastName}`),
  );

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    plannedSize: row.plannedSize,
    isActive: row.isActive,
    lead: row.lead ? toPersonSummary(row.lead) : null,
    members: members.map((member) => toPersonSummary(member)),
    memberCount: members.length,
  };
}
