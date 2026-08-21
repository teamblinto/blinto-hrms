import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule, type TypeOrmModuleOptions } from '@nestjs/typeorm';

import type { Environment } from '../config/environment';
import { ENTITIES } from './entities';
import { SnakeNamingStrategy } from './naming.strategy';

/**
 * Owns the single connection pool for the process.
 *
 * The entity list comes from the same `ENTITIES` array the migration CLI uses, so the schema
 * the application maps can never drift from the schema migrations generate.
 *
 * `autoLoadEntities` is deliberately off. With it on, an entity reaches the connection
 * merely by being named in some module's `forFeature()`, whether or not it is in `ENTITIES`
 * -- so the running application could map a table the migration CLI has never seen, and
 * `migration:generate` would report no changes for a schema that is actually missing. Off,
 * `ENTITIES` is the single list, and forgetting to add an entity there fails loudly at boot
 * instead of quietly at deploy.
 *
 * The schema is applied by migrations rather than by `synchronize`, so that a change to an
 * entity cannot silently drop a column, and so the change that reaches production is the one
 * that was reviewed. Configuration refuses `DB_SYNCHRONIZE=true` in production.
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
        autoLoadEntities: false,
        namingStrategy: new SnakeNamingStrategy(),
        synchronize: config.getOrThrow<boolean>('DB_SYNCHRONIZE'),
        logging: config.getOrThrow<boolean>('DB_LOGGING') ? 'all' : false,
      }),
    }),
  ],
})
export class DatabaseModule {}
