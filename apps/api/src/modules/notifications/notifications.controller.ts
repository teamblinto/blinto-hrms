import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, Sse } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Notification, NotificationCounts } from '@repo/types';
import { map, merge, type Observable, interval } from 'rxjs';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { ListNotificationsDto, MarkReadDto } from './dto/notification.dto';
import { NotificationStreamService } from './notification-stream.service';
import { NotificationsService } from './notifications.service';

/**
 * Proxies and load balancers close a quiet connection, so the stream sends a comment
 * every 25 seconds to keep it open. It carries nothing the client needs to act on.
 */
const KEEPALIVE_MS = 25_000;

/**
 * The bell, the sidebar counts, and the live stream behind both.
 *
 * Everything here is scoped to the caller: there is no way to read another person's
 * notifications, because a recipient row is the only thing that grants access and the
 * queries filter on it rather than taking a user id from the request.
 */
@ApiTags('notifications')
@Controller({ path: 'notifications', version: '1' })
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly stream: NotificationStreamService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Your notifications, newest first' })
  list(
    @Query() query: ListNotificationsDto,
    @CurrentUser('id') userId: string,
  ): Promise<Notification[]> {
    return this.notifications.list(userId, {
      ...(query.category ? { category: query.category } : {}),
      limit: query.limit,
    });
  }

  @Get('counts')
  @ApiOperation({
    summary: 'Unread totals for the bell badge and each sidebar section',
    description: 'Both surfaces read these same numbers, so they cannot disagree.',
  })
  @ApiOkResponse()
  counts(@CurrentUser('id') userId: string): Promise<NotificationCounts> {
    return this.notifications.counts(userId);
  }

  @Post('seen')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Opening the bell',
    description:
      'Clears the badge without clearing the per-item highlight, so glancing at the bell does not lose your place.',
  })
  markSeen(@CurrentUser('id') userId: string): Promise<void> {
    return this.notifications.markAllSeen(userId);
  }

  @Post('read')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Mark specific notifications, or a whole category, as read',
    description: 'Visiting a section clears its sidebar count; clicking an item clears just that.',
  })
  markRead(@Body() dto: MarkReadDto, @CurrentUser('id') userId: string): Promise<void> {
    return this.notifications.markRead(userId, dto.ids ?? [], dto.category);
  }

  /**
   * The live channel: notifications addressed to this user, and presence for everyone.
   *
   * Server-sent rather than a WebSocket because nothing here needs the browser to talk
   * back -- marking as read is an ordinary request. That keeps the transport to one HTTP
   * endpoint the cookie already authenticates, with reconnection handled by the browser
   * instead of by us.
   */
  @Sse('stream')
  @ApiExcludeEndpoint()
  stream$(@CurrentUser() user: RequestUser): Observable<{ data: string; type: string }> {
    return merge(
      this.stream.streamFor(user.id),
      interval(KEEPALIVE_MS).pipe(
        map(() => ({ type: 'ping', data: JSON.stringify({ at: new Date().toISOString() }) })),
      ),
    );
  }
}
