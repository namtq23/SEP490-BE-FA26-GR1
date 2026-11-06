import type { Executor } from '../../db/database.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { PricingRulesRepository } from './pricing-rules.repository.js';
import { toRuleDto } from './pricing-rules.service.js';
import { matchRulesForSheet, type SheetContext } from './rule-matching.js';
import type { SheetRulesRepository } from './sheet-rules.repository.js';

export interface SheetRulesServiceDeps {
  db: Executor;
  repo: SheetRulesRepository;
  rules: Pick<PricingRulesRepository, 'findRulesByIds' | 'listConditions'>;
}

/** Loại dịch vụ của bảng giá (FE) → `service_category` của quy tắc. */
const CATEGORY: Record<string, string> = {
  hotel: 'ACCOMMODATION',
  vehicle: 'TRANSPORT',
  restaurant: 'DINING',
  attraction: 'ATTRACTION',
  visa: 'VISA',
};

export function createSheetRulesService({ db, repo, rules }: SheetRulesServiceDeps) {
  return {
    /** Quy tắc áp cho một bảng giá kèm ngữ cảnh đã dùng để khớp (spec quy-tac-gia §6). */
    forSheet: async (sheetId: number) => {
      const sheet = await repo.findSheet(db, sheetId);
      if (!sheet) throw new NotFoundError('bảng giá', sheetId);
      const [starTierIds, segmentIds, candidateIds] = await Promise.all([
        repo.hotelStarTierIds(db, sheet.supplierId),
        repo.pricedSegmentIds(db, sheetId),
        repo.candidateRuleIds(db, {
          category: CATEGORY[sheet.serviceType] ?? sheet.serviceType,
          supplierId: sheet.supplierId,
          from: sheet.periodFrom,
          to: sheet.periodTo,
        }),
      ]);
      const context: SheetContext = {
        supplierId: sheet.supplierId,
        starTierIds,
        seasonId: sheet.seasonId,
        // Bảng giá xe khớp theo vùng miền của NCC; các dịch vụ khác theo khu vực/quốc gia.
        regionId: sheet.serviceType === 'vehicle' ? sheet.vehicleRegionId : sheet.countryId,
        segmentIds,
      };
      const [rows, conditions] = await Promise.all([
        rules.findRulesByIds(db, candidateIds),
        rules.listConditions(db, candidateIds),
      ]);
      const candidates = rows.map((r) => toRuleDto(r, conditions));
      return {
        context: { ...context, periodFrom: sheet.periodFrom, periodTo: sheet.periodTo },
        rules: matchRulesForSheet(context, candidates),
      };
    },
  };
}

export type SheetRulesService = ReturnType<typeof createSheetRulesService>;
