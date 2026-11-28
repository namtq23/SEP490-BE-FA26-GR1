import { describe, expect, it } from 'vitest';
import type { SearchHit } from '../knowledge.service.js';
import { capPerSupplier } from './ask-sources.js';

const hit = (id: number, supplierId?: number): SearchHit => ({
  id,
  sourceType: 'SERVICE_CONDITION',
  sourceId: id,
  chunkNo: 0,
  title: `#${id}`,
  content: '',
  metadata: supplierId ? { supplierId } : {},
  score: 0,
  cosine: 0,
});

describe('capPerSupplier', () => {
  it('giữ thứ hạng, mỗi NCC tối đa perSupplier đoạn, tối đa k đoạn', () => {
    const hits = [hit(1, 4), hit(2, 4), hit(3, 4), hit(4, 3), hit(5), hit(6, 3)];
    expect(capPerSupplier(hits, 10, 2).map((h) => h.id)).toEqual([1, 2, 4, 5, 6]);
    expect(capPerSupplier(hits, 3, 2).map((h) => h.id)).toEqual([1, 2, 4]);
  });
});
