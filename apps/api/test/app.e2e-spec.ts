import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ApiErrorResponse } from '@repo/types';
import type { Server } from 'node:http';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';

describe('API (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      // The suite exercises routing and the global guard chain, not persistence, so the
      // database is stubbed rather than requiring a live PostgreSQL in CI.
      .overrideProvider(PrismaService)
      .useValue({
        $connect: () => Promise.resolve(),
        $disconnect: () => Promise.resolve(),
        session: { findFirst: () => Promise.resolve(null) },
        user: { findUnique: () => Promise.resolve(null) },
      })
      .compile();

    app = module.createNestApplication();
    configureApplication(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1', async () => {
    const response = await request(app.getHttpServer() as Server)
      .get('/api/v1')
      .expect(200);
    expect(response.body).toMatchObject({ name: 'api', status: 'running' });
  });

  it('GET /api/v1/health', async () => {
    const response = await request(app.getHttpServer() as Server)
      .get('/api/v1/health')
      .expect(200);
    expect(response.body).toMatchObject({ status: 'ok' });
  });

  it('rejects an unauthenticated request to a protected route', async () => {
    const response = await request(app.getHttpServer() as Server)
      .get('/api/v1/auth/me')
      .expect(401);

    expect(response.body).toMatchObject({
      statusCode: 401,
      code: 'MISSING_ACCESS_TOKEN',
      path: '/api/v1/auth/me',
    });
  });

  it('rejects a forged access token', async () => {
    const response = await request(app.getHttpServer() as Server)
      .get('/api/v1/users')
      .set('Authorization', 'Bearer not.a.real.token')
      .expect(401);

    expect(response.body).toMatchObject({ code: 'INVALID_ACCESS_TOKEN' });
  });

  it('reports validation failures per field', async () => {
    const response = await request(app.getHttpServer() as Server)
      .post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: 'short', firstName: '', lastName: '' })
      .expect(400);

    const body = response.body as ApiErrorResponse;
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(body.details).toHaveProperty('email');
    expect(body.details).toHaveProperty('password');
  });

  it('refuses a registration that tries to assign itself a role', async () => {
    const response = await request(app.getHttpServer() as Server)
      .post('/api/v1/auth/register')
      .send({
        email: 'escalate@example.com',
        password: 'Corr3ct-Horse-Battery',
        firstName: 'Esc',
        lastName: 'Alate',
        role: 'ADMIN',
      })
      .expect(400);

    expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});
