import { describe, expect, it } from 'vitest';
import {
  allConditionsMatch,
  conditionMatches,
  type RuleCondition,
  type RuleFacts,
} from './rule-conditions.js';

const facts: RuleFacts = {
  starTierIds: [2],
  segmentId: 1,
  seasonId: 5,
  regionId: 1,
  weekday: 6,
  groupSize: 21,
  nights: 3,
  daysBefore: 71,
  eventCodes: ['noel'],
};
const inList = (attribute: RuleCondition['attribute'], values: string[]): RuleCondition => ({
  attribute,
  operator: 'in',
  values,
});

describe('conditionMatches', () => {
  it.each([
    ['star_tier', ['2', '3'], true],
    ['star_tier', ['1'], false],
    ['segment', ['1'], true],
    ['season', ['4'], false],
    ['region', ['1'], true],
    ['weekday', ['0', '6'], true],
    ['weekday', ['5'], false],
    ['event', ['tet', 'noel'], true],
    ['event', ['tet'], false],
  ] as const)('%s in %j → %s', (attribute, values, expected) => {
    expect(conditionMatches(inList(attribute, [...values]), facts)).toBe(expected);
  });

  it('compares numbers with gte / lte / between', () => {
    expect(conditionMatches({ attribute: 'group_size', operator: 'gte', value: 20 }, facts)).toBe(true);
    expect(conditionMatches({ attribute: 'nights', operator: 'lte', value: 2 }, facts)).toBe(false);
    expect(
      conditionMatches({ attribute: 'days_before', operator: 'between', value: 60, max: 90 }, facts),
    ).toBe(true);
    expect(
      conditionMatches({ attribute: 'days_before', operator: 'between', value: 0, max: 30 }, facts),
    ).toBe(false);
  });

  it('returns undefined for facts the context does not know, false for known-missing ids', () => {
    expect(conditionMatches(inList('weekday', ['6']), { seasonId: 1 })).toBeUndefined();
    expect(conditionMatches(inList('region', ['1']), { regionId: null })).toBe(false);
    expect(conditionMatches(inList('season', ['5']), { seasonId: null })).toBe(false);
  });

  it('allConditionsMatch treats unknown facts as not matching', () => {
    const conditions = [inList('segment', ['1']), inList('weekday', ['6'])];
    expect(allConditionsMatch(conditions, facts)).toBe(true);
    expect(allConditionsMatch(conditions, { segmentId: 1 })).toBe(false);
    expect(allConditionsMatch([], {})).toBe(true);
  });
});
