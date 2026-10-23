import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Team } from '@repo/types';
import { DataSource, IsNull, Repository, type EntityManager } from 'typeorm';

import { databaseErrorCode, PostgresErrorCode } from '../../database/database-error';
import { TeamEntity, UserEntity } from '../../database/entities';
import { UserStatus } from '../../database/enums';
import { AuditAction, AuditService } from '../audit/audit.service';
import { toPersonSummary } from '../users/user.mapper';

export interface TeamInput {
  name: string;
  description?: string | null;
}

export interface TeamChanges {
  name?: string;
  description?: string | null;
  isActive?: boolean;
}

/**
 * Teams and who is in them.
 *
 * Membership is the single `users.team_id` column, so an employee is in at most one team by
 * construction -- the database cannot hold two -- and moving somebody is one update rather
 * than a remove and an add that could half-happen. Each change takes the leave lock of every
 * team it touches, the same lock an approval takes, so moving somebody cannot interleave with
 * an approval that is checking that team's capacity.
 *
 * Team conflicts are read from current membership, so a move changes them the moment it is
 * saved. Past leave keeps the team it was decided in on its own row, for the audit trail.
 */
@Injectable()
export class TeamsService {
  constructor(
    @InjectRepository(TeamEntity)
    private readonly teams: Repository<TeamEntity>,
    private readonly audit: AuditService,
    private readonly dataSource: DataSource,
  ) {}

  async list(includeInactive = true): Promise<Team[]> {
    const rows = await this.teams.find({
      where: includeInactive ? {} : { isActive: true },
      relations: { members: { department: true, designation: true } },
      order: { name: 'ASC' },
    });

    return rows.map(toTeam);
  }

  async get(id: string): Promise<Team> {
    return toTeam(await this.load(id));
  }

  async create(input: TeamInput, actorUserId: string): Promise<Team> {
    const name = input.name.trim();

    if (!name) {
      throw new BadRequestException('A team needs a name.');
    }

    const saved = await this.saveUnique(() =>
      this.teams.save(
        this.teams.create({ name, description: blankToNull(input.description), isActive: true }),
      ),
    );

    await this.audit.record({
      actorUserId,
      action: AuditAction.TEAM_CREATED,
      entityType: 'team',
      entityId: saved.id,
      newValues: { name: saved.name },
    });

    return this.get(saved.id);
  }

  async update(id: string, changes: TeamChanges, actorUserId: string): Promise<Team> {
    const before = await this.load(id);
    const patch: Partial<TeamEntity> = {};

    if (changes.name !== undefined) {
      const name = changes.name.trim();

      if (!name) {
        throw new BadRequestException('A team needs a name.');
      }

      patch.name = name;
    }

    if (changes.description !== undefined) {
      patch.description = blankToNull(changes.description);
    }

    if (changes.isActive !== undefined) {
      patch.isActive = changes.isActive;
    }

    await this.saveUnique(() => this.teams.update({ id }, patch));

    await this.audit.record({
      actorUserId,
      action: AuditAction.TEAM_UPDATED,
      entityType: 'team',
      entityId: id,
      oldValues: { name: before.name, description: before.description, isActive: before.isActive },
      newValues: patch,
    });

    return this.get(id);
  }

  /**
   * Puts an employee in a team, moving them out of any other.
   *
   * One update of one column, so there is never a moment they are in two teams or in none by
   * accident. Refused for an inactive team, which accepts no new members, and for an account
   * that is not active.
   */
  async assign(teamId: string, userId: string, actorUserId: string): Promise<Team> {
    await this.dataSource.transaction(async (manager) => {
      const team = await manager.getRepository(TeamEntity).findOne({ where: { id: teamId } });

      if (!team) {
        throw new NotFoundException('Team not found.');
      }

      if (!team.isActive) {
        throw new ConflictException({
          code: 'TEAM_INACTIVE',
          message: `${team.name} is inactive. Reactivate it before adding members.`,
        });
      }

      const user = await this.lockMember(manager, userId);

      if (user.status !== UserStatus.ACTIVE) {
        throw new ConflictException({
          code: 'TEAM_MEMBER_INACTIVE',
          message: 'Only active employees can be added to a team.',
        });
      }

      if (user.teamId === teamId) {
        return;
      }

      await lockTeams(manager, [user.teamId, teamId]);
      await manager.getRepository(UserEntity).update({ id: userId }, { teamId });

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.TEAM_MEMBERS_CHANGED,
          entityType: 'team',
          entityId: teamId,
          oldValues: { userId, teamId: user.teamId },
          newValues: { userId, teamId },
        },
        manager,
      );
    });

    return this.get(teamId);
  }

  /** Takes an employee out of a team, leaving them in none. */
  async remove(teamId: string, userId: string, actorUserId: string): Promise<Team> {
    await this.dataSource.transaction(async (manager) => {
      const user = await this.lockMember(manager, userId);

      if (user.teamId !== teamId) {
        throw new NotFoundException('That employee is not a member of this team.');
      }

      await lockTeams(manager, [teamId]);
      await manager.getRepository(UserEntity).update({ id: userId }, { teamId: null });

      await this.audit.record(
        {
          actorUserId,
          action: AuditAction.TEAM_MEMBERS_CHANGED,
          entityType: 'team',
          entityId: teamId,
          oldValues: { userId, teamId },
          newValues: { userId, teamId: null },
        },
        manager,
      );
    });

    return this.get(teamId);
  }

  private async load(id: string): Promise<TeamEntity> {
    const team = await this.teams.findOne({
      where: { id },
      relations: { members: { department: true, designation: true } },
    });

    if (!team) {
      throw new NotFoundException('Team not found.');
    }

    return team;
  }

  private async lockMember(manager: EntityManager, userId: string): Promise<UserEntity> {
    const user = await manager.getRepository(UserEntity).findOne({
      where: { id: userId, deletedAt: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });

    if (!user) {
      throw new NotFoundException('Employee not found.');
    }

    return user;
  }

  private async saveUnique<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (databaseErrorCode(error) === PostgresErrorCode.UNIQUE_VIOLATION) {
        throw new ConflictException({
          code: 'TEAM_NAME_TAKEN',
          message: 'A team with that name already exists.',
        });
      }

      throw error;
    }
  }
}

/**
 * The same leave lock an approval takes on a team, for every team a membership change
 * touches, in a fixed order so two moves can never wait on each other.
 */
async function lockTeams(manager: EntityManager, teamIds: (string | null)[]): Promise<void> {
  const ids = [...new Set(teamIds.filter((id): id is string => id !== null))].sort();

  for (const id of ids) {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [
      'leave-team',
      id,
    ]);
  }
}

function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();

  return trimmed === '' ? null : (trimmed ?? null);
}

function toTeam(row: TeamEntity): Team {
  const members = (row.members ?? [])
    .filter((member) => member.deletedAt === null && member.status !== UserStatus.PENDING)
    .map(toPersonSummary)
    .sort((left, right) => left.fullName.localeCompare(right.fullName));

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isActive: row.isActive,
    memberCount: members.length,
    members,
    createdAt: row.createdAt.toISOString(),
  };
}
