import type { AitPlanCase, AitRankingCase } from './ait-plans-eval.js';

export interface AcceptedSuggestion {
  tourRequestId: number;
  tourId: number;
}
export interface SentProgram {
  tourRequestId: number;
  programTourId: number;
  hasItinerary: boolean;
}
type Draft<T> = T & { note: string };

/** Ranking: tour Sale đã chọn từ danh sách gợi ý của chính yêu cầu đó. */
export function draftRankingCases(accepted: AcceptedSuggestion[]): Draft<AitRankingCase>[] {
  return accepted.map((a) => ({
    id: `ranking-request-${a.tourRequestId}`,
    synthetic: false,
    tourRequestId: a.tourRequestId,
    chosenTourId: a.tourId,
    actor: 'SALE-01',
    note: 'Soạn tự động từ gợi ý được chọn. Rà lại: thị trường cần có feedback STRONG.',
  }));
}

/**
 * Plans: tham chiếu là chương trình Sale đã gửi. Có gợi ý được chọn → FROM_TEMPLATE từ tour đó;
 * không có nhưng khách ghi lịch trình → FROM_CUSTOMER; còn lại bỏ qua.
 */
export function draftPlanCases(
  programs: SentProgram[],
  accepted: AcceptedSuggestion[],
): Draft<AitPlanCase>[] {
  const chosen = new Map(accepted.map((a) => [a.tourRequestId, a.tourId]));
  return programs.flatMap((p): Draft<AitPlanCase>[] => {
    const base = chosen.get(p.tourRequestId);
    if (base === undefined && !p.hasItinerary) return [];
    return [
      {
        id: `plans-request-${p.tourRequestId}`,
        synthetic: false,
        tourRequestId: p.tourRequestId,
        mode: base === undefined ? 'FROM_CUSTOMER' : 'FROM_TEMPLATE',
        ...(base === undefined ? {} : { baseTourId: base }),
        referenceTourId: p.programTourId,
        actor: 'SALE-01',
        note: 'Soạn tự động từ báo giá đã gửi. Rà lại chế độ và tour tham chiếu trước khi dùng.',
      },
    ];
  });
}
