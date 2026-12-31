import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { AttendanceQueries, LeaveQueries } from '../../src/modules/notifications/query-ports';
import { cloneTemplate, databaseEnv, dropDatabase } from '../support/db';
import type { TestApp } from '../support';

/**
 * Every §5.2 method as a vi.fn returning "nothing" (the default survives `restoreMocks`);
 * tests override per test with `mockResolvedValue`.
 */
const stub = (value: unknown) =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve(value));

export function queryStubs() {
  return {
    attendance: {
      todayFor: stub({ clockIn: null }),
      correctionsReviewableBy: stub([]),
      myDecidedCorrections: stub([]),
      latestOfficeTimeChange: stub(null),
      officeTimeOn: stub({ start: 510 }),
    },
    leave: {
      decidableBy: stub([]),
      reviewRequestsFor: stub([]),
      myRecentRequests: stub([]),
      recentRuleChanges: stub([]),
      inbox: stub({ adjustments: [], categories: [], scheduled: [], usable: [], daysLeft: '' }),
    },
  };
}

export type QueryStubs = ReturnType<typeof queryStubs>;

/**
 * `createTestApp()` with the WP3/WP4 query services replaced by stubs (they are built in
 * parallel; SPEC §5.2 fixes their signatures). Mirrors test/support/app.ts.
 */
export async function createStubbedApp(stubs: QueryStubs): Promise<TestApp> {
  const database = await cloneTemplate();

  Object.assign(process.env, databaseEnv(database), {
    FILES_DRIVER: 'memory',
    THROTTLE_LIMIT: '10000',
  });

  const { AppModule } = await import('../../src/app.module.js');
  const { configureApplication } = await import('../../src/bootstrap.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AttendanceQueries)
    .useValue(stubs.attendance)
    .overrideProvider(LeaveQueries)
    .useValue(stubs.leave)
    .compile();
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
