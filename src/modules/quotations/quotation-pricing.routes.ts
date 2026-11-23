import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import * as P from './quotation-pricing.schemas.js';
import type { QuotationPricingService } from './quotation-pricing.service.js';
import { QuotationDetailSchema } from './quotations.schemas.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];
const canWrite = [Permission.QuotationManage];
const byId = { params: IdParamSchema };
const detail = { status: 200 as const, schema: QuotationDetailSchema };
const LOCKED = 'Chỉ người tạo, bản DRAFT/READY chưa gửi. Trả về chi tiết báo giá sau khi tính lại.';

type Id = typeof IdParamSchema;

/** Giá theo quy tắc (docs/specs/spec-be-rul/endpoints.md): xem, tính thử, lịch giá, áp lại, bật/tắt. */
export function quotationPricingRoutes(s: QuotationPricingService) {
  return [
    defineRoute({
      method: 'get',
      path: '/quotations/:id/pricing',
      summary: 'Chuỗi giá theo quy tắc của từng dòng, cảnh báo và lệch quy tắc',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: P.QuotationPricingSchema },
      handler: ({ params }: HandlerInput<Id, undefined, undefined>) => s.get(params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/pricing/preview',
      summary: 'Tính thử với header/dòng ghi đè (không ghi DB)',
      permissions: canRead,
      request: { ...byId, body: P.PricingPreviewBodySchema },
      response: { status: 200, schema: P.PricingPreviewSchema },
      handler: ({ params, body }: HandlerInput<Id, undefined, typeof P.PricingPreviewBodySchema>) =>
        s.preview(params.id, body),
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/pricing/calendar',
      summary: 'Lịch giá: giá/pax theo từng ngày khởi hành (tối đa 31 ngày, không ghi DB)',
      permissions: canRead,
      request: { ...byId, body: P.PricingCalendarBodySchema },
      response: { status: 200, schema: P.PricingCalendarSchema },
      handler: ({ params, body }: HandlerInput<Id, undefined, typeof P.PricingCalendarBodySchema>) =>
        s.calendar(params.id, body),
    }),
    defineRoute({
      method: 'get',
      path: '/quotations/:id/pricing/pax-tiers',
      summary:
        'Giá bán/khách theo bậc số khách × phương án (quy tắc tính theo cỡ đoàn từng bậc, không ghi DB)',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: P.PaxTiersSchema },
      handler: ({ params }: HandlerInput<Id, undefined, undefined>) => s.paxTiers(params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/pricing/reprice',
      summary: 'Áp lại quy tắc hiện tại (giữ quyết định bật/tắt)',
      description: LOCKED,
      permissions: canWrite,
      request: { ...byId, body: P.RepriceBodySchema },
      response: detail,
      handler: ({ user, params, body }: HandlerInput<Id, undefined, typeof P.RepriceBodySchema>) =>
        s.reprice(user.id, params.id, body.itemIds),
    }),
    defineRoute({
      method: 'patch',
      path: '/quotations/:id/items/:itemId/adjustments/:ruleId',
      summary: 'Bật/tắt một quy tắc trên một dòng (tắt bắt buộc lý do)',
      description: LOCKED,
      permissions: canWrite,
      request: { params: P.ItemRuleParamsSchema, body: P.RuleDecisionBodySchema },
      response: detail,
      handler: ({
        user,
        params,
        body,
      }: HandlerInput<typeof P.ItemRuleParamsSchema, undefined, typeof P.RuleDecisionBodySchema>) =>
        s.setItemRule(user.id, params.id, params.itemId, params.ruleId, body),
    }),
    defineRoute({
      method: 'patch',
      path: '/quotations/:id/pricing/rules/:ruleId',
      summary: 'Bật/tắt một quy tắc trên mọi dòng của báo giá (tắt bắt buộc lý do)',
      description: LOCKED,
      permissions: canWrite,
      request: { params: P.QuotationRuleParamsSchema, body: P.RuleDecisionBodySchema },
      response: detail,
      handler: ({
        user,
        params,
        body,
      }: HandlerInput<typeof P.QuotationRuleParamsSchema, undefined, typeof P.RuleDecisionBodySchema>) =>
        s.setQuotationRule(user.id, params.id, params.ruleId, body),
    }),
  ];
}
