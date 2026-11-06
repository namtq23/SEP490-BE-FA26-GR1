import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { sheetRulesRepository } from '../pricing-rules/sheet-rules.repository.js';
import { pricingRulesRepository } from '../pricing-rules/pricing-rules.repository.js';
import { toRuleDto } from '../pricing-rules/pricing-rules.service.js';
import { attractionPricesRepository as repo } from './attraction-prices.repository.js';
import { validateAttractionContext, type AttractionPriceContext } from './attraction-price-context.js';
import { matchAttractionRules } from './attraction-rule-matching.js';

export async function attractionPriceRules(
  db: Executor,
  input: AttractionPriceContext,
  category: 'ATTRACTION' | 'VISA' = 'ATTRACTION',
) {
  const supplier = await repo.supplier(db, input.supplierId);
  if (supplier?.serviceCategory !== category)
    throw new BusinessRuleError(
      category === 'VISA' ? 'NCC không thuộc loại visa.' : 'NCC không thuộc loại cảnh điểm.',
    );
  await validateAttractionContext(db, input);
  const [ids, seasons] = await Promise.all([
    sheetRulesRepository.candidateRuleIds(db, {
      supplierId: input.supplierId,
      category,
      from: input.validFrom,
      to: input.validTo,
    }),
    repo.overlappingSeasons(db, input.validFrom, input.validTo),
  ]);
  const [rows, conditions] = await Promise.all([
    pricingRulesRepository.findRulesByIds(db, ids),
    pricingRulesRepository.listConditions(db, ids),
  ]);
  return {
    context: {
      supplierId: input.supplierId,
      starTierIds: [],
      regionId: supplier.countryId,
      seasonId: input.seasonId ?? null,
      segmentIds: [],
      periodFrom: input.validFrom,
      periodTo: input.validTo,
    },
    rules: matchAttractionRules(
      {
        supplierId: input.supplierId,
        countryId: supplier.countryId,
        seasonId: input.seasonId ?? null,
        overlappingSeasonIds: seasons.map((s) => s.id),
        category,
      },
      rows.map((r) => toRuleDto(r, conditions)),
    ),
  };
}
