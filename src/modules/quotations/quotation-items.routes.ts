import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import * as I from './quotation-items.schemas.js';
import type { QuotationsController } from './quotations.controller.js';
import { QuotationDetailSchema } from './quotations.schemas.js';

const canWrite = [Permission.QuotationManage];
const byId = { params: IdParamSchema };
const detail = { status: 200 as const, schema: QuotationDetailSchema };
const LOCKED =
  'Chỉ áp dụng cho bản DRAFT/READY chưa gửi, chưa có dự toán. Trả về chi tiết báo giá sau khi tính lại tổng.';

/** Route con của báo giá: dòng, phương án, bậc số khách, điều khoản. */
export function quotationItemRoutes(c: QuotationsController) {
  return [
    defineRoute({
      method: 'put',
      path: '/quotations/:id/itinerary/day',
      summary: 'Lưu hoặc thêm ngày lịch trình của báo giá nháp',
      permissions: canWrite,
      request: { ...byId, body: I.SaveQuotationDaySchema },
      response: detail,
      handler: c.saveDay,
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/items',
      summary: 'Thêm dòng báo giá',
      description: `Giá nguồn/đơn vị lấy từ servicePriceId nếu không gửi; giá vốn = giá nguồn × tỷ giá. ${LOCKED}`,
      permissions: canWrite,
      request: { ...byId, body: I.CreateItemBodySchema },
      response: { status: 201, schema: QuotationDetailSchema },
      handler: c.addItem,
    }),
    defineRoute({
      method: 'patch',
      path: '/quotations/:id/items/:itemId',
      summary: 'Sửa dòng báo giá',
      description: LOCKED,
      permissions: canWrite,
      request: { params: I.ItemParamsSchema, body: I.UpdateItemBodySchema },
      response: detail,
      handler: c.updateItem,
    }),
    defineRoute({
      method: 'delete',
      path: '/quotations/:id/items/:itemId',
      summary: 'Xoá dòng báo giá',
      description: LOCKED,
      permissions: canWrite,
      request: { params: I.ItemParamsSchema },
      response: detail,
      handler: c.removeItem,
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/options',
      summary: 'Tạo phương án và nối dòng',
      description: `Khi báo giá có phương án, mọi dòng đang áp dụng phải thuộc ít nhất một phương án (kiểm tra lúc COMMIT). ${LOCKED}`,
      permissions: canWrite,
      request: { ...byId, body: I.CreateOptionBodySchema },
      response: { status: 201, schema: QuotationDetailSchema },
      handler: c.createOption,
    }),
    defineRoute({
      method: 'put',
      path: '/quotations/:id/options/:optionId/items',
      summary: 'Gán danh sách dòng cho phương án (thay toàn bộ)',
      description: LOCKED,
      permissions: canWrite,
      request: { params: I.OptionParamsSchema, body: I.SetOptionItemsBodySchema },
      response: detail,
      handler: c.setOptionItems,
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/options/:optionId/select',
      summary: 'Chọn phương án (tổng báo giá tính theo phương án được chọn)',
      description: LOCKED,
      permissions: canWrite,
      request: { params: I.OptionParamsSchema },
      response: detail,
      handler: c.selectOption,
    }),
    defineRoute({
      method: 'put',
      path: '/quotations/:id/pax-tiers',
      summary: 'Đặt bậc số khách (thay toàn bộ)',
      description: LOCKED,
      permissions: canWrite,
      request: { ...byId, body: I.SetPaxTiersBodySchema },
      response: detail,
      handler: c.setPaxTiers,
    }),
    defineRoute({
      method: 'put',
      path: '/quotations/:id/terms',
      summary: 'Đặt điều khoản (thay toàn bộ, theo thứ tự mảng)',
      description: LOCKED,
      permissions: canWrite,
      request: { ...byId, body: I.SetTermsBodySchema },
      response: detail,
      handler: c.setTerms,
    }),
  ];
}
