import { sql, type Kysely } from 'kysely';
import type { DB } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { AppError, isPgError, mapPgError } from '../../shared/errors/index.js';
import { toursRepository as tours } from './tours.repository.js';
import { tourQuotationRepository as quoteRepo } from './tour-quotation.repository.js';
import {
  tourPriceEstimateRepository,
  type TourPriceEstimateRepository,
} from './tour-price-estimate.repository.js';
import { addTourDays, createTourQuotationService } from './tour-quotation.service.js';
import { suggestServiceQuantity } from './tour-quotation-suggestion.js';
import type { QuoteFromTour } from './tour-quotation.schemas.js';
import { isVisa } from './visa-policy.js';

/** Ước giá không tạo báo giá thật nên không kiểm tra sale phụ trách (assertCanQuoteFor). */
const skipOwnerCheck = async () => {};

/**
 * Số khách trả tiền khi ước tính = số người lớn. Chính sách trẻ em: dưới 3 tuổi miễn phí, 3–6 tuổi ngủ chung
 * giường 50% giá đoàn, 6–12 tuổi ngủ chung giường 65%, trẻ chiếm giường tính như người lớn → báo giá chỉ
 * tính số khách, không tính số trẻ em (Sale cộng trẻ chiếm giường vào số khách khi đã rõ).
 */

/** FOC đoàn khi ước tính: 1 khách miễn phí cho mỗi 15 khách trả tiền (spec BE-AIR §6.3). */
export const FOC_EVERY = 15;
export const focFor = (paying: number) => Math.floor(paying / FOC_EVERY);
/**
 * Số người trong yêu cầu tour là tổng cả đoàn, đã gồm FOC (quyết định 10/12/2026): tách FOC ra theo tỷ lệ 1/15,
 * tức FOC = floor(tổng / 16). Ví dụ 20 → 19 + 1, 32 → 30 + 2, 15 → 15 + 0.
 */
export const splitGroup = (total: number) => {
  const people = Math.max(0, total);
  const foc = Math.floor(people / (FOC_EVERY + 1));
  return { paying: people - foc, foc };
};
export const payingGuests = (input: Pick<TourEstimateInput, 'adultCount'>) =>
  splitGroup(input.adultCount).paying;

/** Đơn vị mặc định khi tour mẫu để trống — giống FE (UNIT_OPTIONS, phần tử đầu theo loại). */
const DEFAULT_UNIT: Record<string, string> = {
  ACCOMMODATION: 'ROOM',
  DINING: 'PAX',
  ATTRACTION: 'PAX',
  TRANSPORT: 'TRIP',
  VISA: 'PAX',
};

export interface TourEstimateInput {
  tourId: number;
  partnerAgentId: number;
  marketSegmentId: number;
  startDate: string;
  adultCount: number;
  /** Chỉ để tham khảo: chính sách trẻ em tính theo % giá đoàn nên trẻ em không vào số khách trả tiền. */
  childCount: number;
  /** VND/USD; bỏ trống → tỷ giá của kỳ đang hiệu lực (Cấu hình › Tỷ giá). */
  exchangeRate?: number;
}

export interface TourPriceEstimate {
  pricePerPerson: number;
  totalAmount: number;
  currency: 'USD';
  paying: number;
  foc: number;
  markupPercent: number;
  exchangeRate: number;
  /** Dòng chưa khớp được giá (tính 0, không đoán) — giá/khách khi đó thấp hơn thực tế. */
  missingPriceCount: number;
}

export type EstimateOutcome =
  { estimate: TourPriceEstimate; error: null } | { estimate: null; error: string };

/** Dấu hiệu để huỷ transaction tính thử sau khi đã lấy kết quả. */
class Rollback<T> {
  constructor(readonly value: T) {}
}

/**
 * TxRunner tính thử: chạy đúng luồng ghi trong một transaction rồi ROLLBACK — kết quả giống hệt báo giá
 * thật, không để lại dữ liệu (id/sequence đã cấp có thể nhảy số, không ảnh hưởng nghiệp vụ).
 */
export function dryRunTx(db: Kysely<DB>): TxRunner {
  return async (userId, fn) => {
    try {
      await db.transaction().execute(async (trx) => {
        await sql`select set_config('app.user_id', ${String(userId)}, true)`.execute(trx);
        throw new Rollback(await fn(trx));
      });
    } catch (err) {
      if (err instanceof Rollback) return err.value;
      throw err;
    }
    throw new Error('unreachable');
  };
}

