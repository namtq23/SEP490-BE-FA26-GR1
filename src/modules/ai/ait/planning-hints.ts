import type { KnowledgeService } from '../knowledge.service.js';
import { frameSlots } from './planning-compose.js';
import type { PlanningContext } from './planning-context.js';
import type { FitEntity } from './preferences.js';

export interface TemplateDayHint {
  tourId: number;
  dayNumber: number;
  text: string;
  driveHours: number | null;
  marketFit: number;
}
export interface ComposeSlotHint {
  areaRef: string;
  days: number[];
  examples: TemplateDayHint[];
}
interface DayMeta {
  dayNumber?: number;
  driveHours?: number | null;
  hotelId?: number | null;
  restaurantIds?: number[];
  attractionIds?: number[];
}
const HINTS_PER_SLOT = 3;
/** Ảnh hưởng của marketFit (−1..1) khi xếp lại ngày mẫu cùng độ giống văn bản. */
const MARKET_WEIGHT = 0.15;

/**
 * BE-AIT-11 (§9.6): mỗi đoạn ngày cùng khu vực của khung COMPOSE → truy hồi ngày mẫu TOUR_DAY của khu vực đó,
 * xếp lại theo marketFit của các dịch vụ trong ngày, lấy top 3 làm gợi ý cấu trúc. Dịch vụ vẫn chỉ chọn trong ứng viên.
 */
export async function composeHints(
  deps: {
    knowledge: Pick<KnowledgeService, 'search'>;
    /** marketFit của các dịch vụ trong ngày (KS, nhà hàng, điểm tham quan) với thị trường của yêu cầu. */
    dayFit?: (entities: FitEntity[]) => Promise<{ marketFit: number }>;
  },
  context: Pick<PlanningContext, 'rules' | 'areas'>,
  request: { id: number; requirements: string | null },
  userId: number,
): Promise<ComposeSlotHint[]> {
  const slots = frameSlots(context.rules.expectedAreas.map((d) => d.areaId));
  const fitOf = async (meta: DayMeta) => {
    if (!deps.dayFit) return 0;
    const entities: FitEntity[] = [
      ...(meta.hotelId ? [{ type: 'HOTEL', id: meta.hotelId, weight: 1 }] : []),
      ...(meta.restaurantIds ?? []).map((id) => ({ type: 'RESTAURANT', id, weight: 1 })),
      ...(meta.attractionIds ?? []).map((id) => ({ type: 'ATTRACTION', id, weight: 1 })),
    ];
    return entities.length ? (await deps.dayFit(entities)).marketFit : 0;
  };
  const out: ComposeSlotHint[] = [];
  for (const slot of slots) {
    const area = context.areas.find((a) => a.id === slot.areaId);
    const hits = await deps.knowledge.search({
      query: [`${slot.days.length} ngày tại ${area?.name ?? ''}`, request.requirements ?? '']
        .join('. ')
        .trim(),
      sourceTypes: ['TOUR_DAY'],
      metadata: { areaIds: [slot.areaId] },
      k: HINTS_PER_SLOT * 3,
      userId,
      requestRef: `tour_request:${request.id}/TOUR_DAY`,
    });
    const scored = await Promise.all(
      hits.map(async (h) => {
        const meta = (h.metadata ?? {}) as DayMeta;
        const marketFit = await fitOf(meta);
        return {
          hint: {
            tourId: h.sourceId,
            dayNumber: Number(meta.dayNumber ?? 0),
            text: h.content,
            driveHours: meta.driveHours ?? null,
            marketFit,
          },
          rank: (h.cosine ?? 0) + MARKET_WEIGHT * marketFit,
        };
      }),
    );
    const seen = new Set<string>();
    const examples = scored
      .sort((a, b) => b.rank - a.rank)
      .map((s) => s.hint)
      .filter((h) => {
        const key = `${h.tourId}:${h.dayNumber}`;
        return !seen.has(key) && seen.add(key);
      })
      .slice(0, HINTS_PER_SLOT);
    out.push({ areaRef: area?.ref ?? `K${slot.areaId}`, days: slot.days, examples });
  }
  return out;
}
