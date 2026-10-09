import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { TeamGroupStatus, TelegramConnectLink, TelegramLinkStatus } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { Permission } from '../rbac/permission';
import { TeamGroupService } from './team-group.service';
import { TelegramLinkService } from './telegram-link.service';

/**
 * Connecting and disconnecting your own Telegram chat.
 *
 * Self-service only, and there is no administrative equivalent anywhere: a chat id cannot be
 * entered on somebody's behalf, because the only way the application ever learns one is the
 * person messaging the bot themselves. That is a property of Telegram rather than a policy
 * decision here, and it happens to give exactly the right consent model -- reminders reach a
 * personal phone, and connecting is the only way to ask for them.
 *
 * Both routes act on the caller. There is no id in the path to get wrong.
 */
@ApiTags('telegram')
@Controller({ path: 'integrations/telegram', version: '1' })
export class TelegramController {
  constructor(
    private readonly links: TelegramLinkService,
    private readonly teamGroup: TeamGroupService,
  ) {}

  @Post('link')
  @Permissions(Permission.USER_UPDATE_SELF)
  @ApiOperation({
    summary: 'Start connecting your Telegram account',
    description:
      'Returns a single-use deep link. Opening it in Telegram and pressing Start connects the chat to your account; it expires in fifteen minutes and asking again invalidates the last one.',
  })
  @ApiOkResponse()
  link(@CurrentUser('id') userId: string): Promise<TelegramConnectLink> {
    return this.links.createLink(userId);
  }

  @Get('link')
  @Permissions(Permission.USER_READ_SELF)
  @ApiOperation({
    summary: 'Whether your Telegram is connected yet',
    description:
      'Polled by the profile screen while somebody is in Telegram pressing Start: the browser cannot see that happen, because Telegram reports it to the bot rather than to the page. Deliberately two fields, so asking every couple of seconds costs nothing.',
  })
  @ApiOkResponse()
  status(@CurrentUser() user: RequestUser): TelegramLinkStatus {
    return {
      linked: user.telegramChatId !== null,
      username: user.telegramUsername,
    };
  }

  @Delete('link')
  @Permissions(Permission.USER_UPDATE_SELF)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Disconnect your Telegram account',
    description: 'Stops every reminder. Sending /stop to the bot does the same thing.',
  })
  async unlink(@CurrentUser('id') userId: string): Promise<void> {
    await this.links.disconnect(userId);
  }

  @Get('team-group/me')
  @Permissions(Permission.USER_READ_SELF)
  @ApiOperation({
    summary: 'Where you stand with the team group',
    description:
      'Whether a team group is set up, whether you are in it, and -- while one is waiting for you -- your personal join link and when it runs out.',
  })
  @ApiOkResponse()
  myTeamGroup(@CurrentUser('id') userId: string): Promise<TeamGroupStatus> {
    return this.teamGroup.status(userId, true);
  }

  @Post('team-group/me/link')
  @Permissions(Permission.USER_UPDATE_SELF)
  // A handful a minute is plenty for a person; each one is a call to Telegram.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send yourself a link into the team group',
    description:
      'The bot sends it in your private chat, and it is returned here too. A link sent in the last minute is reused rather than replaced. Requires a connected Telegram.',
  })
  @ApiOkResponse()
  sendMyTeamGroupLink(@CurrentUser('id') userId: string): Promise<TeamGroupStatus> {
    return this.teamGroup.invite(userId, userId);
  }

  @Get('team-group/:userId')
  @Permissions(Permission.USER_READ_ANY)
  @ApiOperation({
    summary: 'Where an employee stands with the team group (Admin and HR)',
    description: 'Never includes their link: it is theirs to use.',
  })
  @ApiOkResponse()
  teamGroupFor(@Param('userId', ParseUUIDPipe) userId: string): Promise<TeamGroupStatus> {
    return this.teamGroup.status(userId, false);
  }

  @Post('team-group/:userId/invite')
  @Permissions(Permission.USER_UPDATE_ANY)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send an employee a link into the team group (Admin and HR)',
    description:
      'The bot sends it in their private chat. Refused with a reason when they have not connected Telegram, or the bot may not invite people into the group yet.',
  })
  @ApiOkResponse()
  inviteToTeamGroup(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<TeamGroupStatus> {
    return this.teamGroup.invite(userId, actorUserId);
  }
}
