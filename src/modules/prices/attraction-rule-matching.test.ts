import { describe, it, expect } from 'vitest';
import { matchAttractionRules } from './attraction-rule-matching.js';
import type { RuleDto } from '../pricing-rules/pricing-rules.schemas.js';
const context = { supplierId: 1, countryId: 1, seasonId: 5, overlappingSeasonIds: [5, 6] };
const rule = (over: Partial<RuleDto> = {}): RuleDto => ({
  id: 1,
  code: 'QT-1',
  name: 'Giá vé ngày lễ',
  kind: 'SURCHARGE',
  status: 'ACTIVE',
  serviceCategories: ['ATTRACTION'],
  supplierId: null,
  conditions: [],
  value: { mode: 'PERCENT', amount: 10 },
  focPolicy: null,
  minNights: null,
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  documentRef: null,
  note: null,
  createdBy: 1,
  createdAt: '',
  updatedAt: '',
  ...over,
});
describe('Quy tắc đối chiếu khi nhập vé', () => {
  it('chỉ lấy quy tắc đang dùng của cảnh điểm, chung hoặc đúng NCC', () => {
    expect(
      matchAttractionRules(context, [
        rule({ id: 1 }),
        rule({ id: 2, status: 'PAUSED' }),
        rule({ id: 3, serviceCategories: ['ACCOMMODATION'] }),
        rule({ id: 4, supplierId: 9 }),
        rule({ id: 5, supplierId: 1 }),
      ]).map((m) => m.rule.id),
    ).toEqual([5, 1]);
  });
  it('lọc theo mùa/khu vực, không áp hạng sao khách sạn', () => {
    const withCondition = (attribute: 'season' | 'region' | 'star_tier', values: string[]) =>
      rule({ conditions: [{ attribute, operator: 'in', values }] });
    expect(
      matchAttractionRules(context, [
        withCondition('season', ['6']),
        withCondition('region', ['2']),
        withCondition('star_tier', ['1']),
      ]),
    ).toEqual([]);
    expect(matchAttractionRules(context, [withCondition('season', ['5'])])).toHaveLength(1);
  });
  it('quanh năm giữ quy tắc của mùa giao thời hạn dưới dạng điều kiện', () => {
    const summer = rule({ conditions: [{ attribute: 'season', operator: 'in', values: ['6'] }] });
    const result = matchAttractionRules({ ...context, seasonId: null }, [summer]);
    expect(result).toHaveLength(1);
    expect(result[0]?.pendingConditions).toEqual(summer.conditions);
    expect(matchAttractionRules({ ...context, seasonId: null, overlappingSeasonIds: [7] }, [summer])).toEqual(
      [],
    );
  });
  it('không coi điều kiện thị trường/số khách/thứ trong tuần là đã thỏa', () => {
    const conditional = rule({
      conditions: [
        { attribute: 'segment', operator: 'in', values: ['1'] },
        { attribute: 'group_size', operator: 'gte', value: 20 },
        { attribute: 'weekday', operator: 'in', values: ['0'] },
      ],
    });
    const [match] = matchAttractionRules(context, [conditional]);
    expect(match?.segmentIds).toEqual([]);
    expect(match?.pendingConditions).toEqual(conditional.conditions);
  });
  it('lấy đúng loại dịch vụ khi khớp cho visa', () => {
    expect(
      matchAttractionRules({ ...context, category: 'VISA' }, [
        rule({ id: 1 }),
        rule({ id: 2, serviceCategories: ['VISA'] }),
      ]).map((m) => m.rule.id),
    ).toEqual([2]);
  });
});
