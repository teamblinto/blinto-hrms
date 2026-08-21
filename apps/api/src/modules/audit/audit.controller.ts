import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

import { Permissions } from '../../common/decorators/permissions.decorator';
import { Permission } from '../rbac/permission';
import { AuditService } from './audit.service';

class AuditQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit = 100;
}

@ApiTags('audit')
@Controller({ path: 'audit', version: '1' })
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @Permissions(Permission.AUDIT_READ)
  @ApiOperation({ summary: 'Recent privileged actions, newest first (HR and Admin)' })
  async list(@Query() query: AuditQueryDto) {
    const entries = await this.audit.list(query.limit);

    return entries.map((entry) => ({
      id: entry.id,
      actorUserId: entry.actorUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      createdAt: entry.createdAt.toISOString(),
    }));
  }
}
