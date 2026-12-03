import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { IsoDate, Minutes } from '@repo/types';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { DataSource } from 'typeorm';

import type { UserEntity } from '../../src/database/entities';
import { OrganizationSettingsService } from '../../src/modules/settings/organization-settings.service';
import { cloneTemplate, databaseEnv, dropDatabase } from './db';
import { TEST_PASSWORD } from './factories';

export interface TestApp {
  app: INestApplication;
  dataSource: DataSource;
  database: string;
  close(): Promise<void>;
}

/**
 * Boots the real `AppModule` on a fresh clone of the migrated template database, with
 * in-memory file storage. One per test file (configuration is validated once per import).
 */
export async function createTestApp(): Promise<TestApp> {
  const database = await cloneTemplate();

  Object.assign(process.env, databaseEnv(database), {
    FILES_DRIVER: 'memory',
    THROTTLE_LIMIT: '10000',
  });

  // Imported only now: configuration is validated when AppModule is first loaded.
  const { AppModule } = await import('../../src/app.module.js');
  const { configureApplication } = await import('../../src/bootstrap.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });

  configureApplication(app);
  await app.init();

  return {
    app,
    dataSource: app.get(DataSource),
    database,
    async close() {
      await app.close();
      await dropDatabase(database);
    },
  };
}

/** A supertest agent carrying the session cookies of `user`. */
export async function login(
  app: INestApplication,
  user: Pick<UserEntity, 'email'>,
  password = TEST_PASSWORD,
): Promise<TestAgent> {
  const agent = request.agent(app.getHttpServer() as Parameters<typeof request.agent>[0]);
  await agent.post('/api/v1/auth/login').send({ email: user.email, password }).expect(200);

  return agent;
}

/** Freezes the business clock (`today`, `nowMinutes`) for the current test (restoreMocks undoes it; call in beforeEach). */
export function freezeToday(
  app: INestApplication,
  today: IsoDate,
  nowMinutes: Minutes = 600,
): void {
  const settings = app.get(OrganizationSettingsService);

  vi.spyOn(settings, 'today').mockResolvedValue(today);
  vi.spyOn(settings, 'nowMinutes').mockResolvedValue(nowMinutes);
}
