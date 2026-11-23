import type { Executor } from '../../db/database.js';
import { findContractsOf, findLastActivity } from './supplier-activity.repository.js';
import { findScaleFacets } from './supplier-scale.repository.js';
import { buildScales } from './supplier-scale.js';

/** Truy vấn phụ cho các cột danh sách NCC (thay được trong test). */
export const defaultListExtras = {
  scaleFacets: findScaleFacets,
  contractsOf: findContractsOf,
  lastActivity: findLastActivity,
};
export type ListExtras = typeof defaultListExtras;

type ContractRow = Awaited<ReturnType<typeof findContractsOf>>[number];

const toIso = (v: Date | string | null | undefined) =>
  v == null ? null : v instanceof Date ? v.toISOString() : new Date(v).toISOString();

/**
 * Gắn cột "Hạng / quy mô" (`scale`), HĐ của NCC (`contracts` — FE chọn HĐ hiện hành / trạng thái HĐ)
 * và "Cập nhật" (`lastActivityAt`) vào các dòng của một trang danh sách. 3 truy vấn cho cả trang.
 */
export async function withListExtras<T extends { id: number }>(
  db: Executor,
  rows: T[],
  extras: ListExtras = defaultListExtras,
) {
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];
  const [facets, contracts, activity] = await Promise.all([
    extras.scaleFacets(db, ids),
    extras.contractsOf(db, ids),
    extras.lastActivity(db, ids),
  ]);
  const scales = buildScales(ids, facets);
  const contractsBy = new Map<number, ContractRow[]>();
  for (const c of contracts) {
    const list = contractsBy.get(Number(c.supplierId)) ?? [];
    list.push({ ...c, daysToExpiry: Number(c.daysToExpiry) });
    contractsBy.set(Number(c.supplierId), list);
  }
  const activityBy = new Map(activity.map((a) => [Number(a.supplierId), toIso(a.lastActivityAt)]));
  return rows.map((r) => ({
    ...r,
    scale: scales.get(r.id),
    contracts: contractsBy.get(r.id) ?? [],
    lastActivityAt: activityBy.get(r.id) ?? null,
  }));
}
