import { API_PREFIX, type AppModule } from '../module.js';
import { defineRoute, type AnyRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { requireAiEnabled } from './ai-guard.js';
import { createAiController } from './ai.controller.js';
import * as S from './ai.schemas.js';

/**
 * UC-AI-01 / UC-AI-02 — trợ lý AI cho saler (spec BE-AIR, BE-AQA).
 * Mọi route đi qua requireAiEnabled: AI_ENABLED=false → 503.
 */
export const aiModule: AppModule = {
  tag: { name: 'AI', description: 'Trợ lý AI: tách yêu cầu tour, gợi ý chuyến, hỏi đáp tài liệu' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createAiController(ctx);
    const guard = [requireAiEnabled(ctx.env)];
    const routes: AnyRoute[] = [
      defineRoute({
        method: 'post',
        path: '/ai/admin/reindex',
        summary: 'Nhúng lại toàn bộ các loại nguồn (worker xử lý dần)',
        permissions: [Permission.UserAdmin],
        middlewares: guard,
        request: { body: S.ReindexBodySchema },
        response: { status: 200, schema: S.ReindexResultSchema },
        handler: c.reindex,
      }),
      defineRoute({
        method: 'post',
        path: '/ai/tour-requests/parse',
        summary: 'Tách yêu cầu tour từ văn bản đối tác (không ghi DB)',
        description:
          'Che dữ liệu cá nhân → model (Structured Outputs) → map đối tác/tỉnh/phân khúc/hạng sao bằng SQL. ' +
          '422 văn bản < 20 hoặc > 8000 ký tự; 502 model lỗi/sai schema; 429 hết hạn mức; 503 AI tắt.',
        permissions: [Permission.QuotationManage],
        middlewares: guard,
        request: { body: S.ParseBodySchema },
        response: { status: 200, schema: S.ParseResultSchema },
        handler: c.parse,
      }),
    ];
    return routes;
  },
};
