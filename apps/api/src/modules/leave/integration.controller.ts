import { Controller, ForbiddenException, Get, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { canManage } from '@repo/domain';
import type { LeaveScore } from '@repo/types';
import type { Request } from 'express';

import { actorOf, FORBIDDEN } from '../../common/actor';
import { ApiKeyScope } from '../../common/decorators/api-key-scope.decorator';
import { MonthQueryDto } from './dto/leave.dto';
import { ScoresService } from './scores.service';

/** Frozen integration endpoint (SPEC §4.10): API key `leave:read:any`, or a canManage person. */
@ApiTags('integration')
@Controller({ path: 'leave', version: '1' })
export class LeaveIntegrationController {
  constructor(private readonly scores: ScoresService) {}

  @Get('scores')
  @ApiKeyScope('leave:read:any')
  @ApiOperation({ summary: "Every employee's leave score for a month" })
  list(@Req() req: Request, @Query() q: MonthQueryDto): Promise<LeaveScore[]> {
    if (req.user?.kind !== 'apiKey' && !canManage(actorOf(req))) {
      throw new ForbiddenException(FORBIDDEN);
    }
    return this.scores.scores(q.month);
  }
}
