import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { LeaveRulesView } from '@repo/types';
import type { Request } from 'express';

import { actorOf } from '../../common/actor';
import { SaveLeaveRulesDto } from './dto/leave.dto';
import { RulesService } from './rules.service';

@ApiTags('leave')
@Controller({ path: 'leave/rules', version: '1' })
export class LeaveRulesController {
  constructor(private readonly rules: RulesService) {}

  @Get()
  @ApiOperation({ summary: 'Current leave rules (the Changes log for HR, Admin and the Owner)' })
  view(@Req() req: Request): Promise<LeaveRulesView> {
    return this.rules.view(actorOf(req));
  }

  @Put()
  @ApiOperation({ summary: 'Save the leave rules as a new version' })
  save(@Req() req: Request, @Body() dto: SaveLeaveRulesDto): Promise<LeaveRulesView> {
    return this.rules.save(actorOf(req), dto);
  }
}
