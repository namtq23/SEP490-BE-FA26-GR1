import { defineConfig } from 'vitest/config';
import { e2eDatabaseUrl } from './test/e2e/test-database.js';
import { TreeReporter } from './test/e2e/tree-reporter.js';

export default defineConfig({
  test: {
    include: ['test/e2e/**/*.e2e.test.ts'],
    environment: 'node',
    // DB riêng `<tên>_test` (tạo + migrate + seed ở global-setup) — không ghi rác vào DB dev.
    globalSetup: ['test/e2e/global-setup.ts'],
    env: { NODE_ENV: 'test', DATABASE_URL: e2eDatabaseUrl() },
    fileParallelism: false,
    reporters: [new TreeReporter()],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
