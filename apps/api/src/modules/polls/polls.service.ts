import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { PaginatedResponse, Poll, PollStatus } from '@repo/types';
import { DataSource, In, IsNull, Repository } from 'typeorm';

import { PollOptionEntity, PollVoteEntity, PollEntity } from '../../database/entities';
import { AuditAction, AuditService } from '../audit/audit.service';
import { toPersonSummary } from '../users/user.mapper';
import { tallyPoll } from './poll-tally';

export interface PollInput {
  question: string;
  description: string | null;
  /** Null for a poll that runs until somebody closes it. */
  closesAt: Date | null;
  /** The answers, in the order they should be shown. */
  options: string[];
}

export interface ListPollsQuery {
  page: number;
  pageSize: number;
}

/**
 * Polls: the question, the answers, and the running percentages.
 *
 * Two rules are worth stating before the code, because both are enforced rather than
 * requested.
 *
 * **One vote per person, held by the database.** The unique key on `(poll_id, user_id)` is
 * what makes it true; the service only ever writes through it. Changing your mind updates
 * that row, so the total is always the number of people who answered rather than the number
 * of times somebody clicked.
 *
 * **A poll with votes cannot be reworded.** Editing the question, or an answer's wording,
 * changes what an existing vote meant, and nothing in the result would show that it had
 * happened. So the poll is fully editable until the first vote arrives and frozen afterwards;
 * what remains available is closing it.
 *
 * Individual answers never leave this service. The tally is a count per option, and
 * `myOptionId` is scoped to the reader, so no response says how a named colleague voted.
 */
@Injectable()
export class PollsService {
  constructor(
    @InjectRepository(PollEntity)
    private readonly polls: Repository<PollEntity>,
    @InjectRepository(PollOptionEntity)
    private readonly options: Repository<PollOptionEntity>,
    @InjectRepository(PollVoteEntity)
    private readonly votes: Repository<PollVoteEntity>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListPollsQuery, readerUserId: string): Promise<PaginatedResponse<Poll>> {
    const [rows, total] = await this.polls.findAndCount({
      where: { archivedAt: IsNull() },
      relations: { options: true, createdBy: true },
      // Newest first. Not "open ones first": a poll is nearly always the most recent thing
      // on the board while it is open, and an order that depended on a deadline passing
      // would reshuffle the page under whoever was reading it.
      order: { createdAt: 'DESC' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });

    const items = await this.compose(rows, readerUserId);

    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  async findOne(id: string, readerUserId: string): Promise<Poll> {
    const row = await this.polls.findOne({
      where: { id },
      relations: { options: true, createdBy: true },
    });

    if (!row || row.archivedAt) {
      throw new NotFoundException('Poll not found.');
    }

    const [poll] = await this.compose([row], readerUserId);

    if (!poll) {
      throw new NotFoundException('Poll not found.');
    }

    return poll;
  }

  async create(input: PollInput, actorUserId: string): Promise<Poll> {
    const labels = normalizeOptions(input.options);
    assertDeadlineInFuture(input.closesAt);

    const id = await this.dataSource.transaction(async (manager) => {
      const poll = await manager.getRepository(PollEntity).save(
        manager.getRepository(PollEntity).create({
          question: input.question.trim(),
          description: input.description?.trim() ?? null,
          closesAt: input.closesAt,
          createdById: actorUserId,
        }),
      );

      await manager.getRepository(PollOptionEntity).insert(
        labels.map((label, index) => ({
          pollId: poll.id,
          label,
          displayOrder: index + 1,
        })),
      );

      return poll.id;
    });

    await this.audit.record({
      actorUserId,
      action: AuditAction.POLL_CREATED,
      entityType: 'poll',
      entityId: id,
      newValues: { question: input.question.trim(), options: labels },
    });

    return this.findOne(id, actorUserId);
  }

  /**
   * Edits a poll nobody has voted in yet.
   *
   * Supplying `options` replaces the whole set rather than merging into it, which is safe
   * precisely because there are no votes to strand: an option is only ever removed while
   * nothing points at it.
   */
  async update(id: string, input: Partial<PollInput>, actorUserId: string): Promise<Poll> {
    const existing = await this.polls.findOne({ where: { id } });

    if (!existing || existing.archivedAt) {
      throw new NotFoundException('Poll not found.');
    }

    if ((await this.votes.countBy({ pollId: id })) > 0) {
      throw new BadRequestException({
        code: 'POLL_HAS_VOTES',
        message:
          'People have already voted, so the question and its answers can no longer be changed. Close this poll and open a new one instead.',
      });
    }

    const labels = input.options === undefined ? null : normalizeOptions(input.options);

    if (input.closesAt !== undefined) {
      assertDeadlineInFuture(input.closesAt);
    }

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(PollEntity).update(
        { id },
        {
          ...(input.question === undefined ? {} : { question: input.question.trim() }),
          ...(input.description === undefined
            ? {}
            : { description: input.description?.trim() ?? null }),
          ...(input.closesAt === undefined ? {} : { closesAt: input.closesAt }),
        },
      );

      if (labels) {
        await manager.getRepository(PollOptionEntity).delete({ pollId: id });
        await manager.getRepository(PollOptionEntity).insert(
          labels.map((label, index) => ({
            pollId: id,
            label,
            displayOrder: index + 1,
          })),
        );
      }
    });

    await this.audit.record({
      actorUserId,
      action: AuditAction.POLL_UPDATED,
      entityType: 'poll',
      entityId: id,
      oldValues: { question: existing.question },
      newValues: {
        question: input.question ?? existing.question,
        ...(labels ? { options: labels } : {}),
      },
    });

    return this.findOne(id, actorUserId);
  }

