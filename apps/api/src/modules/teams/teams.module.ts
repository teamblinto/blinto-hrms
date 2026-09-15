import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { TeamEntity, UserEntity } from '../../database/entities';
import { AuditModule } from '../audit/audit.module';
import { TeamsController } from './teams.controller';
import { TeamsService } from './teams.service';

/**
 * Exports its service, because the routing it owns is read from outside: the leave module
 * scopes its queue by it, and the notification dispatcher addresses by it. Keeping the rule in
 * one service rather than copying the join into each is what stops the two drifting apart.
 */
@Module({
  imports: [TypeOrmModule.forFeature([TeamEntity, UserEntity]), AuditModule],
  controllers: [TeamsController],
  providers: [TeamsService],
  exports: [TeamsService],
})
export class TeamsModule {}
