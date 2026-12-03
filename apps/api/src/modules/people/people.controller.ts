import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { MemberDetail, MemberListItem, PersonRef } from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { CreateMemberDto, UpdateMemberDto } from './dto/people.dto';
import { PeopleService } from './people.service';

@ApiTags('people')
@Controller({ path: 'people', version: '1' })
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get()
  @ApiOperation({ summary: 'Team members (canViewMembers)' })
  list(@CurrentUser() user: UserPrincipal): Promise<MemberListItem[]> {
    return this.people.list(actorOf(user));
  }

  @Get('reports')
  @ApiOperation({ summary: 'People the caller may pick on My Leave / Team attendance' })
  reports(@CurrentUser() user: UserPrincipal): Promise<PersonRef[]> {
    return this.people.reports(actorOf(user));
  }

  @Get(':id')
  detail(
    @CurrentUser() user: UserPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MemberDetail> {
    return this.people.detail(actorOf(user), id);
  }

  @Post()
  create(@CurrentUser() user: UserPrincipal, @Body() dto: CreateMemberDto): Promise<MemberDetail> {
    return this.people.create(actorOf(user), dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: UserPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMemberDto,
  ): Promise<MemberDetail> {
    return this.people.update(actorOf(user), id, dto);
  }
}
