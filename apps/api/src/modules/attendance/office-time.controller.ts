import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { OfficeTimeView } from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { SaveOfficeTimeDto } from './dto/attendance.dto';
import { OfficeTimeService } from './office-time.service';

@ApiTags('attendance')
@Controller({ path: 'attendance/office-time', version: '1' })
export class OfficeTimeController {
  constructor(private readonly officeTime: OfficeTimeService) {}

  @Get()
  @ApiOperation({ summary: 'Current and upcoming office time (+ change log for HR)' })
  view(@CurrentUser() user: UserPrincipal): Promise<OfficeTimeView> {
    return this.officeTime.view(actorOf(user));
  }

  @Put()
  @ApiOperation({ summary: 'Save office time from a start date' })
  save(
    @Body() dto: SaveOfficeTimeDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<OfficeTimeView> {
    return this.officeTime.save(actorOf(user), dto);
  }

  @Delete('upcoming')
  @ApiOperation({ summary: 'Remove the pending office time change' })
  removeUpcoming(@CurrentUser() user: UserPrincipal): Promise<OfficeTimeView> {
    return this.officeTime.removeUpcoming(actorOf(user));
  }
}
