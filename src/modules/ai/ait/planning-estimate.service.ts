import type { Kysely, Transaction } from 'kysely';
import type { DB } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { dryRunTx, focFor } from '../../tours/tour-price-estimate.service.js';
import { toursRepository } from '../../tours/tours.repository.js';
import { tourQuotationRepository } from '../../tours/tour-quotation.repository.js';
import { tourPriceEstimateRepository } from '../../tours/tour-price-estimate.repository.js';
import { createTourQuotationService, addTourDays } from '../../tours/tour-quotation.service.js';
import { suggestServiceQuantity } from '../../tours/tour-quotation-suggestion.js';
import { AppError, isPgError, mapPgError } from '../../../shared/errors/index.js';
import { writePlanTour } from './planning-persistence.repository.js';
import type { ItineraryPlan } from './planning.types.js';
import type { QuoteFromTour } from '../../tours/tour-quotation.schemas.js';

export interface PlanEstimateRequest {
  id: number;
  startDate: string | null;
  marketSegmentId: number | null;
  partnerAgentId: number;
  adultCount: number | null;
}
/** Ước giá không tạo báo giá thật nên không kiểm tra sale phụ trách (assertCanQuoteFor). */
const skipOwnerCheck = async () => {};

export async function estimatePlan(
  db: Kysely<DB>,
  actorId: number,
  request: PlanEstimateRequest,
  plan: ItineraryPlan,
  isNoShopping = false,
) {
  const missing = {
    pricePerPerson: null,
    currency: null,
    missingPriceCount: plan.days.reduce((s, d) => s + d.items.length, 0),
    error: 'Thiếu ngày đi, phân khúc hoặc số khách.',
  } as {
    pricePerPerson: number | null;
    currency: string | null;
    missingPriceCount: number;
    error: string | null;
  };
  if (!request.startDate || !request.marketSegmentId || !request.adultCount) return missing;
  try {
    return await dryRunTx(db)(actorId, async (trx: Transaction<DB>) => {
      const market = await tourPriceEstimateRepository.segment(trx, request.marketSegmentId!);
      const rate = await tourPriceEstimateRepository.latestUsdRate(trx);
      if (!market || !rate) return { ...missing, error: 'Chưa cấu hình phân khúc hoặc tỷ giá.' };
      const { tourId } = await writePlanTour(trx, actorId, request.id, plan, null);
      const paying = request.adultCount!;
      const foc = focFor(paying);
      const items: QuoteFromTour['items'] = [];
      for (const day of await toursRepository.days(trx, tourId))
        for (const i of day.items) {
          const unit =
            i.unit ??
            (i.serviceCategory === 'ACCOMMODATION'
              ? 'ROOM'
              : i.serviceCategory === 'TRANSPORT'
                ? 'TRIP'
                : 'PAX');
          const vehicles = i.vehicleRouteId
            ? await tourQuotationRepository.vehicleChoices(
                trx,
                i.vehicleRouteId,
                addTourDays(request.startDate!, day.dayNumber - 1),
                request.marketSegmentId!,
              )
            : [];
          const q = suggestServiceQuantity(
            { serviceCategory: i.serviceCategory, unit },
            paying + foc,
            vehicles,
          );
          items.push({
            tourItemId: i.id,
            quantity: q.quantity ?? 1,
            unit,
            occurrenceCount: 1,
            supplierFocQuantity: 0,
            servicePriceId: null,
          });
        }
      const inlineTx: TxRunner = (_id, fn) => fn(trx);
      // Chỉ ước giá (báo giá tạm, rollback): không áp quy tắc sale phụ trách mã khách — quy tắc đó chặn báo giá thật.
      const detail = await createTourQuotationService(trx, inlineTx, skipOwnerCheck).create(actorId, tourId, {
        partnerAgentId: request.partnerAgentId,
        marketSegmentId: request.marketSegmentId!,
        startDate: request.startDate!,
        validUntil: request.startDate!,
        payingGuestCount: paying,
        focGuestCount: foc,
        currencyCode: 'USD',
        exchangeRate: rate,
        markupPercent: Number(market.markupMin ?? 0),
        singleRoomSupplement: null,
        isNoShopping,
        flightInfo: '',
        items,
      });
      return {
        pricePerPerson: Number(detail.pricePerPerson ?? 0),
        currency: 'USD',
        missingPriceCount: detail.unpricedItemIds.length,
        error: null,
      };
    });
  } catch (err) {
    const mapped = err instanceof AppError ? err : isPgError(err) ? mapPgError(err) : undefined;
    if (mapped && mapped.statusCode < 500) return { ...missing, error: mapped.message };
    throw err;
  }
}
