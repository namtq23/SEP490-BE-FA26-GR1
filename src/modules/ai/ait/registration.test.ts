import { Router } from 'express';
import SwaggerParser from '@apidevtools/swagger-parser';
import { describe, expect, it, vi } from 'vitest';
import { fakeAppContext } from '../../../../test/helpers/fakes.js';
import { createRegistry, buildOpenApiDocument } from '../../../docs/openapi.js';
import { mountRoutes } from '../../../shared/http/route.js';
import { aiModule } from '../ai.routes.js';

describe('AIT API registration without sockets or external AI', () => {
  it('documents draft, insights, opinions and accepted background jobs with secured routes', async () => {
    const ctx = fakeAppContext();
    const routes = aiModule.routes(ctx);
    const registry = createRegistry();
    mountRoutes(
      Router(),
      registry,
      { basePath: '/api/v1', tag: 'AI', authenticate: (_r, _s, next) => next() },
      routes,
    );
    const document = buildOpenApiDocument(registry, [aiModule.tag]);
    await SwaggerParser.validate(structuredClone(document) as never);
    expect(document.paths['/api/v1/ai/admin/opinions/reextract']?.post?.responses).toHaveProperty('202');
    expect(
      document.paths['/api/v1/tour-requests/{id}/ai/drafts/{draftId}/apply']?.post?.responses,
    ).toHaveProperty('201');
    expect(document.paths['/api/v1/market-insights']?.get?.security).toEqual([{ bearerAuth: [] }]);
  });
  it('guards AIT routes with 503 before any database access while disabled', () => {
    const route = aiModule.routes(fakeAppContext()).find((r) => r.path === '/tour-requests/:id/ai/drafts')!;
    const next = vi.fn();
    route.middlewares![1]!({} as never, {} as never, next);
    expect(next.mock.calls[0]![0]).toMatchObject({ statusCode: 503 });
  });
});
