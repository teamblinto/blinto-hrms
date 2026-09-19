import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ApiKeyEntity } from '../../database/entities';
import { ApiKeyService } from './api-key.service';
import { ApiKeysController } from './api-keys.controller';

/**
 * Exported because the global `JwtAuthGuard` authenticates keys through the service, in the
 * same way it authenticates sessions through `TokenService`.
 */
@Module({
  imports: [TypeOrmModule.forFeature([ApiKeyEntity])],
  controllers: [ApiKeysController],
  providers: [ApiKeyService],
  exports: [ApiKeyService],
})
export class ApiKeysModule {}
