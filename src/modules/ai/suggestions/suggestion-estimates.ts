import type { TourPriceEstimateService } from '../../tours/tour-price-estimate.service.js';

type Outcome = Awaited<ReturnType<TourPriceEstimateService['estimate']>>;

export interface EstimateRequest {
  partnerAgentId: number;
  marketSegmentId: number | null;
  startDate: string | null;
  adultCount: number | null;
  childCount: number | null;
}

/**
 * Giá/khách do engine giá cho các ứng viên (spec §6.3 bước 4), lần lượt — mỗi lần là một transaction tính thử
 * rồi huỷ. Thiếu ngày đi/phân khúc thì báo lỗi cho ứng viên, không đoán.
 */
export async function estimateCandidates(
  estimator: Pick<TourPriceEstimateService, 'estimate'>,
  userId: number,
  req: EstimateRequest,
  tourIds: number[],
) {
  const out = new Map<number, Outcome>();
  const missing = !req.startDate
    ? 'Thiếu ngày đi'
    : !req.marketSegmentId
      ? 'Thiếu phân khúc thị trường'
      : null;
  for (const tourId of tourIds) {
    out.set(
      tourId,
      missing
        ? { estimate: null, error: missing }
        : await estimator.estimate(userId, {
            tourId,
            partnerAgentId: req.partnerAgentId,
            marketSegmentId: req.marketSegmentId!,
            startDate: req.startDate!,
            adultCount: req.adultCount ?? 0,
            childCount: req.childCount ?? 0,
          }),
    );
  }
  return out;
}
