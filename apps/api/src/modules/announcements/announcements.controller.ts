import { Body, Controller, Delete, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { OkResponse } from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { AnnouncementsService } from './announcements.service';
import { CreateAnnouncementDto } from './dto/create-announcement.dto';

@ApiTags('announcements')
@Controller({ path: 'announcements', version: '1' })
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  @Post()
  @ApiOperation({ summary: 'Send an announcement, now or on a date (HR, Admin, Owner)' })
  async create(
    @Body() dto: CreateAnnouncementDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<OkResponse> {
    await this.announcements.create(actorOf(user), {
      ...dto,
      departmentId: dto.departmentId ?? null,
      publishOn: dto.publishOn ?? null,
      publishAt: dto.publishAt ?? null,
    });
    return { ok: true };
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete an announcement' })
  async remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: UserPrincipal,
  ): Promise<OkResponse> {
    await this.announcements.remove(actorOf(user), id);
    return { ok: true };
  }
}