  /**
   * Stops the voting now.
   *
   * Recorded as its own timestamp rather than by moving the deadline, so a poll that was cut
   * short still shows the deadline it was given -- which is the part somebody would query.
   */
  async close(id: string, actorUserId: string): Promise<Poll> {
    const existing = await this.polls.findOne({ where: { id } });

    if (!existing || existing.archivedAt) {
      throw new NotFoundException('Poll not found.');
    }

    if (pollStatus(existing) === 'CLOSED') {
      throw new BadRequestException({
        code: 'POLL_ALREADY_CLOSED',
        message: 'This poll is already closed.',
      });
    }

    await this.polls.update({ id }, { closedAt: new Date() });
    await this.audit.record({
      actorUserId,
      action: AuditAction.POLL_CLOSED,
      entityType: 'poll',
      entityId: id,
      oldValues: { question: existing.question },
    });

    return this.findOne(id, actorUserId);
  }

  /**
   * Withdraws a poll.
   *
   * Archived rather than deleted: people answered it, and removing the rows would erase both
   * the question the organisation asked and the answers it was given.
   */
  async archive(id: string, actorUserId: string): Promise<void> {
    const existing = await this.polls.findOne({ where: { id } });

    if (!existing || existing.archivedAt) {
      throw new NotFoundException('Poll not found.');
    }

    await this.polls.update({ id }, { archivedAt: new Date() });
    await this.audit.record({
      actorUserId,
      action: AuditAction.POLL_ARCHIVED,
      entityType: 'poll',
      entityId: id,
      oldValues: { question: existing.question },
    });
  }

  /**
   * Casts a vote, or moves one already cast.
   *
   * A single upsert through the unique key rather than a read followed by a write: the
   * read-then-write version is a race that two clicks on a slow connection can win, and the
   * outcome would be two rows for one person and a percentage of nothing.
   */
  async vote(pollId: string, optionId: string, userId: string): Promise<Poll> {
    const poll = await this.polls.findOne({ where: { id: pollId } });

    if (!poll || poll.archivedAt) {
      throw new NotFoundException('Poll not found.');
    }

    if (pollStatus(poll) === 'CLOSED') {
      throw new BadRequestException({
        code: 'POLL_CLOSED',
        message: 'Voting on this poll has closed.',
      });
    }

    // Checked against this poll, not merely that the option exists: an option id from another
    // poll would otherwise be recorded against this one, and the stored `poll_id` would
    // disagree with the option it points at.
    if (!(await this.options.existsBy({ id: optionId, pollId }))) {
      throw new NotFoundException('That answer is not one of this poll’s options.');
    }

    await this.votes
      .createQueryBuilder()
      .insert()
      .values({ pollId, pollOptionId: optionId, userId })
      .orUpdate(['poll_option_id', 'updated_at'], ['poll_id', 'user_id'])
      .execute();

    return this.findOne(pollId, userId);
  }

