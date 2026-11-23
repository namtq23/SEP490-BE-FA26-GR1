import type { Executor } from '../../db/database.js';
import { addDays } from './pricing-engine/calendar.js';
import { planTarget, suggestThresholds } from './pricing-engine/price-advice.js';
import { priceQuotation } from './pricing-engine/price-quotation.js';
import { requireQuotation, type QuotationRepos } from './quotation-detail.js';
import { loadPricing } from './quotation-pricing-input.js';
import type { PriceTargetBody } from './quotation-price-advice.schemas.js';

export interface QuotationPriceAdviceDeps extends QuotationRepos {
  db: Executor;
}

const pad = (n: number) => String(n).padStart(2, '0');
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const NOTE =
  'Ước tính theo số lượng dịch vụ hiện có: chưa tính chi phí cho khách thêm và chưa kiểm tra hiệu lực giá NET ở ngày mới.';

/** UC-Q08: gợi ý ngưỡng, giá mục tiêu, làm tròn. Chỉ đọc — áp dụng bằng PATCH header như thường. */
export function createQuotationPriceAdviceService(deps: QuotationPriceAdviceDeps) {
  const { db } = deps;
  const repos: QuotationRepos = { quotations: deps.quotations, items: deps.items };
  return {
    /** Thêm 1–3 khách / dời ngày đi ±1–3 ngày: thay đổi nhỏ nhất làm quy tắc giá có lợi hơn. */
    async suggestions(quotationId: number) {
      const q = await requireQuotation(db, repos, quotationId);
      const loaded = await loadPricing(db, quotationId, {
        since: addDays(q.startDate, -3),
        until: addDays(q.endDate, 3),
      });
      const pricePerPerson = priceQuotation(loaded.input).totals.pricePerPerson;
      return {
        quotationId,
        currencyCode: loaded.header.currencyCode,
        pricePerPerson,
        // Báo giá đã gửi không còn chỉnh được: không gợi ý.
        suggestions: loaded.sent ? [] : suggestThresholds(loaded.input, todayLocal()),
        note: NOTE,
      };
    },

    /** Tính ngược markup để đạt giá/khách hoặc % lãi mong muốn, có làm tròn lên bội số. */
    async target(quotationId: number, body: PriceTargetBody) {
      await requireQuotation(db, repos, quotationId);
      const loaded = await loadPricing(db, quotationId);
      const plan = planTarget(loaded.input, body);
      return { quotationId, currencyCode: loaded.header.currencyCode, ...plan };
    },
  };
}

export type QuotationPriceAdviceService = ReturnType<typeof createQuotationPriceAdviceService>;
