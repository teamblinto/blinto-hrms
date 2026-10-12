import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiConflictResponse, ApiForbiddenResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { PaginatedResponse, ScoreAdjustment, ScoreAdjustmentResult } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../database/enums';
import { Permission } from '../rbac/permission';
import {
  CreateScoreAdjustmentDto,
  ListScoreAdjustmentsDto,
  UpdateScoreAdjustmentDto,
} from './dto/score-adjustment.dto';
import { ScoreAdjustmentsService } from './score-adjustments.service';

/**
 * Corrections to individual deductions on attendance and leave scores. Administrators only.
 *
 * Guarded twice over, on the whole controller. The role check is the rule itself -- nobody
 * below administrator, whatever their overrides say -- and the capability is what the
 * screens read to decide whether to offer the controls. `score:adjust` cannot be granted to
 * anybody else, so the two always agree; holding both means neither alone is the only
 * thing between an employee and their own score.
 *
 * Reading a score needs none of this: the score endpoints already say whether a figure was
 * adjusted. These routes are for the adjustments themselves -- who changed what, and why.
 */
@ApiTags('score-adjustments')
@Controller({ path: 'score-adjustments', version: '1' })
@Roles(Role.ADMIN)
@Permissions(Permission.SCORE_ADJUST)
@ApiForbiddenResponse({ description: 'Administrators only.' })
export class ScoreAdjustmentsController {
  constructor(private readonly adjustments: ScoreAdjustmentsService) {}

  @Get()
  @ApiOperation({ summary: 'Score adjustments, filterable by month, score and employee' })
  list(@Query() query: ListScoreAdjustmentsDto): Promise<PaginatedResponse<ScoreAdjustment>> {
    return this.adjustments.list({
      month: query.month,
      scoreType: query.scoreType,
      userId: query.userId,
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'One score adjustment' })
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<ScoreAdjustment> {
    return this.adjustments.findOne(id);
  }

  @Post()
  @ApiOperation({
    summary: 'Override one deduction on one employee’s score for one month',
    description:
      'The attendance and leave records are not changed. Answers with the adjustment and the score as it now stands. One adjustment per employee, score, month and criterion: a second is refused with 409 -- change the existing one instead.',
  })
  @ApiConflictResponse({ description: 'That criterion is already adjusted for the month.' })
  create(
    @Body() dto: CreateScoreAdjustmentDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ScoreAdjustmentResult> {
    return this.adjustments.create(
      {
        userId: dto.userId,
        scoreType: dto.scoreType,
        month: dto.month,
        criterion: dto.criterion,
        adjustedDeduction: dto.adjustedDeduction,
        adjustedCount: dto.adjustedCount ?? null,
        reason: dto.reason,
      },
      actorUserId,
    );
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Change an adjustment’s deduction, count or reason',
    description: 'A reason is required on every change, so the history says why each was made.',
  })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateScoreAdjustmentDto,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ScoreAdjustmentResult> {
    return this.adjustments.update(
      id,
      {
        adjustedDeduction: dto.adjustedDeduction,
        adjustedCount: dto.adjustedCount,
        reason: dto.reason,
      },
      actorUserId,
    );
  }

  @Delete(':id')
  @ApiOperation({
    summary: 'Remove an adjustment, returning the criterion to its calculated deduction',
    description: 'Answers with the score as it now stands. The audit log keeps what was removed.',
  })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorUserId: string,
  ): Promise<ScoreAdjustmentResult> {
    return this.adjustments.remove(id, actorUserId);
  }
}
