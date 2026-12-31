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
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type {
  HrProgress,
  OnboardingOverview,
  OnboardingSetup,
  PersonOnboarding,
} from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import {
  DoneDto,
  PickChecklistDto,
  SaveHrChecklistDto,
  SavePersonTaskDto,
  SaveTaskTypesDto,
  SaveTemplateDto,
  SaveTemplateTaskDto,
} from './dto/onboarding.dto';
import { OnboardingService } from './onboarding.service';
import { OnboardingSetupService } from './setup.service';

const uuid = new ParseUUIDPipe();

/** Onboarding for HR, Admin and the Owner. */
@ApiTags('onboarding')
@Controller({ path: 'onboarding', version: '1' })
export class OnboardingController {
  constructor(
    private readonly onboarding: OnboardingService,
    private readonly setup: OnboardingSetupService,
  ) {}

  @Get()
  overview(@CurrentUser() user: UserPrincipal): Promise<OnboardingOverview> {
    return this.onboarding.overview(actorOf(user));
  }

  @Get('people/:userId')
  person(
    @CurrentUser() user: UserPrincipal,
    @Param('userId', uuid) userId: string,
  ): Promise<PersonOnboarding> {
    return this.onboarding.person(actorOf(user), userId);
  }

  @Post('people/:userId/tasks')
  addTask(
    @CurrentUser() user: UserPrincipal,
    @Param('userId', uuid) userId: string,
    @Body() dto: SavePersonTaskDto,
  ): Promise<PersonOnboarding> {
    return this.onboarding.addTask(actorOf(user), userId, { ...dto, note: dto.note ?? null });
  }

  @Put('people/:userId/checklist')
  pickChecklist(
    @CurrentUser() user: UserPrincipal,
    @Param('userId', uuid) userId: string,
    @Body() dto: PickChecklistDto,
  ): Promise<PersonOnboarding> {
    return this.onboarding.pickChecklist(actorOf(user), userId, dto.checklistId);
  }

  @Put('tasks/:id')
  editTask(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: SavePersonTaskDto,
  ): Promise<PersonOnboarding> {
    return this.onboarding.editTask(actorOf(user), id, { ...dto, note: dto.note ?? null });
  }

  @Delete('tasks/:id')
  removeTask(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
  ): Promise<PersonOnboarding> {
    return this.onboarding.removeTask(actorOf(user), id);
  }

  @Put('tasks/:id/done')
  setDone(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: DoneDto,
  ): Promise<PersonOnboarding> {
    return this.onboarding.setDone(actorOf(user), id, dto.done);
  }

  @Post('tasks/:id/follow-up')
  @HttpCode(200)
  followUp(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
  ): Promise<PersonOnboarding> {
    return this.onboarding.followUp(actorOf(user), id);
  }

  @Put('hr-items/:id')
  tickHr(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: DoneDto,
  ): Promise<HrProgress> {
    return this.onboarding.tickHr(actorOf(user), id, dto.done);
  }

  // ---------- templates, task types and HR's own checklists ----------

  @Get('setup')
  view(@CurrentUser() user: UserPrincipal): Promise<OnboardingSetup> {
    return this.setup.view(actorOf(user));
  }

  @Post('templates')
  async addTemplate(
    @CurrentUser() user: UserPrincipal,
    @Body() dto: SaveTemplateDto,
  ): Promise<{ id: string }> {
    return { id: await this.setup.saveTemplate(actorOf(user), null, clean(dto)) };
  }

  @Put('templates/:id')
  async editTemplate(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: SaveTemplateDto,
  ): Promise<{ id: string }> {
    return { id: await this.setup.saveTemplate(actorOf(user), id, clean(dto)) };
  }

  @Delete('templates/:id')
  async deleteTemplate(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
  ): Promise<OnboardingSetup> {
    await this.setup.deleteTemplate(actorOf(user), id);
    return this.setup.view(actorOf(user));
  }

  @Post('templates/:id/tasks')
  async addTemplateTask(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: SaveTemplateTaskDto,
  ): Promise<OnboardingSetup> {
    await this.setup.addTask(actorOf(user), id, { ...dto, note: dto.note ?? null });
    return this.setup.view(actorOf(user));
  }

  @Put('template-tasks/:id')
  async editTemplateTask(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: SaveTemplateTaskDto,
  ): Promise<OnboardingSetup> {
    await this.setup.editTask(actorOf(user), id, { ...dto, note: dto.note ?? null });
    return this.setup.view(actorOf(user));
  }

  @Delete('template-tasks/:id')
  async removeTemplateTask(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
  ): Promise<OnboardingSetup> {
    await this.setup.removeTask(actorOf(user), id);
    return this.setup.view(actorOf(user));
  }

  @Put('task-types')
  async saveTypes(
    @CurrentUser() user: UserPrincipal,
    @Body() dto: SaveTaskTypesDto,
  ): Promise<OnboardingSetup> {
    await this.setup.saveTypes(actorOf(user), {
      types: dto.types.map((t) => ({ ...t, id: t.id ?? null })),
    });
    return this.setup.view(actorOf(user));
  }

  @Post('hr-checklists')
  async addChecklist(
    @CurrentUser() user: UserPrincipal,
    @Body() dto: SaveHrChecklistDto,
  ): Promise<OnboardingSetup> {
    await this.setup.saveChecklist(actorOf(user), null, { ...clean(dto), items: ids(dto) });
    return this.setup.view(actorOf(user));
  }

  @Put('hr-checklists/:id')
  async editChecklist(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
    @Body() dto: SaveHrChecklistDto,
  ): Promise<OnboardingSetup> {
    await this.setup.saveChecklist(actorOf(user), id, { ...clean(dto), items: ids(dto) });
    return this.setup.view(actorOf(user));
  }

  @Delete('hr-checklists/:id')
  async deleteChecklist(
    @CurrentUser() user: UserPrincipal,
    @Param('id', uuid) id: string,
  ): Promise<OnboardingSetup> {
    await this.setup.deleteChecklist(actorOf(user), id);
    return this.setup.view(actorOf(user));
  }
}

const clean = <T extends { departmentId?: string | null; jobTitle?: string | null }>(
  dto: T,
): T & { departmentId: string | null; jobTitle: string | null } => ({
  ...dto,
  departmentId: dto.departmentId ?? null,
  jobTitle: dto.jobTitle ?? null,
});
const ids = (dto: SaveHrChecklistDto) => dto.items.map((x) => ({ ...x, id: x.id ?? null }));
