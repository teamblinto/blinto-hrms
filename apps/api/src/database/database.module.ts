import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';

import type { Environment } from '../config/environment';
import { ENTITIES } from './entities';
import { SnakeNamingStrategy } from './naming.strategy';

/**
 * Owns the single connection pool for the process.
 *
 * The entity list comes from the same `ENTITIES` array the migration CLI uses, so the
 * schema the application maps can never drift from the schema migrations generate.
 * `autoLoadEntities` stays on as well, which lets a feature module contribute an entity
 * through `TypeOrmModule.forFeature()` without editing this file.
 *
 * The schema is applied by migrations rather than by `synchronize`, so that a change to
 * an entity cannot silently drop a column, and so the change that reaches production is
 * the one that was reviewed. Configuration refuses `DB_SYNCHRONIZE=true` in production.
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>): TypeOrmModuleOptions => ({
        type: 'postgres',
        host: config.getOrThrow<string>('DB_HOST'),
        port: config.getOrThrow<number>('DB_PORT'),
        username: config.getOrThrow<string>('DB_USERNAME'),
        password: config.getOrThrow<string>('DB_PASSWORD'),
        database: config.getOrThrow<string>('DB_DATABASE'),
        entities: ENTITIES,
        autoLoadEntities: true,
        namingStrategy: new SnakeNamingStrategy(),
        synchronize: config.getOrThrow<boolean>('DB_SYNCHRONIZE'),
        logging: config.getOrThrow<boolean>('DB_LOGGING') ? 'all' : false,
      }),
    }),
  ],
})
export class DatabaseModule {}
