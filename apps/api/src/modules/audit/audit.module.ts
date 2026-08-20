import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditLogEntity } from '../../database/entities';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';

/**
 * Global because almost every module writes to the audit trail, and threading an import
 * of it through each one would add noise without adding meaning.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([AuditLogEntity])],
  controllers: [AuditController],
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
