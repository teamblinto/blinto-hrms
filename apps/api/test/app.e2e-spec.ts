import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ApiErrorResponse } from '@repo/types';
import type { Server } from 'node:http';
import request from 'supertest';

import { getDataSourceToken } from '@nestjs/typeorm';

import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/bootstrap';

describe('API (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // The suite exercises routing and the global guard chain, not persistence, so the
    // data source is stubbed rather than requiring a live PostgreSQL in CI. Replacing
    // the DataSource itself is what stops TypeORM opening a connection at all; the
    // repositories every feature module asks for are derived from it.
    const repository = { findOne: () => Promise.resolve(null) };
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getDataSourceToken())
      .useValue({
        options: { type: 'postgres' },
        isInitialized: false,
        // Read by the `forFeature()` provider factory to decide on a tree repository.
        entityMetadatas: [],
        getRepository: () => repository,
        destroy: () => Promise.resolve(),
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
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: '' })
      .expect(400);

    const body = response.body as ApiErrorResponse;
    expect(body.code).toBe('VALIDATION_FAILED');
    expect(body.details).toHaveProperty('email');
    expect(body.details).toHaveProperty('password');
  });

  it('no longer exposes public registration', async () => {
    // Accounts are created by an administrator; there is no self-service sign-up.
    await request(app.getHttpServer() as Server)
      .post('/api/v1/auth/register')
      .send({
        email: 'escalate@example.com',
        password: 'Corr3ct-Horse-Battery',
        firstName: 'Esc',
        lastName: 'Alate',
        role: 'ADMIN',
      })
      .expect(404);
  });

  it('requires authentication to read the signup queue', async () => {
    await request(app.getHttpServer() as Server)
      .get('/api/v1/users/signups')
      .expect(401);
  });

  it('no longer exposes direct employee creation', async () => {
    // People arrive by signing up with Google and being approved, so there is no route
    // that could put an account into the directory without a decision.
    await request(app.getHttpServer() as Server)
      .post('/api/v1/users')
      .send({ firstName: 'By', lastName: 'Pass', email: 'bypass@example.com' })
      .expect(404);
  });

  it('refuses a Google token that is not one', async () => {
    // Public by necessity -- a new employee has no session -- so the token itself has to
    // carry the proof. An unverifiable one gets nothing, and no row is written.
    const response = await request(app.getHttpServer() as Server)
      .post('/api/v1/auth/google')
      .send({ idToken: 'not-a-real-google-identity-token' })
      .expect(401);

    expect(response.body).toMatchObject({ code: 'INVALID_GOOGLE_TOKEN' });
  });

  it('requires authentication to clock in', async () => {
    const response = await request(app.getHttpServer() as Server)
      .post('/api/v1/attendance/clock-in')
      .expect(401);

    expect(response.body).toMatchObject({ code: 'MISSING_ACCESS_TOKEN' });
  });
});
