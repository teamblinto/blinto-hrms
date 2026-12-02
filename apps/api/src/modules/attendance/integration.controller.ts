import { Controller, ForbiddenException, Get, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { canManage } from '@repo/domain';
import type { AttendanceScore } from '@repo/types';
import type { Request } from 'express';

import { actorOf, FORBIDDEN } from '../../common/actor';
import { ApiKeyScope } from '../../common/decorators/api-key-scope.decorator';
import { MonthQueryDto } from './dto/attendance.dto';
import { ScoresService } from './scores.service';

/** Frozen V1 integration shape with V2 values (SPEC §4.10). */
@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class IntegrationController {
  constructor(private readonly scores: ScoresService) {}

  @Get('scores')
  @ApiKeyScope('attendance:read:any')
  @ApiOperation({ summary: "Everyone's attendance score for a month (API key or HR)" })
  list(@Query() query: MonthQueryDto, @Req() request: Request): Promise<AttendanceScore[]> {
    // The guard already checked an API key's scope; people need canManage.
    if (request.user?.kind !== 'apiKey' && !canManage(actorOf(request))) {
      throw new ForbiddenException(FORBIDDEN);
    }

    return this.scores.scores(query.month);
  }
}
