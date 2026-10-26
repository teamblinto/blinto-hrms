import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiConflictResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Team } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../rbac/permission';
import { CreateTeamDto, UpdateTeamDto } from './dto/team.dto';
import { TeamsService } from './teams.service';

/**
 * Teams: who covers for whom, and therefore whose leave can clash.
 *
 * Read by anybody who reads the organisation's leave, since the conflict view is built on
 * them; changed only with `team:manage`, which HR and administrators hold.
 */
@ApiTags('teams')
@Controller({ path: 'teams', version: '1' })
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get()
  @Permissions(Permission.LEAVE_READ_ANY)
  @ApiOperation({ summary: 'Every team with its members (HR and Admin)' })
  list(): Promise<Team[]> {
    return this.teams.list();
  }

  @Get(':id')
  @Permissions(Permission.LEAVE_READ_ANY)
  @ApiOperation({ summary: 'One team with its members (HR and Admin)' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<Team> {
    return this.teams.get(id);
  }

  @Post()
  @Permissions(Permission.TEAM_MANAGE)
  @ApiOperation({ summary: 'Create a team' })
  @ApiConflictResponse({ description: 'A team with that name already exists.' })
  create(@Body() dto: CreateTeamDto, @CurrentUser('id') actorUserId: string): Promise<Team> {
    return this.teams.create({ name: dto.name, description: dto.description ?? null }, actorUserId);
  }

  @Patch(':id')
  @Permissions(Permission.TEAM_MANAGE)
  @ApiOperation({ summary: 'Rename, describe, retire or reactivate a team' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTeamDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Team> {
    return this.teams.update(id, dto, actorUserId);
  }

  @Put(':id/members/:userId')
  @Permissions(Permission.TEAM_MANAGE)
  @ApiOperation({
    summary: 'Put an employee in this team, moving them out of any other',
    description: 'An employee belongs to one team at a time; this replaces their current team.',
  })
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Team> {
    return this.teams.assign(id, userId, actorUserId);
  }

  @Delete(':id/members/:userId')
  @Permissions(Permission.TEAM_MANAGE)
  @ApiOperation({ summary: 'Take an employee out of this team' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Team> {
    return this.teams.remove(id, userId, actorUserId);
  }
}
