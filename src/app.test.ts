import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { fakeAppContext } from '../test/helpers/fakes.js';
import { createApp } from './app.js';

const app = createApp(fakeAppContext());

describe('app (no DB)', () => {
  it('serves a valid OpenAPI 3 document covering every module', async () => {
    const res = await request(app).get('/docs-json').expect(200);
    await expect(SwaggerParser.validate(structuredClone(res.body))).resolves.toBeDefined();
    const tags = res.body.tags.map((t: { name: string }) => t.name);
    expect(tags).toEqual([
      'Health',
      'Auth',
      'Users',
      'Catalog',
      'Suppliers',
      'Accommodation',
      'Prices',
      'Quotations',
      // Khung module đăng ký sẵn ở Sprint 0 (BE-CORE-18).
      'Transport',
      'Visa',
      'Dining',
      'Attractions',
      'Partners',
      'Tour requests',
      'Tours',
      'Reports',
      'Cost estimates',
      'Pricing rules',
      'Notifications',
      'Surveys',
      'Feedback',
      'Guests',
    ]);
    expect(res.body.paths['/api/v1/quotations/{id}/send'].post.security).toEqual([{ bearerAuth: [] }]);
  });

  it('serves Swagger UI', async () => {
    await request(app).get('/docs/').expect(200).expect('content-type', /html/);
  });

  it('returns 401 with the standard error body when the token is missing', async () => {
    const res = await request(app).get('/api/v1/suppliers').set('x-request-id', 'req-123').expect(401);
    expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED', requestId: 'req-123' });
    expect(res.headers['x-request-id']).toBe('req-123');
  });

  it('rejects an invalid token', async () => {
    await request(app).get('/api/v1/auth/me').set('authorization', 'Bearer not-a-jwt').expect(401);
  });

  it('returns 400 VALIDATION_ERROR with details for bad input', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ login: '' }).expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'login' })]));
  });

  it('returns 400 for malformed JSON and 404 for unknown routes', async () => {
    await request(app)
      .post('/api/v1/auth/login')
      .set('content-type', 'application/json')
      .send('{"login":')
      .expect(400);
    const res = await request(app).get('/api/v1/nope').expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
  });

  it('allows configured CORS origins', async () => {
    const res = await request(app)
      .options('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5174')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5174');
  });
});
