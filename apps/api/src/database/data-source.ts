import 'dotenv/config';

import { DataSource, type DataSourceOptions } from 'typeorm';

import { ENTITIES } from './entities';
import { SnakeNamingStrategy } from './naming.strategy';

/**
 * Connection options shared by the application and the TypeORM CLI.
 *
 * Keeping one definition means a migration is always generated against the same schema
 * the API will run on, and the naming strategy can never differ between the two.
 */
export const dataSourceOptions: DataSourceOptions = {
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USERNAME ?? 'postgres',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_DATABASE ?? 'blinto_hrms',
  entities: ENTITIES,
  migrations: [`${__dirname}/migrations/*.{ts,js}`],
  namingStrategy: new SnakeNamingStrategy(),
  // Schema changes go through reviewed migrations. Never true here.
  synchronize: false,
};

/**
 * Used by the migration CLI and by scripts such as the seed, which need a connection
 * without booting the whole Nest container. This must remain the file's only exported
 * DataSource instance; the CLI refuses a module that exports more than one.
 */
export const dataSource = new DataSource(dataSourceOptions);
