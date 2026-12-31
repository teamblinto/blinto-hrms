import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { LeaveBalancesResponse, LeaveRulesView, OkResponse, PersonBalance } from '@repo/types';
import type { Request } from 'express';

import { actorOf } from '../../common/actor';
import { BalancesService } from './balances.service';
import { CategoriesService } from './categories.service';
import {
  AdjustBalanceDto,
  SaveLeaveCategoryDto,
  SetCategoryActiveDto,
  SetCategoryPeopleDto,
  SetPersonCategoriesDto,
} from './dto/leave.dto';
import { RulesService } from './rules.service';
import { ScheduledChangesService } from './scheduled-changes.service';

const uuid = new ParseUUIDPipe();

/** Leave categories, scheduled changes and people's balances (HR, Admin and the Owner). */
@ApiTags('leave')
@Controller({ path: 'leave', version: '1' })
export class LeaveBalancesController {
  constructor(
    private readonly rules: RulesService,
    private readonly categories: CategoriesService,
    private readonly scheduled: ScheduledChangesService,
    private readonly balances: BalancesService,
  ) {}

  @Post('categories')
  @ApiOperation({ summary: 'Add a leave category, now or on a date' })
  async add(@Req() req: Request, @Body() dto: SaveLeaveCategoryDto): Promise<LeaveRulesView> {
    await this.categories.save(actorOf(req), null, dto);
    return this.rules.view(actorOf(req));
  }

  @Put('categories/:code')
  @ApiOperation({ summary: 'Edit a leave category, now or on a date' })
  async edit(
    @Req() req: Request,
    @Param('code') code: string,
    @Body() dto: SaveLeaveCategoryDto,
  ): Promise<LeaveRulesView> {
    await this.categories.save(actorOf(req), code, dto);
    return this.rules.view(actorOf(req));
  }

  @Put('categories/:code/active')
  @ApiOperation({ summary: 'Turn a leave category on or off' })
  async setActive(
    @Req() req: Request,
    @Param('code') code: string,
    @Body() dto: SetCategoryActiveDto,
  ): Promise<LeaveRulesView> {
    await this.categories.setActive(actorOf(req), code, dto.active);
    return this.rules.view(actorOf(req));
  }

  @Put('categories/:code/people')
  @ApiOperation({ summary: 'Set who can use a category only HR gives' })
  async setPeople(
    @Req() req: Request,
    @Param('code') code: string,
    @Body() dto: SetCategoryPeopleDto,
  ): Promise<{ changed: number }> {
    return { changed: await this.categories.setPeople(actorOf(req), code, dto.userIds) };
  }

  @Delete('scheduled/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove a scheduled rule or category change' })
  async removeScheduled(@Req() req: Request, @Param('id', uuid) id: string): Promise<OkResponse> {
    await this.scheduled.remove(actorOf(req), id);
    return { ok: true };
  }

  @Get('balances')
  @ApiOperation({ summary: "Everyone's leave balances and HR's changes" })
  list(@Req() req: Request): Promise<LeaveBalancesResponse> {
    return this.balances.list(actorOf(req));
  }

  @Get('balances/:userId')
  @ApiOperation({ summary: "One person's leave balance" })
  person(@Req() req: Request, @Param('userId', uuid) userId: string): Promise<PersonBalance> {
    return this.balances.person(actorOf(req), userId);
  }

  @Post('balances/:userId/adjustments')
  @ApiOperation({ summary: "Change one person's allocated days, now or from a date" })
  adjust(
    @Req() req: Request,
    @Param('userId', uuid) userId: string,
    @Body() dto: AdjustBalanceDto,
  ): Promise<PersonBalance> {
    return this.balances.adjust(actorOf(req), userId, dto);
  }

  @Put('balances/:userId/categories')
  @ApiOperation({ summary: 'Give one person extra leave categories' })
  async setCategories(
    @Req() req: Request,
    @Param('userId', uuid) userId: string,
    @Body() dto: SetPersonCategoriesDto,
  ): Promise<{ changed: number }> {
    return { changed: await this.categories.setForPerson(actorOf(req), userId, dto.types) };
  }

  @Delete('adjustments/:id')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove a balance change that has not started' })
  async removeAdjustment(@Req() req: Request, @Param('id', uuid) id: string): Promise<OkResponse> {
    await this.balances.remove(actorOf(req), id);
    return { ok: true };
  }
}