/**
 * BE-AIR-06 — giá/khách ước tính của một tour mẫu cho một yêu cầu, do engine giá tính (không do model):
 * số lượng theo T01 (cỡ đoàn), giá theo khớp giá của price-preview, FOC 1/15, markup = markup_min của
 * phân khúc (quy tắc MARKUP đang bật vẫn thắng). Chạy chính `POST /tours/:id/quotations` trong transaction
 * rồi huỷ → bằng đúng giá/khách khi tạo báo giá thật cùng dữ liệu. Không ghi DB.
 */
export function createTourPriceEstimateService(deps: { db: Kysely<DB>; repo?: TourPriceEstimateRepository }) {
  const repo = deps.repo ?? tourPriceEstimateRepository;
  const fail = (error: string): EstimateOutcome => ({ estimate: null, error });

  /** Dữ liệu tạo báo giá mà form FE sẽ gửi cho cùng yêu cầu (không chọn tay giá nào). */
  async function quoteInput(input: TourEstimateInput, markup: number, rate: number) {
    const { paying, foc } = splitGroup(input.adultCount);
    const persons = paying + foc;
    const days = await tours.days(deps.db, input.tourId);
    const items: QuoteFromTour['items'] = [];
    for (const day of days)
      for (const item of day.items) {
        if (isVisa(item.serviceCategory)) continue;
        const unit = item.unit || DEFAULT_UNIT[item.serviceCategory ?? ''] || 'PAX';
        const date = addTourDays(input.startDate, day.dayNumber - 1);
        const vehicles =
          item.serviceCategory === 'TRANSPORT' && item.vehicleRouteId !== null
            ? await quoteRepo.vehicleChoices(deps.db, item.vehicleRouteId, date, input.marketSegmentId)
            : [];
        const suggested = suggestServiceQuantity(
          { serviceCategory: item.serviceCategory, unit },
          persons,
          vehicles,
        );
        items.push({
          tourItemId: item.id,
          quantity: suggested.quantity ?? 1,
          unit,
          occurrenceCount: 1,
          supplierFocQuantity: 0,
          servicePriceId: null,
        });
      }
    const today = new Date().toISOString().slice(0, 10);
    const body: QuoteFromTour = {
      partnerAgentId: input.partnerAgentId,
      marketSegmentId: input.marketSegmentId,
      startDate: input.startDate,
      validUntil: input.startDate > today ? input.startDate : today,
      payingGuestCount: paying,
      focGuestCount: foc,
      currencyCode: 'USD',
      exchangeRate: rate,
      markupPercent: markup,
      singleRoomSupplement: null,
      isNoShopping: false,
      flightInfo: '',
      items,
    };
    return body;
  }

  return {
    quoteInput,
    async estimate(actorId: number, input: TourEstimateInput): Promise<EstimateOutcome> {
      const paying = payingGuests(input);
      if (paying < 1) return fail('Thiếu số khách');
      const segment = await repo.segment(deps.db, input.marketSegmentId);
      if (!segment) return fail('Thiếu phân khúc thị trường');
      const rate = input.exchangeRate ?? (await repo.latestUsdRate(deps.db));
      if (!rate) return fail('Thiếu tỷ giá USD');
      const markup = Number(segment.markupMin ?? 0);
      const body = await quoteInput(input, markup, rate);
      try {
        // Chỉ ước giá (báo giá tạm, rollback): không áp quy tắc sale phụ trách mã khách — quy tắc đó chặn báo giá thật.
        const detail = await createTourQuotationService(deps.db, dryRunTx(deps.db), skipOwnerCheck).create(
          actorId,
          input.tourId,
          body,
        );
        return {
          error: null,
          estimate: {
            pricePerPerson: Number(detail.pricePerPerson ?? 0),
            totalAmount: Number(detail.totalAmount ?? 0),
            currency: 'USD',
            paying: body.payingGuestCount,
            foc: body.focGuestCount,
            markupPercent: markup,
            exchangeRate: rate,
            missingPriceCount: detail.unpricedItemIds.length,
          },
        };
      } catch (err) {
        // Lỗi nghiệp vụ (tour thiếu ngày, chưa phân loại dịch vụ…) → báo cho ứng viên, không chặn gợi ý.
        const mapped = err instanceof AppError ? err : isPgError(err) ? mapPgError(err) : undefined;
        if (mapped && mapped.statusCode < 500) return fail(mapped.message);
        throw err;
      }
    },
  };
}

export type TourPriceEstimateService = ReturnType<typeof createTourPriceEstimateService>;
