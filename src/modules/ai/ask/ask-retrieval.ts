import type { SearchHit } from '../knowledge.service.js';
import { capPerSupplier } from './ask-sources.js';

/** NCC của một đoạn: `supplierId`, hoặc `supplierIds` với tài liệu chung nhiều NCC. */
function suppliersOf(h: SearchHit): string[] {
  const m = (h.metadata ?? {}) as Record<string, unknown>;
  const many = Array.isArray(m.supplierIds) ? m.supplierIds.map(String) : [];
  return m.supplierId != null ? [String(m.supplierId), ...many] : many;
}

export interface RetrieveOptions {
  /** Tìm đoạn; `validOn` null = không lọc ngày (vẫn bỏ tài liệu hết hiệu lực nếu không hỏi cả bản cũ). */
  search: (validOn: string | null) => Promise<SearchHit[]>;
  date: string | null;
  supplierIds: number[];
  includeExpired: boolean;
  k: number;
}

/**
 * Tìm nguồn theo ngày sử dụng (spec BE-AQA §5 bước 4). NCC nào trong phạm vi không có đoạn hiệu lực đúng ngày đó
 * (vd điều kiện ghi theo mùa, mùa cuối năm chưa nhập) thì lấy đoạn của NCC đó ở khoảng hiệu lực khác, đánh dấu
 * `outside` để model nêu rõ khoảng hiệu lực thay vì báo "không có". Không có phạm vi NCC: chỉ tìm lại khi lọc
 * ngày không ra đoạn nào.
 */
export async function retrieve(o: RetrieveOptions): Promise<{ hits: SearchHit[]; outside: Set<number> }> {
  const dated = await o.search(o.date);
  const none = new Set<number>();
  if (!o.date || o.includeExpired) return { hits: capPerSupplier(dated, o.k), outside: none };
  const covered = new Set(dated.flatMap(suppliersOf));
  const missing = o.supplierIds.length
    ? o.supplierIds.some((id) => !covered.has(String(id)))
    : dated.length === 0;
  if (!missing) return { hits: capPerSupplier(dated, o.k), outside: none };

  // Xếp theo thứ hạng của lần tìm không lọc ngày: đoạn đúng ngày của NCC đã có, cộng đoạn khoảng khác của NCC thiếu.
  const inDate = new Set(dated.map((h) => h.id));
  const all = await o.search(null);
  const extra = all.filter(
    (h) => !inDate.has(h.id) && (!o.supplierIds.length || !suppliersOf(h).some((s) => covered.has(s))),
  );
  const keep = new Set([...inDate, ...extra.map((h) => h.id)]);
  const merged = [
    ...all.filter((h) => keep.has(h.id)),
    ...dated.filter((h) => !all.some((a) => a.id === h.id)),
  ];
  return { hits: capPerSupplier(merged, o.k), outside: new Set(extra.map((h) => h.id)) };
}
