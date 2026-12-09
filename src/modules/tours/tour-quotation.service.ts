import { randomUUID } from 'node:crypto';
import { requireQuoteRate } from '../catalog/exchange-rates.service.js';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { toursRepository as tours } from './tours.repository.js';
import { tourQuotationRepository as repo } from './tour-quotation.repository.js';
import { cloneQuotationTour } from '../quotations/quotation-itinerary.repository.js';
import { quotationsRepository as quotations } from '../quotations/quotations.repository.js';
import { quotationItemsRepository as items } from '../quotations/quotation-items.repository.js';
import { loadQuotationDetail } from '../quotations/quotation-detail.js';
import { generateQuotationNumber } from '../quotations/quotations.service.js';
import { resolveItemPricing } from '../quotations/quotation-pricing.js';
import { repriceQuotation } from '../quotations/quotation-repricing.js';
import type { PricePreviewQuery, QuoteFromTour } from './tour-quotation.schemas.js';
import { classifyPreview } from './tour-price-preview.js';
import { suggestServiceQuantity } from './tour-quotation-suggestion.js';
import { quotationDraftsRepository as drafts } from './quotation-drafts.repository.js';
import { tourQuoteUnitsMatch } from './tour-quotation-unit.js';
import { isVisa } from './visa-policy.js';
import {
  assertCanQuoteFor as defaultAssertCanQuoteFor,
  type AssertCanQuoteFor,
} from '../partners/partner-access.js';

