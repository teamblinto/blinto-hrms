import { Controller, Delete, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { TelegramConnectLink } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../rbac/permission';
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
  constructor(private readonly links: TelegramLinkService) {}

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
}
