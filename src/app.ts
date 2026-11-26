import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import type { AppContext } from './app-context.js';
import { buildOpenApiDocument, createRegistry } from './docs/openapi.js';
import { authRepository } from './modules/auth/auth.repository.js';
import { createAuthUserLoader } from './modules/auth/auth.service.js';
import { modules as defaultModules } from './modules/index.js';
import type { AppModule } from './modules/module.js';
import { mountRoutes } from './shared/http/route.js';
import { httpLogger } from './shared/logger.js';
import { authenticate, errorHandler, notFound, requestId } from './shared/middlewares/index.js';

/** Tạo Express app (không listen) — dùng chung cho server.ts và supertest. */
export function createApp(ctx: AppContext, modules: AppModule[] = defaultModules): Express {
  const app = express();
  app.disable('x-powered-by');
  if (ctx.env.TRUST_PROXY) app.set('trust proxy', 1);

  app.use(requestId());
  app.use(httpLogger(ctx.logger));
  // Tắt upgrade-insecure-requests để Swagger UI chạy được qua http (LAN/dev).
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
  const allowedOrigins = ctx.env.CORS_ORIGINS;
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        if (ctx.env.NODE_ENV === 'development' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      exposedHeaders: ['x-request-id'],
    }),
  );
  app.use('/api/v1/group-operations/:id/guests/import', express.json({ limit: '20mb' }));
  app.use('/api/v1/group-operations/:id/documents', express.json({ limit: '8mb' }));
  // BE-AIR-10: file đối tác (PDF/Word) ≤ 10 MB gửi base64 (~13,4 MB).
  app.use('/api/v1/ai/documents/to-markdown', express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '1mb' }));

  const registry = createRegistry();
  const auth = authenticate({
    jwtSecret: ctx.env.JWT_SECRET,
    loadUser: createAuthUserLoader({ db: ctx.db, repo: authRepository }),
  });
  for (const mod of modules) {
    const router = express.Router();
    mountRoutes(
      router,
      registry,
      { basePath: mod.basePath, tag: mod.tag.name, authenticate: auth },
      mod.routes(ctx),
    );
    app.use(mod.basePath || '/', router);
  }

  const document = buildOpenApiDocument(
    registry,
    modules.map((m) => m.tag),
  );
  app.get('/docs-json', (_req, res) => {
    res.json(document);
  });
  app.use(
    '/docs',
    swaggerUi.serve,
    swaggerUi.setup(document, { swaggerOptions: { persistAuthorization: true } }),
  );

  app.use(notFound());
  app.use(errorHandler(ctx.logger));
  return app;
}
