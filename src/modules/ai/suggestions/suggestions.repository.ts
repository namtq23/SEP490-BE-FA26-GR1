import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';
import type { ScoreParts } from './scoring.js';
import type { MarketSuggestion } from './suggestion-market.js';

/** Thông tin hiển thị lưu kèm phần điểm (bảng chỉ có các cột của spec §7). */
export interface StoredMeta {
  name: string;
  kind: 'TEMPLATE' | 'CONFIRMED_PROGRAM';
  confirmedCount: number;
  currency: string | null;
  paying: number | null;
  foc: number | null;
  estimateError: string | null;
}

export interface SuggestionRow {
  tourId: number;
  rank: number;
  score: number;
  scoreParts: ScoreParts & { meta: StoredMeta };
  estimatedPricePerPerson: number | null;
  missingPriceCount: number;
  reason: string | null;
  differences: string[] | null;
  marketFit?: MarketSuggestion | null;
  marketNote?: string | null;
}

/** Gợi ý giữ 7 ngày (spec §6.3 bước 6). */
export const SUGGESTION_TTL_DAYS = 7;

export const suggestionsRepository = {
  request: (db: Executor, id: number) =>
    db.selectFrom('tourRequest').selectAll().where('id', '=', id).executeTakeFirst(),
  requestAreaIds: async (db: Executor, id: number) =>
    (
      await db
        .selectFrom('tourRequestArea')
        .select('administrativeAreaId')
        .where('tourRequestId', '=', id)
        .orderBy('id')
        .execute()
    ).map((r) => Number(r.administrativeAreaId)),

  /** Kết quả đã lưu còn dùng được: đúng phiên bản yêu cầu và chưa quá 7 ngày. */
  async cached(db: Executor, requestId: number, version: Date | string, includeMarket = false) {
    const rows = await db
      .selectFrom('tourRequestSuggestion')
      .select([
        'tourId',
        'rank',
        'score',
        'scoreParts',
        'estimatedPricePerPerson',
        'missingPriceCount',
        'reason',
        'differences',
        'createdAt',
        ...(includeMarket ? (['marketFit', 'marketNote'] as const) : []),
      ])
      .where('tourRequestId', '=', requestId)
      .where('requestVersion', '=', new Date(version))
      .where('createdAt', '>', sql<Date>`now() - make_interval(days => ${SUGGESTION_TTL_DAYS})`)
      .orderBy('rank')
      .execute();
    return rows.map((r) => ({ ...r, score: Number(r.score) })) as unknown as (SuggestionRow & {
      createdAt: Date;
    })[];
  },

  /** Thay kết quả của phiên bản này (tính lại khi refresh). */
  async replace(db: Executor, requestId: number, version: Date | string, rows: SuggestionRow[]) {
    await db
      .deleteFrom('tourRequestSuggestion')
      .where('tourRequestId', '=', requestId)
      .where('requestVersion', '=', new Date(version))
      .execute();
    if (!rows.length) return;
    await db
      .insertInto('tourRequestSuggestion')
      .values(
        rows.map((r) => ({
          tourRequestId: requestId,
          tourId: r.tourId,
          rank: r.rank,
          score: r.score,
          scoreParts: JSON.stringify(r.scoreParts),
          estimatedPricePerPerson: r.estimatedPricePerPerson,
          missingPriceCount: r.missingPriceCount,
          reason: r.reason,
          differences: r.differences ? JSON.stringify(r.differences) : null,
          requestVersion: new Date(version),
          ...(r.marketFit !== undefined
            ? {
                marketFit: r.marketFit ? JSON.stringify(r.marketFit) : null,
                marketNote: r.marketNote ?? null,
              }
            : {}),
        })),
      )
      .execute();
  },

  /** Saler chọn ứng viên ("Tạo báo giá từ tour này") — đánh dấu trên bản gợi ý mới nhất của tour đó. */
  async accept(db: Executor, requestId: number, tourId: number) {
    const res = await db
      .updateTable('tourRequestSuggestion')
      .set({ acceptedAt: sql`coalesce(accepted_at, now())` })
      .where('tourRequestId', '=', requestId)
      .where('tourId', '=', tourId)
      .where('requestVersion', '=', (eb) =>
        eb
          .selectFrom('tourRequestSuggestion as s')
          .select((s) => s.fn.max('s.requestVersion').as('v'))
          .where('s.tourRequestId', '=', requestId)
          .where('s.tourId', '=', tourId),
      )
      .executeTakeFirst();
    return Number(res.numUpdatedRows);
  },
};

export type SuggestionsRepository = typeof suggestionsRepository;