  /**
   * Attaches the counts and the reader's own answer to a page of polls.
   *
   * Two queries for the whole page rather than two per poll: the board shows several at once,
   * and counting inside a loop is how a list page acquires a dozen round trips.
   */
  private async compose(rows: PollEntity[], readerUserId: string): Promise<Poll[]> {
    if (rows.length === 0) {
      return [];
    }

    const pollIds = rows.map((row) => row.id);

    const counts = await this.votes
      .createQueryBuilder('vote')
      .select('vote.poll_option_id', 'optionId')
      .addSelect('COUNT(*)::int', 'votes')
      .where('vote.poll_id IN (:...pollIds)', { pollIds })
      .groupBy('vote.poll_option_id')
      .getRawMany<{ optionId: string; votes: number }>();

    const votesByOption = new Map(counts.map((row) => [row.optionId, Number(row.votes)]));

    const mine = await this.votes.find({
      where: { pollId: In(pollIds), userId: readerUserId },
      select: { pollId: true, pollOptionId: true },
    });

    const myOptionByPoll = new Map(mine.map((vote) => [vote.pollId, vote.pollOptionId]));

    return rows.map((row) => {
      const status = pollStatus(row);
      const tally = tallyPoll(
        (row.options ?? []).map((option) => ({
          id: option.id,
          label: option.label,
          displayOrder: option.displayOrder,
          votes: votesByOption.get(option.id) ?? 0,
        })),
      );

      return {
        id: row.id,
        question: row.question,
        description: row.description,
        status,
        options: tally.options,
        totalVotes: tally.totalVotes,
        myOptionId: myOptionByPoll.get(row.id) ?? null,
        closesAt: row.closesAt?.toISOString() ?? null,
        closedAt: row.closedAt?.toISOString() ?? null,
        canVote: status === 'OPEN',
        // Frozen by the first vote, whoever cast it: rewording an answer somebody has already
        // chosen changes what their vote meant.
        editable: tally.totalVotes === 0,
        createdBy: row.createdBy ? toPersonSummary(row.createdBy) : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });
  }
}

/**
 * The state, read from the two timestamps rather than from a column.
 *
 * The same row reports "open" before its deadline and "closed" after it, without anything
 * having to run in between -- which is what stops a poll accepting a vote a minute after the
 * deadline it advertised.
 */
export function pollStatus(row: PollEntity, now: Date = new Date()): PollStatus {
  if (row.archivedAt) {
    return 'ARCHIVED';
  }

  if (row.closedAt) {
    return 'CLOSED';
  }

  return row.closesAt && row.closesAt.getTime() <= now.getTime() ? 'CLOSED' : 'OPEN';
}

/**
 * Trims the answers and refuses a set that could not produce a readable result.
 *
 * Two identical labels are rejected here as well as by the unique key, because the message
 * matters: a constraint violation reaching the client as a database error tells whoever wrote
 * the poll nothing about which answer to change.
 */
function normalizeOptions(options: string[]): string[] {
  const labels = options.map((label) => label.trim()).filter((label) => label.length > 0);

  if (labels.length < 2) {
    throw new BadRequestException({
      code: 'POLL_NEEDS_OPTIONS',
      message: 'A poll needs at least two answers to choose between.',
    });
  }

  const seen = new Set<string>();

  for (const label of labels) {
    const key = label.toLocaleLowerCase();

    if (seen.has(key)) {
      throw new BadRequestException({
        code: 'POLL_DUPLICATE_OPTION',
        message: `"${label}" appears twice. Two answers worded the same way cannot be told apart in the result.`,
      });
    }

    seen.add(key);
  }

  return labels;
}

/**
 * A deadline in the past would open a poll that is already closed -- so the screen would show
 * a question nobody can answer, and whoever wrote it would have no idea why.
 */
function assertDeadlineInFuture(closesAt: Date | null): void {
  if (closesAt && closesAt.getTime() <= Date.now()) {
    throw new BadRequestException({
      code: 'POLL_DEADLINE_PASSED',
      message: 'Choose a closing time in the future, or leave it empty to close the poll by hand.',
    });
  }
}