export function addTourDays(date: string, offset: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
export function createTourQuotationService(
  db: Executor,
  runInTx: TxRunner,
  /** Chỉ sale phụ trách mã khách được lập báo giá cho mã đó (specs/truong-bp-sale §5). */
  assertCanQuoteFor: AssertCanQuoteFor = defaultAssertCanQuoteFor,
) {
  return {
    async list(actorId: number, id: number) {
      if (!(await tours.find(db, id, actorId))) throw new NotFoundError('tour mẫu', id);
      return repo.forTemplate(db, actorId, id);
    },
    /**
     * Xem trước trạng thái giá từng dịch vụ trước khi tạo báo giá — chỉ đọc, không ghi DB.
     * Dùng cùng điều kiện khớp giá với `create` (tài nguyên NCC, ngày, phân khúc, loại xe).
     */
    async preview(actorId: number, id: number, query: PricePreviewQuery) {
      const template = await tours.find(db, id, actorId);
      if (!template) throw new NotFoundError('tour mẫu', id);
      if (!(await repo.segment(db, query.marketSegmentId)))
        throw new BusinessRuleError('Phân khúc không còn sử dụng.');
      const days = await tours.days(db, id);
      const hasGuests = query.payingGuestCount !== undefined && query.focGuestCount !== undefined;
      const persons = hasGuests ? query.payingGuestCount! + query.focGuestCount! : null;
      const result = [];
      for (const day of days)
        for (const item of day.items) {
          // UC-D09: dòng visa cũ của tour không vào báo giá.
          if (isVisa(item.serviceCategory)) continue;
          const date = addTourDays(query.startDate, day.dayNumber - 1);
          const linked = [
            item.roomTypeId,
            item.menuPackageId,
            item.ticketTypeId,
            item.vehicleRouteId,
            item.visaServiceId,
          ].some((v) => v !== null);
          const rows = linked ? await repo.eligiblePrices(db, item, date, query.marketSegmentId) : [];
          const suggestion =
            persons !== null && persons > 0
              ? suggestServiceQuantity(
                  item,
                  persons,
                  item.serviceCategory === 'TRANSPORT' && item.vehicleRouteId !== null
                    ? await repo.vehicleChoices(db, item.vehicleRouteId, date, query.marketSegmentId)
                    : [],
                )
              : null;
          result.push({
            tourItemId: item.id,
            dayNumber: day.dayNumber,
            date,
            ...classifyPreview(linked, rows),
            suggestion,
          });
        }
      return result;
    },
    create: (actorId: number, id: number, body: QuoteFromTour) =>
      runInTx(actorId, async (trx) => {
        // Seller không nhập tỷ giá: lấy kỳ tỷ giá Tổng quản cấu hình cho ngày lập (giờ VN) rồi chốt vào báo giá.
        const input = { ...body, exchangeRate: await requireQuoteRate(trx) };
        await tours.lock(trx, id);
        const template = await tours.find(trx, id, actorId);
        if (!template) throw new NotFoundError('tour mẫu', id);
        if (template.status === 'ARCHIVED') throw new BusinessRuleError('Tour đã lưu trữ.');
        if (!(await repo.partner(trx, input.partnerAgentId)))
          throw new BusinessRuleError('Đối tác không tồn tại.');
        await assertCanQuoteFor(trx, input.partnerAgentId, actorId);
        if (!(await repo.segment(trx, input.marketSegmentId)))
          throw new BusinessRuleError('Phân khúc không còn sử dụng.');
        const days = await tours.days(trx, id);
        if (days.length !== template.durationDays) throw new BusinessRuleError('Tour chưa có đủ các ngày.');
        const all = days.flatMap((day) => day.items.map((item) => ({ ...item, dayNumber: day.dayNumber })));
        // UC-D09: dòng visa cũ của tour không vào báo giá (visa xử lý ở bước đoàn khách).
        const planned = all.filter((item) => !isVisa(item.serviceCategory));
        const visaIds = new Set(all.filter((item) => isVisa(item.serviceCategory)).map((item) => item.id));
        if (planned.some((item) => !item.serviceCategory))
          throw new BusinessRuleError('Cần phân loại tất cả dịch vụ của tour.');
        if (planned.some((item) => item.description.length > 200))
          throw new BusinessRuleError(
            'Tên dịch vụ khi lập báo giá tối đa 200 ký tự. Rút gọn tên và đưa nội dung chi tiết vào lịch trình ngày.',
          );
        // Client cũ có thể còn gửi cấu hình cho dòng visa: bỏ qua.
        const configs = new Map(
          input.items.filter((item) => !visaIds.has(item.tourItemId)).map((item) => [item.tourItemId, item]),
        );
        if (
          new Set(input.items.map((item) => item.tourItemId)).size !== input.items.length ||
          configs.size !== planned.length ||
          planned.some((item) => !configs.has(item.id))
        )
          throw new BusinessRuleError('Danh sách dịch vụ đã thay đổi. Tải lại tour và xác nhận số lượng.');
        const cloned = await cloneQuotationTour(trx, id, actorId);
        await repo.dropItems(
          trx,
          [...visaIds].map((visaId) => cloned.mapping.get(visaId)!),
        );
        await repo.setGroupCode(trx, cloned.tourId, id, randomUUID().slice(0, 12));
        const { items: _items, flightInfo, ...header } = input;
        const qid = await quotations.insert(trx, {
          ...header,
          tourId: cloned.tourId,
          createdBy: actorId,
          endDate: addTourDays(input.startDate, template.durationDays - 1),
          exchangeRateBaseCurrency: 'VND',
          quotationNumber: generateQuotationNumber(new Date()),
        });
        let order = 0;
        for (const plannedItem of planned) {
          const config = configs.get(plannedItem.id)!;
          const date = addTourDays(input.startDate, plannedItem.dayNumber - 1);
          const priceId = config.servicePriceId ?? plannedItem.servicePriceId;
          const price = priceId
            ? await repo.price(trx, priceId, date, input.marketSegmentId, plannedItem.serviceCategory!)
            : await repo.matchPrice(trx, plannedItem, date, input.marketSegmentId);
          if (config.servicePriceId && !price)
            throw new BusinessRuleError(
              `Giá dịch vụ ngày ${plannedItem.dayNumber} không còn phù hợp. Chọn lại hoặc để chờ giá.`,
            );
          const currency = { ...input, exchangeRateBaseCurrency: 'VND' };
          const priced =
            price &&
            price.netPrice !== null &&
            price.currencyCode &&
            price.pricingUnit &&
            tourQuoteUnitsMatch(config.unit, price.pricingUnit, plannedItem.serviceCategory);
          if (config.servicePriceId && !priced)
            throw new BusinessRuleError(
              `Đơn vị tính của giá dịch vụ ngày ${plannedItem.dayNumber} không phù hợp.`,
            );
          if (priced) await repo.linkPrice(trx, cloned.mapping.get(plannedItem.id)!, price);
          const pricing = priced
            ? // Dòng đã khớp giá tính theo đơn vị của giá (vd PERSON), không theo nhãn đơn vị của tour
              // mẫu (PAX) — send_quotation từ chối nếu hai đơn vị khác nhau.
              resolveItemPricing({ ...config, unit: price.pricingUnit! }, currency, {
                netPrice: price.netPrice,
                currencyCode: price.currencyCode!,
                pricingUnit: price.pricingUnit!,
              })
            : {
                unit: config.unit,
                costQuantity: config.quantity - config.supplierFocQuantity,
                saleQuantity: config.quantity,
                sourceUnitPrice: null,
                sourceCurrencyCode: null,
                conversionRate: null,
                costUnitPrice: 0,
                baseCostUnitPrice: 0,
                unitPrice: 0,
                currencyCode: input.currencyCode,
              };
          await items.insertItem(trx, {
            ...pricing,
            quotationId: qid,
            tourItemId: cloned.mapping.get(plannedItem.id),
            itemOrder: ++order,
            name: plannedItem.description.slice(0, 200),
            description: null,
            quantity: config.quantity,
            occurrenceCount: config.occurrenceCount,
            supplierFocQuantity: config.supplierFocQuantity,
            servicePriceId: priced ? price.id : null,
            priceSource: priced ? 'REPOSITORY' : 'REQUESTED',
            isApplied: !!priced,
            // FOC đã nhập ở form tour giữ nguyên; không nhập thì theo ô giá / quy tắc FOC.
            focMode: config.supplierFocQuantity > 0 ? 'MANUAL' : 'AUTO',
          });
        }
        await repriceQuotation(trx, qid);
        if (flightInfo) await repo.flight(trx, qid, flightInfo);
        // Đã thành báo giá thật → bỏ nháp form của người tạo cho tour này.
        await drafts.remove(trx, actorId, id);
        return loadQuotationDetail(trx, { quotations, items }, qid);
      }),
  };
}
