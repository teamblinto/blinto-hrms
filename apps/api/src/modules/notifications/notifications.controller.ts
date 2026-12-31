import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { NavCounts, NotificationsResponse, OkResponse } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { MarkReadDto } from './dto/mark-read.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@Controller({ version: '1' })
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  feed(@CurrentUser() user: UserPrincipal): Promise<NotificationsResponse> {
    return this.notifications.feed(user);
  }

  @Post('notifications/read')
  @HttpCode(200)
  async markRead(
    @CurrentUser() user: UserPrincipal,
    @Body() dto: MarkReadDto,
  ): Promise<OkResponse> {
    await this.notifications.mark(user, dto.keys, dto.read !== false);
    return { ok: true };
  }

  @Get('nav-counts')
  navCounts(@CurrentUser() user: UserPrincipal): Promise<NavCounts> {
    return this.notifications.navCounts(user);
  }
}
