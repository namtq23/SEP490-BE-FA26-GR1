/** Bỏ các key có giá trị undefined (PATCH chỉ cập nhật field được gửi). */
export function compact<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export const hasKeys = (obj: object) => Object.keys(obj).length > 0;

/** Bỏ các key chỉ phục vụ join khi tách một dòng truy vấn thành nhiều khối response. */
export function omit<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Omit<T, K> {
  const out = { ...obj };
  for (const key of keys) delete out[key];
  return out;
}
