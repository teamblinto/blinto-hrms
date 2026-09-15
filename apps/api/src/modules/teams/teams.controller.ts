import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PersonSummary, Team, TeamSummary } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { Permission } from '../rbac/permission';
import {
  CreateTeamDto,
  SetTeamLeadDto,
  SetTeamMembersDto,
  TeamQueryDto,
  UpdateTeamDto,
} from './dto/team.dto';
import { TeamsService } from './teams.service';

/**
 * The organisation chart, and the only screen that decides who approves whose leave.
 *
 * Reading the list needs no capability beyond being signed in: a team and its lead are the
 * answer to "who do I ask", which is a question every employee has. Every write needs
 * `config:teams`, because appointing a lead hands somebody an approval queue -- that is closer
 * to a change of access than to renaming a department, and it is guarded accordingly.
 */
@ApiTags('teams')
@Controller({ path: 'teams', version: '1' })
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get()
  @ApiOperation({ summary: 'Every team, with its lead and members' })
  list(@Query() query: TeamQueryDto): Promise<Team[]> {
    return this.teams.list(query.includeInactive);
  }

  /**
   * Everybody not already in a team.
   *
   * Behind the write capability rather than open, because it is a list of people who are
   * *not* somewhere -- of no use to anybody except whoever is building a team, and a roster of
   * the unassigned is not something an ordinary employee has a reason to read.
   */
  @Get('unassigned')
  @Permissions(Permission.CONFIG_TEAMS)
  @ApiOperation({ summary: 'People available to be added to a team (Admin)' })
  unassigned(): Promise<PersonSummary[]> {
    return this.teams.unassigned();
  }

  /** The signed-in person's own team and approver, for the profile card. */
  @Get('mine')
  @ApiOperation({ summary: 'Your team, and who decides your leave' })
  mine(@CurrentUser() user: RequestUser): Promise<TeamSummary | null> {
    return this.teams.summaryFor(user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One team' })
  @ApiOkResponse({ description: 'The team, its lead, and its members.' })
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Team> {
    return this.teams.findOne(id);
  }

  @Post()
  @Permissions(Permission.CONFIG_TEAMS)
  @ApiOperation({ summary: 'Create a team (Admin)' })
  create(@Body() dto: CreateTeamDto, @CurrentUser() user: RequestUser): Promise<Team> {
    return this.teams.create(dto, user.id);
  }

  @Patch(':id')
  @Permissions(Permission.CONFIG_TEAMS)
  @ApiOperation({ summary: 'Rename a team, resize it, or switch it off (Admin)' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTeamDto,
    @CurrentUser() user: RequestUser,
  ): Promise<Team> {
    return this.teams.update(id, dto, user.id);
  }

  /** The whole membership after the edit, not the additions. */
  @Patch(':id/members')
  @Permissions(Permission.CONFIG_TEAMS)
  @ApiOperation({ summary: 'Replace a team’s membership (Admin)' })
  async setMembers(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetTeamMembersDto,
    @CurrentUser() user: RequestUser,
  ): Promise<Team> {
    await this.teams.setMembers(id, dto.memberIds, user.id);

    return this.teams.findOne(id);
  }

  @Patch(':id/lead')
  @Permissions(Permission.CONFIG_TEAMS)
  @ApiOperation({ summary: 'Appoint or remove the team lead (Admin)' })
  async setLead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetTeamLeadDto,
    @CurrentUser() user: RequestUser,
  ): Promise<Team> {
    await this.teams.setLead(id, dto.leadUserId, user.id);

    return this.teams.findOne(id);
  }
}
