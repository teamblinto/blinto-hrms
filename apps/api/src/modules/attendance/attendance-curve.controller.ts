import { Controller, Get, Param, ParseUUIDPipe, Query, Res } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { AttendanceCurve, AttendanceReport } from '@repo/types';
import type { Response } from 'express';

import { asText, csvFilename, setCsvHeaders, toCsv } from '../../common/csv';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../rbac/permission';
import { AttendanceCurveService } from './attendance-curve.service';
import { AttendanceCurveQueryDto, AttendanceReportQueryDto } from './dto/attendance-curve.dto';

/** The headers of the report's CSV, in the order the table shows them. */
export const REPORT_CSV_HEADERS = [
  'Employee ID',
  'Employee',
  'Department',
  'On time',
  'Late',
  'Absent',
  'Leave',
  'On-time %',
] as const;

/** The report's employee table as CSV rows. */
export function reportCsvRows(report: AttendanceReport): (string | number | null)[][] {
  return report.employees.map((row) => [
    row.employee.employeeId ? asText(row.employee.employeeId) : null,
    row.employee.fullName,
    row.employee.department,
    row.counts.onTime,
    row.counts.late,
    row.counts.absent,
    row.counts.leave,
    row.onTimeRate,
  ]);
}

/**
 * The attendance curve and the Attendance Reports page.
 *
 * An employee reads their own curve. Another person's, and the reports, are for whoever may
 * read anybody's attendance -- HR and administrators -- because a person's day-by-day
 * arrival pattern is exactly the history that capability guards.
 */
@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class AttendanceCurveController {
  constructor(private readonly curves: AttendanceCurveService) {}

  @Get('curve/me')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiOperation({ summary: 'Your attendance curve over a period ending today' })
  @ApiOkResponse()
  mine(
    @CurrentUser('id') userId: string,
    @Query() query: AttendanceCurveQueryDto,
  ): Promise<AttendanceCurve> {
    return this.curves.curveFor(userId, query.period);
  }

  @Get('curve/users/:userId')
  @Permissions(Permission.ATTENDANCE_READ_ANY)
  @ApiOperation({ summary: "An employee's attendance curve (HR and Admin)" })
  @ApiOkResponse()
  forEmployee(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: AttendanceCurveQueryDto,
  ): Promise<AttendanceCurve> {
    return this.curves.curveFor(userId, query.period);
  }

  @Get('reports')
  @Permissions(Permission.ATTENDANCE_READ_ANY)
  @ApiOperation({
    summary: 'Attendance across the company, by department and by person (HR and Admin)',
    description:
      'Counts are person-days. On time includes the grace period; leave is every approved type; weekends, holidays, days before joining, leave still waiting for a decision, and today before the shift ends are not counted.',
  })
  @ApiOkResponse()
  report(@Query() query: AttendanceReportQueryDto): Promise<AttendanceReport> {
    return this.curves.report(query);
  }

  @Get('reports/export')
  @Permissions(Permission.ATTENDANCE_READ_ANY)
  @ApiProduces('text/csv')
  @ApiOperation({ summary: 'The Attendance Reports employee table as CSV (HR and Admin)' })
  async exportReport(
    @Query() query: AttendanceReportQueryDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const report = await this.curves.report(query);

    setCsvHeaders(response, csvFilename(`attendance-report-${report.from}-to-${report.to}`));

    return toCsv(REPORT_CSV_HEADERS, reportCsvRows(report));
  }
}
