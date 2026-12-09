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
 * không có nhưng khách ghi lịch trình → FROM_CUSTOMER; còn lại → COMPOSE (§9.1, BE-AIT-11).
 */
export function draftPlanCases(
  programs: SentProgram[],
  accepted: AcceptedSuggestion[],
): Draft<AitPlanCase>[] {
  const chosen = new Map(accepted.map((a) => [a.tourRequestId, a.tourId]));
  return programs.flatMap((p): Draft<AitPlanCase>[] => {
    const base = chosen.get(p.tourRequestId);
    return [
      {
        id: `plans-request-${p.tourRequestId}`,
        synthetic: false,
        tourRequestId: p.tourRequestId,
        mode: base !== undefined ? 'FROM_TEMPLATE' : p.hasItinerary ? 'FROM_CUSTOMER' : 'COMPOSE',
        ...(base === undefined ? {} : { baseTourId: base }),
        referenceTourId: p.programTourId,
        actor: 'SALE-01',
        note: 'Soạn tự động từ báo giá đã gửi. Rà lại chế độ và tour tham chiếu trước khi dùng.',
      },
    ];
  });
}

const CODE_FIELDS = {
  tourRequestCode: ['tourRequestId', 'requests'],
  baseTourCode: ['baseTourId', 'tours'],
  referenceTourCode: ['referenceTourId', 'tours'],
  chosenTourCode: ['chosenTourId', 'tours'],
} as const;
type CodeKind = 'requests' | 'tours';

/** Mã cần tra trong các ca thô (`tourRequestCode`, `baseTourCode`, `referenceTourCode`, `chosenTourCode`). */
export function caseCodes(raw: unknown[]): Record<CodeKind, string[]> {
  const out: Record<CodeKind, Set<string>> = { requests: new Set(), tours: new Set() };
  for (const c of raw as Record<string, unknown>[])
    for (const [field, [, kind]] of Object.entries(CODE_FIELDS))
      if (typeof c?.[field] === 'string') out[kind].add(c[field] as string);
  return { requests: [...out.requests], tours: [...out.tours] };
}

/**
 * Đổi mã sang id trước khi kiểm schema. Ca đã có id thì giữ nguyên; mã không có trong DB → lỗi rõ ràng
 * (thường do chưa nạp seed tương ứng, vd `db/demo/11_seed_ait_eval.sql`).
 */
export function resolveCaseCodes(raw: unknown[], ids: Record<CodeKind, Map<string, number>>): unknown[] {
  return (raw as Record<string, unknown>[]).map((c) => {
    const out: Record<string, unknown> = { ...c };
    for (const [field, [idField, kind]] of Object.entries(CODE_FIELDS)) {
      const code = c?.[field];
      if (typeof code !== 'string') continue;
      const id = ids[kind].get(code);
      if (id === undefined)
        throw new Error(`Ca ${String(c.id)}: không tìm thấy ${field} = ${code} trong DB.`);
      delete out[field];
      out[idField] ??= id;
    }
    return out;
  });
}
