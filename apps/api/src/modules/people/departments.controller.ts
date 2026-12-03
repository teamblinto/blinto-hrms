import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { DepartmentRow } from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { DepartmentsService } from './departments.service';
import { AssignLeadDto } from './dto/people.dto';

@ApiTags('departments')
@Controller({ path: 'departments', version: '1' })
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  list(@CurrentUser() user: UserPrincipal): Promise<DepartmentRow[]> {
    return this.departments.list(actorOf(user));
  }

  @Put(':id/lead')
  assignLead(
    @CurrentUser() user: UserPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignLeadDto,
  ): Promise<DepartmentRow> {
    return this.departments.assignLead(actorOf(user), id, dto.userId);
  }
}
