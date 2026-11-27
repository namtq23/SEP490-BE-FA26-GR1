import { describe, expect, it, vi } from 'vitest';
import type { SearchHit } from '../knowledge.service.js';
import { retrieve } from './ask-retrieval.js';

const hit = (id: number, supplierId: number): SearchHit => ({
  id,
  sourceType: 'SERVICE_CONDITION',
  sourceId: id,
  chunkNo: 0,
  title: `#${id}`,
  content: '',
  metadata: { supplierId },
  score: 0,
  cosine: 0,
});

describe('retrieve', () => {
  it('NCC trong phạm vi không có đoạn đúng ngày → lấy đoạn khoảng khác của NCC đó, đánh dấu outside', async () => {
    // Điểm tham quan (9) hiệu lực cả năm có đoạn đúng ngày; khách sạn (3) chỉ có điều kiện mùa khác.
    const search = vi.fn(async (validOn: string | null) =>
      validOn ? [hit(1, 9)] : [hit(5, 3), hit(1, 9), hit(6, 9), hit(7, 3)],
    );
    const res = await retrieve({
      search,
      date: '2027-12-24',
      supplierIds: [3, 9],
      includeExpired: false,
      k: 8,
    });
    expect(search.mock.calls).toEqual([['2027-12-24'], [null]]);
    expect(res.hits.map((h) => h.id)).toEqual([5, 1, 7]);
    expect([...res.outside]).toEqual([5, 7]);
  });

  it('mọi NCC đã có đoạn đúng ngày, không có ngày, hoặc hỏi cả bản cũ → không tìm lại', async () => {
    const search = vi.fn(async () => [hit(1, 3)]);
    await retrieve({ search, date: '2027-12-24', supplierIds: [3], includeExpired: false, k: 8 });
    await retrieve({ search, date: null, supplierIds: [], includeExpired: false, k: 8 });
    await retrieve({ search, date: '2027-12-24', supplierIds: [4], includeExpired: true, k: 8 });
    expect(search).toHaveBeenCalledTimes(3);
  });

  it('không phạm vi NCC: chỉ tìm lại khi lọc ngày không ra đoạn nào', async () => {
    const search = vi.fn(async (validOn: string | null) => (validOn ? [] : [hit(2, 4)]));
    const res = await retrieve({ search, date: '2027-12-24', supplierIds: [], includeExpired: false, k: 8 });
    expect(res.hits.map((h) => h.id)).toEqual([2]);
    expect([...res.outside]).toEqual([2]);
  });
});
