import { describe, expect, it } from 'vitest';
import { allowedMeals, mealsAllowed, normalizeMeals } from './tour-meals.js';

describe('tour-meals (UC-T03)', () => {
  it('nhà hàng được cả ba bữa, khách sạn chỉ bữa sáng, loại khác không có bữa', () => {
    expect(allowedMeals('DINING')).toEqual(['B', 'L', 'D']);
    expect(allowedMeals('ACCOMMODATION')).toEqual(['B']);
    for (const c of ['TRANSPORT', 'VISA', 'ATTRACTION', null, undefined]) expect(allowedMeals(c)).toEqual([]);
  });

  it('mealsAllowed từ chối bữa ngoài phạm vi của loại dịch vụ', () => {
    expect(mealsAllowed('DINING', ['B', 'L', 'D'])).toBe(true);
    expect(mealsAllowed('ACCOMMODATION', ['B'])).toBe(true);
    expect(mealsAllowed('ACCOMMODATION', ['B', 'L'])).toBe(false);
    expect(mealsAllowed('ATTRACTION', ['D'])).toBe(false);
    expect(mealsAllowed(null, ['B'])).toBe(false);
    expect(mealsAllowed('ATTRACTION', [])).toBe(true);
  });

  it('normalizeMeals bỏ trùng, xếp sáng → trưa → tối và bỏ bữa không còn hợp lệ', () => {
    expect(normalizeMeals('DINING', ['D', 'B', 'D'])).toEqual(['B', 'D']);
    expect(normalizeMeals('ACCOMMODATION', ['D', 'B', 'L'])).toEqual(['B']);
    expect(normalizeMeals('TRANSPORT', ['B'])).toEqual([]);
    expect(normalizeMeals('DINING', [])).toEqual([]);
    expect(normalizeMeals('DINING', ['X'])).toEqual([]);
  });
});
