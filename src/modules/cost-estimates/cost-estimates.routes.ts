import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { CostEstimateDetailSchema, EstimateParamsSchema } from './cost-estimates.schemas.js';
import { createCostEstimatesService } from './cost-estimates.service.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];

/**
 * Dự toán (BE-EST). Lập và liệt kê dự toán nằm ở module quotations
 * (`POST/GET /quotations/:id/cost-estimates`); module này trả chi tiết một dự toán (UC-Q06).
 */
export const costEstimatesModule: AppModule = {
  tag: { name: 'Cost estimates', description: 'Dự toán sinh từ báo giá (BE-EST)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const s = createCostEstimatesService({ db: ctx.db });
    return [
      defineRoute({
        method: 'get',
        path: '/quotations/:id/cost-estimates/:estimateId',
        summary: 'Chi tiết dự toán: dòng chi phí theo NCC, tổng thu/chi/chênh lệch (chỉ đọc)',
        permissions: canRead,
        request: { params: EstimateParamsSchema },
        response: { status: 200, schema: CostEstimateDetailSchema },
        handler: ({ params }: HandlerInput<typeof EstimateParamsSchema, undefined, undefined>) =>
          s.detail(params.id, params.estimateId),
      }),
    ];
  },
};
