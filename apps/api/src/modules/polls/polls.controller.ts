import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiForbiddenResponse, ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PaginatedResponse, Poll } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../rbac/permission';
import { CastVoteDto, CreatePollDto, ListPollsDto, UpdatePollDto } from './dto/poll.dto';
import { type PollInput, PollsService } from './polls.service';

/**
 * Polls.
 *
 * Reading needs no capability, and voting needs one every role holds: a poll is put to the
 * whole organisation, so anybody who can sign in can see it and answer it. Asking the
 * question -- opening a poll, editing one nobody has answered yet, closing it, withdrawing
 * it -- requires `poll:manage`, which is HR's and an administrator's.
 *
 * Every response is scoped to the caller for one field only: `myOptionId`, which is their own
 * answer. Nothing here reports how a named colleague voted.
 */
@ApiTags('polls')
@Controller({ path: 'polls', version: '1' })
export class PollsController {
  constructor(private readonly polls: PollsService) {}

  @Get()
  @ApiOperation({
    summary: 'Polls, newest first',
    description:
      'Open and closed polls with their running percentages, plus the answer the caller gave. Withdrawn polls are excluded for everybody.',
  })
  list(
    @Query() query: ListPollsDto,
    @CurrentUser('id') userId: string,
  ): Promise<PaginatedResponse<Poll>> {
    return this.polls.list({ page: query.page, pageSize: query.pageSize }, userId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One poll, with its result' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ): Promise<Poll> {
    return this.polls.findOne(id, userId);
  }

  @Post()
  @Permissions(Permission.POLL_MANAGE)
  @ApiOperation({
    summary: 'Open a poll (HR and Admin)',
    description:
      'Two to ten answers. Give `closesAt` for a poll that stops on its own, or omit it to close the poll by hand.',
  })
  @ApiForbiddenResponse({ description: 'Insufficient permissions.' })
  create(@Body() dto: CreatePollDto, @CurrentUser('id') actorUserId: string): Promise<Poll> {
    return this.polls.create(inputOf(dto), actorUserId);
  }

  @Patch(':id')
  @Permissions(Permission.POLL_MANAGE)
  @ApiOperation({
    summary: 'Edit a poll nobody has voted in yet (HR and Admin)',
    description:
      'Refused with `POLL_HAS_VOTES` once anybody has answered: rewording a question or an answer would change what an existing vote meant.',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePollDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Poll> {
    return this.polls.update(id, partialInputOf(dto), actorUserId);
  }

  @Post(':id/close')
  @Permissions(Permission.POLL_MANAGE)
  @ApiOperation({ summary: 'Stop the voting now (HR and Admin)' })
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<Poll> {
    return this.polls.close(id, actorUserId);
  }

  @Delete(':id')
  @Permissions(Permission.POLL_MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Withdraw a poll (HR and Admin)',
    description:
      'Archived rather than deleted: people answered it, so the question and the answers are kept.',
  })
  @ApiNoContentResponse()
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<void> {
    return this.polls.archive(id, actorUserId);
  }

  @Post(':id/vote')
  @Permissions(Permission.POLL_VOTE)
  @ApiOperation({
    summary: 'Cast a vote, or change the one already cast',
    description:
      'One vote per person, enforced by a unique key, so calling this twice moves the vote rather than adding one.',
  })
  vote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CastVoteDto,
    @CurrentUser('id') userId: string,
  ): Promise<Poll> {
    return this.polls.vote(id, dto.optionId, userId);
  }
}

function inputOf(dto: CreatePollDto): PollInput {
  return {
    question: dto.question,
    description: dto.description ?? null,
    closesAt: dto.closesAt ? new Date(dto.closesAt) : null,
    options: dto.options,
  };
}

/**
 * Only what was actually sent.
 *
 * `closesAt` distinguishes absent from null on purpose: omitting it leaves the deadline
 * alone, while sending it empty removes the deadline and turns the poll into one that closes
 * by hand. Collapsing the two would silently drop a deadline on every unrelated edit.
 */
function partialInputOf(dto: UpdatePollDto): Partial<PollInput> {
  const input: Partial<PollInput> = {};

  if (dto.question !== undefined) input.question = dto.question;
  if (dto.description !== undefined) input.description = dto.description;
  if (dto.options !== undefined) input.options = dto.options;
  if (dto.closesAt !== undefined) input.closesAt = dto.closesAt ? new Date(dto.closesAt) : null;

  return input;
}
