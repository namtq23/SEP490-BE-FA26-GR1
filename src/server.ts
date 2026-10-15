import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDatabase } from './db/database.js';
import { createTxRunner } from './db/transaction.js';
import { createLogger } from './shared/logger.js';

const env = loadEnv();
const logger = createLogger(env);
const database = createDatabase({ connectionString: env.DATABASE_URL, max: env.DB_POOL_MAX });
const app = createApp({ env, db: database.db, runInTx: createTxRunner(database.db), logger });

const server = app.listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT} (docs: /docs)`);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down…');
  const force = setTimeout(() => {
    logger.error('Force exit after 10s');
    process.exit(1);
  }, 10_000);
  force.unref();
  server.close(async (err) => {
    if (err) logger.error({ err }, 'Error closing HTTP server');
    await database.close().catch((e: unknown) => logger.error({ err: e }, 'Error closing DB pool'));
    logger.info('Bye');
    process.exit(err ? 1 : 0);
  });
  server.closeIdleConnections();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => logger.error({ err: reason }, 'Unhandled rejection'));
