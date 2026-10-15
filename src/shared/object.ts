/** Bỏ các key có giá trị undefined (PATCH chỉ cập nhật field được gửi). */
export function compact<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export const hasKeys = (obj: object) => Object.keys(obj).length > 0;
