import type { AppContext } from '../app-context.js';
import type { DocTag } from '../docs/openapi.js';
import type { AnyRoute } from '../shared/http/route.js';

/** Hợp đồng của một module: tag tài liệu + danh sách route (đã gắn controller). */
export interface AppModule {
  tag: DocTag;
  /** Tiền tố URL. Business API dùng API_PREFIX; /health ở gốc. */
  basePath: string;
  routes: (ctx: AppContext) => AnyRoute[];
}

export const API_PREFIX = '/api/v1';
