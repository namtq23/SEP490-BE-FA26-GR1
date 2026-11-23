import { describe, expect, it } from 'vitest';
import { PriceRepositoryQuerySchema } from './prices.schemas.js';

describe('PriceRepositoryQuerySchema.starTierIds', () => {
  const parse = (starTierIds?: string) =>
    PriceRepositoryQuerySchema.parse({ page: 1, pageSize: 20, starTierIds });

  it('parses a CSV list into deduplicated numbers', () => {
    expect(parse('1,2').starTierIds).toEqual([1, 2]);
    expect(parse('2,2,3').starTierIds).toEqual([2, 3]);
  });
  it('accepts a single id', () => {
    expect(parse('5').starTierIds).toEqual([5]);
  });
  it('is optional', () => {
    expect(parse(undefined).starTierIds).toBeUndefined();
  });
  it('rejects a non-CSV value', () => {
    expect(() => parse('abc')).toThrow();
    expect(() => parse('1,')).toThrow();
    expect(() => parse('1, 2')).toThrow();
  });
});
