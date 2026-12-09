import { API_PREFIX, type AppModule } from '../module.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute, type AnyRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { requireAiEnabled } from './ai-guard.js';
import { createAiController } from './ai.controller.js';
import * as S from './ai.schemas.js';
import { AskBodySchema, AskResultSchema } from './ask/ask.schemas.js';
import * as C from './conversations/conversation.schemas.js';
import { aitInsightsRoutes } from './ait/insights.routes.js';
import { aitOpinionRoutes } from './ait/opinions.routes.js';
import { aitTagRoutes } from './ait/service-tags.routes.js';
import { aitDraftRoutes } from './ait/drafts.routes.js';
import { aitMetricsRoutes } from './ait/metrics.routes.js';
import { aitAffinityRoutes } from './ait/market-affinity.routes.js';
import { ServiceUnavailableError } from '../../shared/errors/index.js';
import type { RequestHandler } from 'express';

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
    /** Hỏi đáp tài liệu: quyền xem báo giá hoặc xem bảng giá / NCC (spec BE-AQA §6). */
    const askPermissions = [
      Permission.QuotationView,
      Permission.QuotationManage,
      Permission.PriceView,
      Permission.PriceSheetView,
      Permission.SupplierView,
    ];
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
          '422 văn bản < 20 hoặc > 12000 ký tự; 502 model lỗi/sai schema; 429 hết hạn mức; 503 AI tắt.',
        permissions: [Permission.QuotationManage],
        middlewares: guard,
        request: { body: S.ParseBodySchema },
        response: { status: 200, schema: S.ParseResultSchema },
        handler: c.parse,
      }),
      defineRoute({
        method: 'post',
        path: '/ai/documents/to-markdown',
        summary: 'Đọc file đối tác (PDF, Word .doc/.docx) thành Markdown — bước 1 của tải file, không ghi DB',
        description:
          'File ≤ 30 MB gửi base64, nhận loại theo nội dung. PDF (≤ 40 trang): trang có chữ dựng lại từ vị trí chữ, trang ảnh ' +
          'nhờ model đọc ảnh (OPENAI_VISION_MODEL) chép lại, tối đa AI_PDF_OCR_MAX_PAGES trang. Word: lấy chữ và bảng trực ' +
          'tiếp, không gọi AI. Kết quả nhớ theo mã băm file. Saler xem/sửa rồi gửi /ai/tour-requests/parse.',
        permissions: [Permission.QuotationManage],
        middlewares: guard,
        request: { body: S.DocumentMarkdownBodySchema },
        response: { status: 200, schema: S.DocumentMarkdownResultSchema },
        handler: c.documentToMarkdown,
      }),
      defineRoute({
        method: 'post',
        path: '/tour-requests/:id/ai/suggestions',
        summary: 'Gợi ý 3 tour giống nhất kèm giá/khách ước tính (engine giá)',
        description:
          'Điểm 5 phần do BE tính (khu vực 35%, số ngày 15%, hạng KS 10%, thị trường đã chốt 15%, ngữ nghĩa 25%); ' +
          'giá/khách do engine giá; model chỉ viết lý do và khác biệt. refresh=false dùng kết quả lưu (7 ngày, ' +
          'yêu cầu chưa sửa).',
        permissions: [Permission.QuotationManage],
        middlewares: guard,
        request: { params: IdParamSchema, body: S.SuggestionsBodySchema },
        response: { status: 200, schema: S.SuggestionsResultSchema },
        handler: c.suggest,
      }),
      defineRoute({
        method: 'get',
        path: '/tour-requests/:id/ai/suggestions',
        summary: 'Gợi ý chuyến đã lưu của yêu cầu (không gọi model)',
        permissions: [Permission.QuotationView, Permission.QuotationManage],
        request: { params: IdParamSchema },
        response: { status: 200, schema: S.SuggestionsResultSchema },
        handler: c.saved,
      }),
      defineRoute({
        method: 'post',
        path: '/tour-requests/:id/ai/suggestions/:tourId/accept',
        summary: 'Saler chọn tour gợi ý để tạo báo giá (đo chất lượng)',
        permissions: [Permission.QuotationManage],
        request: { params: S.SuggestionAcceptParamsSchema },
        response: { status: 204 },
        handler: c.accept,
      }),
      defineRoute({
        method: 'post',
        path: '/ai/ask',
        summary: 'Hỏi đáp tài liệu NCC có trích nguồn (hợp đồng, điều kiện, visa, đánh giá)',
        description:
          'Phạm vi theo quotationItemId / quotationId / supplierId (hoặc toàn kho được xem) → model viết lại câu hỏi và ' +
          'nhận ý định → tìm lai 8 đoạn (lọc NCC, ngày còn hiệu lực, loại dịch vụ được xem) → câu hỏi số liệu ' +
          '(PRICE_FACT) lấy thêm Kho giá và quy tắc giá → model trả lời chỉ từ nguồn, mỗi ý có [n] → lưu hội thoại. ' +
          'Hậu kiểm ở BE: trích dẫn sai nguồn hoặc câu trích không có trong nguồn bị bỏ (hết trích dẫn → notFound); số tiền ' +
          'không có trong nguồn → warnings unverifiedNumbers. OUT_OF_SCOPE từ chối, không tìm kiếm. 422 câu hỏi ngoài 3–1000 ký tự; 404 hội thoại không phải của mình; ' +
          '502 model lỗi; 429 hết hạn mức; 503 AI tắt.',
        permissions: askPermissions,
        middlewares: guard,
        request: { body: AskBodySchema },
        response: { status: 200, schema: AskResultSchema },
        handler: c.ask,
      }),
      defineRoute({
        method: 'get',
        path: '/ai/conversations/:id',
        summary: 'Xem lại hội thoại hỏi đáp (chỉ người tạo)',
        description: 'Người khác (kể cả quản trị) nhận 404.',
        permissions: askPermissions,
        middlewares: guard,
        request: { params: IdParamSchema },
        response: { status: 200, schema: C.ConversationSchema },
        handler: c.conversation,
      }),
      defineRoute({
        method: 'post',
        path: '/ai/messages/:id/rating',
        summary: 'Chấm 👍/👎 câu trả lời (chỉ người hỏi), kèm góp ý ≤ 500 ký tự',
        description: 'Chấm lại thì ghi đè. Câu bị 👎 kèm góp ý được dùng bổ sung bộ đánh giá offline.',
        permissions: askPermissions,
        middlewares: guard,
        request: { params: IdParamSchema, body: C.RatingBodySchema },
        response: { status: 204 },
        handler: c.rate,
      }),
      defineRoute({
        method: 'get',
        path: '/ai/sources/:sourceType/:sourceId/open',
        summary: 'Mở nguồn của trích dẫn: file gốc (HĐ / phụ lục / bảng giá) hoặc màn hình trong app',
        description:
          'Kiểm quyền trước khi trả URL: loại dịch vụ của NCC phải nằm trong phạm vi người dùng được xem (như Kho giá); ' +
          'phản hồi khách cần quyền xem báo giá. 403 không có quyền; 404 nguồn hoặc file không còn.',
        permissions: askPermissions,
        middlewares: guard,
        request: { params: C.SourceOpenParamsSchema, query: C.SourceOpenQuerySchema },
        response: { status: 200, schema: C.OpenedSourceSchema },
        handler: c.openSource,
      }),
    ];
    const aitGuard: RequestHandler = (_req, _res, next) =>
      ctx.env.AIT_ENABLED
        ? next()
        : next(new ServiceUnavailableError('Chức năng AI lập lịch trình chưa bật'));
    routes.push(
      ...[
        ...aitInsightsRoutes(ctx),
        ...aitOpinionRoutes(ctx),
        ...aitTagRoutes(ctx),
        ...aitDraftRoutes(ctx),
        ...aitMetricsRoutes(ctx),
        ...aitAffinityRoutes(ctx),
      ].map((route) => ({ ...route, middlewares: [...guard, aitGuard, ...(route.middlewares ?? [])] })),
    );
    return routes;
  },
};
