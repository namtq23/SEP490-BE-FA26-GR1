/**
 * Bữa ăn của dịch vụ trong ngày (UC-T03): 'B' sáng, 'L' trưa, 'D' tối.
 * Nhà hàng/suất ăn (DINING) đảm nhận bữa nào cũng được; khách sạn (ACCOMMODATION) chỉ có bữa sáng
 * ("ăn sáng gồm trong giá phòng"); loại khác hoặc yêu cầu chưa phân loại không có bữa.
 */
export const MEAL_CODES = ['B', 'L', 'D'] as const;
export type Meal = (typeof MEAL_CODES)[number];

/** Bữa mà loại dịch vụ này được phép có. */
export function allowedMeals(category: string | null | undefined): readonly Meal[] {
  if (category === 'DINING') return MEAL_CODES;
  if (category === 'ACCOMMODATION') return ['B'];
  return [];
}

/** Có bữa nào ngoài phạm vi cho phép của loại dịch vụ không (dùng để từ chối đầu vào sai). */
export function mealsAllowed(category: string | null | undefined, meals: readonly string[]): boolean {
  const allowed: readonly string[] = allowedMeals(category);
  return meals.every((m) => allowed.includes(m));
}

/** Bỏ trùng, giữ thứ tự sáng → trưa → tối, và chỉ giữ bữa loại dịch vụ được phép (đổi loại thì tự bỏ bữa không còn hợp lệ). */
export function normalizeMeals(category: string | null | undefined, meals: readonly string[]): Meal[] {
  const allowed = allowedMeals(category);
  return MEAL_CODES.filter((m) => meals.includes(m) && allowed.includes(m));
}
