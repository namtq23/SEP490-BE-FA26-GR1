import { describe, expect, it } from 'vitest';
import { insertionOrder, isDayPermutation, removalOrder } from './tour-day-order.js';

describe('day order', () => {
  it('accepts only a full permutation of the tour days', () => {
    expect(isDayPermutation([1, 5, 3, 4, 2], 5)).toBe(true);
    expect(isDayPermutation([1, 2, 2], 3)).toBe(false);
    expect(isDayPermutation([1, 2], 3)).toBe(false);
    expect(isDayPermutation([0, 1, 2], 3)).toBe(false);
    expect(isDayPermutation([1, 2, 4], 3)).toBe(false);
  });
  it('moves the new blank day into the insert position', () => {
    expect(insertionOrder(3, 2)).toEqual([1, 4, 2, 3]);
    expect(insertionOrder(3, 1)).toEqual([4, 1, 2, 3]);
    expect(insertionOrder(3, 4)).toEqual([1, 2, 3, 4]);
  });
  it('moves the removed day to the end so later days shift up', () => {
    expect(removalOrder(5, 2)).toEqual([1, 3, 4, 5, 2]);
    expect(removalOrder(3, 3)).toEqual([1, 2, 3]);
    expect(removalOrder(3, 1)).toEqual([2, 3, 1]);
  });
});
