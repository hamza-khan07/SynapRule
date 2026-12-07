import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { ConflictError } from '../../src/shared/errors/app-error.js';
import {
  errorHandler,
  requestIdMiddleware,
  validateRequest,
} from '../../src/shared/middleware/index.js';

describe('API app, health endpoint, and error middleware', () => {
  it('returns 200 on GET /api/v1/health with X-Request-Id when database check passes', async () => {
    const app = createApp({
      checkDatabase: async () => true,
    });

    const res = await request(app).get('/api/v1/health').set('X-Request-Id', 'req-health-1');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('req-health-1');
    expect(res.body).toMatchObject({
      status: 'ok',
      service: '@synaprule/api',
      database: 'connected',
    });
  });

  it('returns 503 degraded on GET /api/v1/health when database check throws', async () => {
    const app = createApp({
      checkDatabase: async () => {
        throw new Error('ECONNREFUSED secret-host:5432');
      },
    });

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.status).toBe('degraded');
    expect(res.body.database).toBe('disconnected');
    expect(JSON.stringify(res.body)).not.toContain('secret-host');
  });

  it('returns structured 404 with X-Request-Id and no stack trace on unknown routes', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /api/v1/does-not-exist not found',
        requestId: res.headers['x-request-id'],
      },
    });
    expect(res.body.error.stack).toBeUndefined();
  });

  it('sanitizes AppError, Zod validation errors, and unexpected errors without leaking stack traces', async () => {
    const testApp = express();
    testApp.use(requestIdMiddleware);
    testApp.use(express.json());

    testApp.post(
      '/test-validate',
      validateRequest({ body: z.object({ email: z.string().email() }) }),
      (_req, res) => {
        res.json({ ok: true });
      },
    );

    testApp.get('/test-conflict', (_req, _res, next) => {
      next(new ConflictError('Tenant slug already exists', { field: 'slug' }, 'DUPLICATE_SLUG'));
    });

    testApp.get('/test-crash', () => {
      throw new Error('SELECT * FROM users WHERE password = secret_internal_crash');
    });

    testApp.use(errorHandler);

    const valRes = await request(testApp)
      .post('/test-validate')
      .send({ email: 'pii-secret-raw-input' });
    expect(valRes.status).toBe(400);
    expect(valRes.body.error.code).toBe('VALIDATION_ERROR');
    expect(valRes.body.error.requestId).toBeTruthy();
    expect(JSON.stringify(valRes.body)).not.toContain('pii-secret-raw-input');

    const conflictRes = await request(testApp).get('/test-conflict');
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.error.code).toBe('DUPLICATE_SLUG');
    expect(conflictRes.body.error.details).toEqual({ field: 'slug' });

    const crashRes = await request(testApp).get('/test-crash');
    expect(crashRes.status).toBe(500);
    expect(crashRes.headers['x-request-id']).toBeTruthy();
    expect(crashRes.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred',
        requestId: crashRes.headers['x-request-id'],
      },
    });
    expect(JSON.stringify(crashRes.body)).not.toContain('secret_internal_crash');
    expect(JSON.stringify(crashRes.body)).not.toContain('stack');
  });
});
