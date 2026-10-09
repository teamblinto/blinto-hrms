import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Onboarding, OnboardingResponse, OnboardingSummary } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../rbac/permission';
import { SaveOnboardingDto } from './dto/save-onboarding.dto';
import { OnboardingService } from './onboarding.service';

/**
 * A new joiner's checklist.
 *
 * Guarded by the capabilities that already govern somebody's record: reading anyone's for
 * the people who may read any employee, and editing for the people who may edit one -- HR
 * and administrators by default. An employee reads their own, and changes nothing here; the
 * two Telegram lines are theirs to tick, by connecting and joining.
 */
@ApiTags('onboarding')
@Controller({ path: 'onboarding', version: '1' })
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get('me')
  @Permissions(Permission.USER_READ_SELF)
  @ApiOperation({
    summary: 'Your own onboarding checklist',
    description:
      '`onboarding` is null for anybody who never had one, which is everybody who was here before onboarding existed.',
  })
  @ApiOkResponse()
  async mine(@CurrentUser('id') userId: string): Promise<OnboardingResponse> {
    return { onboarding: await this.onboarding.forUser(userId) };
  }

  @Get()
  @Permissions(Permission.USER_READ_ANY)
  @ApiOperation({
    summary: 'Everybody still being onboarded (Admin and HR)',
    description: 'Oldest first, with how far along each person is.',
  })
  @ApiOkResponse()
  inProgress(): Promise<OnboardingSummary[]> {
    return this.onboarding.inProgress();
  }

  @Get(':userId')
  @Permissions(Permission.USER_READ_ANY)
  @ApiOperation({ summary: "An employee's onboarding checklist (Admin and HR)" })
  @ApiOkResponse()
  async forUser(@Param('userId', ParseUUIDPipe) userId: string): Promise<OnboardingResponse> {
    return { onboarding: await this.onboarding.forUser(userId) };
  }

  @Put(':userId')
  @Permissions(Permission.USER_UPDATE_ANY)
  @ApiOperation({
    summary: "Set up or edit an employee's onboarding (Admin and HR)",
    description:
      'The whole checklist each time: documents with an id are kept, without one are added, and any left out are removed. Ticking a document records who and when.',
  })
  @ApiOkResponse()
  @ApiNotFoundResponse({ description: 'No such employee.' })
  save(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SaveOnboardingDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Onboarding> {
    return this.onboarding.save(userId, dto, actorUserId);
  }

  @Post(':userId/complete')
  @Permissions(Permission.USER_UPDATE_ANY)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Close onboarding early (Admin and HR)',
    description: 'Recorded with who closed it. The checklist keeps showing what was left.',
  })
  @ApiOkResponse()
  complete(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Onboarding> {
    return this.onboarding.complete(userId, actorUserId);
  }

  @Post(':userId/reopen')
  @Permissions(Permission.USER_UPDATE_ANY)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reopen a completed onboarding (Admin and HR)' })
  @ApiOkResponse()
  @ApiConflictResponse({ description: 'Nothing is outstanding, so it would complete again.' })
  reopen(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Onboarding> {
    return this.onboarding.reopen(userId, actorUserId);
  }
}
