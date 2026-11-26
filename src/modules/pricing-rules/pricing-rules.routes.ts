import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { createPricingRulesController, createSheetRulesController } from './pricing-rules.controller.js';
import { pricingRulesRepository } from './pricing-rules.repository.js';
import * as S from './pricing-rules.schemas.js';
import {
  createPricingRulesService,
  type PricingRulesService,
  type RuleScope,
} from './pricing-rules.service.js';
import { sheetRulesRepository } from './sheet-rules.repository.js';
import { pricingEventsRepository } from './pricing-events.repository.js';
import { pricingEventRoutes } from './pricing-events.routes.js';
import { createPricingEventsService } from './pricing-events.service.js';
import { createSheetRulesService } from './sheet-rules.service.js';

const canRead = [Permission.RuleView, Permission.RuleManage];
const canWrite = [Permission.RuleManage];
const byId = { params: IdParamSchema };

const GROUPS: Record<
  RuleScope,
  { path: string; label: string; body: typeof S.RuleBodySchema | typeof S.ExceptionBodySchema }
> = {
  general: { path: '/rules', label: 'quy tắc chung', body: S.RuleBodySchema },
  supplier: { path: '/rule-exceptions', label: 'quy tắc riêng NCC/KS', body: S.ExceptionBodySchema },
};

function routesFor(service: PricingRulesService, scope: RuleScope) {
  const c = createPricingRulesController(service, scope);
  const { path: P, label, body } = GROUPS[scope];
  return [
    defineRoute({
      method: 'get',
      path: P,
      summary: `Danh sách ${label} (mảng, không phân trang)`,
      permissions: canRead,
      request: { query: S.RuleListQuerySchema },
      response: { status: 200, schema: z.array(S.RuleSchema) },
      handler: c.list,
    }),
    defineRoute({
      method: 'get',
      path: `${P}/:id`,
      summary: `Chi tiết ${label}`,
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: S.RuleSchema },
      handler: c.get,
    }),
    defineRoute({
      method: 'get',
      path: `${P}/:id/quotations`,
      summary: `Báo giá đang có dòng điều chỉnh từ ${label} (nháp của Sale khác chỉ đếm)`,
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: S.RuleQuotationsSchema },
      handler: c.quotations,
    }),
    defineRoute({
      method: 'post',
      path: P,
      summary: `Tạo ${label} (mã QT-NNNN sinh tự động)`,
      permissions: canWrite,
      request: { body },
      response: { status: 201, schema: S.RuleSchema },
      handler: c.create,
    }),
    defineRoute({
      method: 'patch',
      path: `${P}/:id`,
      summary: `Sửa ${label} — gửi lại toàn bộ, điều kiện được thay mới`,
      permissions: canWrite,
      request: { ...byId, body },
      response: { status: 200, schema: S.RuleSchema },
      handler: c.update,
    }),
    defineRoute({
      method: 'post',
      path: `${P}/:id/status`,
      summary: `Bật / tạm tắt ${label}`,
      permissions: canWrite,
      request: { ...byId, body: S.RuleStatusBodySchema },
      response: { status: 200, schema: S.RuleSchema },
      handler: c.setStatus,
    }),
    defineRoute({
      method: 'delete',
      path: `${P}/:id`,
      summary: `Xoá ${label} chưa dùng trong báo giá (409 kèm số dòng báo giá nếu đã dùng)`,
      permissions: canWrite,
      request: byId,
      response: { status: 204 },
      handler: c.remove,
    }),
  ];
}

/** Quy tắc giá (spec quy-tac-gia §5): /rules và /rule-exceptions dùng chung bảng pricing_rule. */
export const pricingRulesModule: AppModule = {
  tag: { name: 'Pricing rules', description: 'Quy tắc giá: phụ thu, giảm giá, FOC, min-stay, markup' },
  basePath: API_PREFIX,
  routes: (ctx: AppContext) => {
    const service = createPricingRulesService({
      db: ctx.db,
      runInTx: ctx.runInTx,
      repo: pricingRulesRepository,
    });
    const sheet = createSheetRulesController(
      createSheetRulesService({ db: ctx.db, repo: sheetRulesRepository, rules: pricingRulesRepository }),
    );
    return [
      ...routesFor(service, 'general'),
      ...routesFor(service, 'supplier'),
      ...pricingEventRoutes(
        createPricingEventsService({ db: ctx.db, runInTx: ctx.runInTx, repo: pricingEventsRepository }),
      ),
      // Đặt ở module này để không sửa module prices; quyền xem quy tắc đã gồm người xem bảng giá.
      defineRoute({
        method: 'get',
        path: '/price-sheets/:id/rules',
        summary: 'Quy tắc giá áp cho một bảng giá (riêng NCC trước, rồi quy tắc chung)',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.SheetRulesSchema },
        handler: sheet.forSheet,
      }),
    ];
  },
};
