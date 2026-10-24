import { describe, expect, it } from 'vitest';
import type { RuleDto } from './pricing-rules.schemas.js';
import { matchRulesForSheet, type SheetContext } from './rule-matching.js';

// KS Phố Cổ Hà Nội: 3 sao (id 1), mùa Cao điểm (id 2), Việt Nam (id 1), có giá Đông Á/Âu Mỹ/Nội địa (1, 2, 3).
const ctx: SheetContext = {
  supplierId: 3,
  starTierIds: [1],
  seasonId: 2,
  regionId: 1,
  segmentIds: [1, 2, 3],
};

let seq = 0;
const rule = (over: Partial<RuleDto> = {}): RuleDto => {
  seq += 1;
  return {
    id: seq,
    code: `QT-${String(seq).padStart(4, '0')}`,
    name: `Quy tắc ${seq}`,
    kind: 'SURCHARGE',
    serviceCategories: ['ACCOMMODATION'],
    supplierId: null,
    value: { mode: 'PERCENT', amount: 15 },
    focPolicy: null,
    minNights: null,
    conditions: [],
    validFrom: '2026-10-01',
    validTo: '2026-12-31',
    status: 'ACTIVE',
    documentRef: null,
    note: null,
    createdBy: 4,
    createdAt: '',
    updatedAt: '',
    ...over,
  };
};
const codes = (rules: RuleDto[]) => matchRulesForSheet(ctx, rules).map((m) => m.rule.code);

describe('matchRulesForSheet', () => {
  it('applies a rule without scope conditions to every priced segment', () => {
    const [m] = matchRulesForSheet(ctx, [rule()]);
    expect(m).toMatchObject({
      source: 'GENERAL',
      segmentIds: [1, 2, 3],
      pendingConditions: [],
      overridden: false,
    });
  });

  it('filters by star tier, season and region', () => {
    const fiveStar = rule({ conditions: [{ attribute: 'star_tier', operator: 'in', values: ['3'] }] });
    const threeFour = rule({ conditions: [{ attribute: 'star_tier', operator: 'in', values: ['1', '2'] }] });
    const lowSeason = rule({ conditions: [{ attribute: 'season', operator: 'in', values: ['1'] }] });
    const vietnam = rule({ conditions: [{ attribute: 'region', operator: 'in', values: ['1'] }] });
    expect(codes([fiveStar, threeFour, lowSeason, vietnam])).toEqual([threeFour.code, vietnam.code]);
  });

  it('skips a region rule when the supplier has no region', () => {
    const vietnam = rule({ conditions: [{ attribute: 'region', operator: 'in', values: ['1'] }] });
    expect(matchRulesForSheet({ ...ctx, regionId: null }, [vietnam])).toEqual([]);
  });

  it('keeps only priced segments and drops rules for segments without prices', () => {
    const dongA = rule({ conditions: [{ attribute: 'segment', operator: 'in', values: ['1', '9'] }] });
    const missing = rule({ conditions: [{ attribute: 'segment', operator: 'in', values: ['9'] }] });
    const result = matchRulesForSheet(ctx, [dongA, missing]);
    expect(result).toHaveLength(1);
    expect(result[0]?.segmentIds).toEqual([1]);
  });

  it('returns booking-time conditions as pending instead of filtering', () => {
    const weekend = rule({
      conditions: [
        { attribute: 'weekday', operator: 'in', values: ['5', '6'] },
        { attribute: 'group_size', operator: 'gte', value: 20 },
        { attribute: 'segment', operator: 'in', values: ['1'] },
      ],
    });
    expect(matchRulesForSheet(ctx, [weekend])[0]?.pendingConditions.map((c) => c.attribute)).toEqual([
      'weekday',
      'group_size',
    ]);
  });

  it('lists supplier rules first and marks fully covered general rules of the same kind', () => {
    const general = rule({ kind: 'DISCOUNT', value: { mode: 'PERCENT', amount: -5 } });
    const otherKind = rule({ kind: 'FOC', value: null, focPolicy: { paid: 15, free: 1 } });
    const own = rule({ kind: 'DISCOUNT', supplierId: 3, value: { mode: 'PERCENT', amount: -10 } });
    const result = matchRulesForSheet(ctx, [general, otherKind, own]);
    expect(result.map((m) => [m.rule.code, m.source, m.overridden])).toEqual([
      [own.code, 'SUPPLIER', false],
      [general.code, 'GENERAL', true],
      [otherKind.code, 'GENERAL', false],
    ]);
  });

  it('does not override when the supplier rule covers only some segments', () => {
    const general = rule({ kind: 'DISCOUNT', value: { mode: 'PERCENT', amount: -5 } });
    const own = rule({
      kind: 'DISCOUNT',
      supplierId: 3,
      value: { mode: 'PERCENT', amount: -10 },
      conditions: [{ attribute: 'segment', operator: 'in', values: ['1'] }],
    });
    expect(matchRulesForSheet(ctx, [general, own]).find((m) => m.source === 'GENERAL')?.overridden).toBe(
      false,
    );
  });
});
