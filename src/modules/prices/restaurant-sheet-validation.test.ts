import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import type { PriceSheetsRepository } from './price-sheets.repository.js';
import { validateRestaurantPatches } from './restaurant-sheet-validation.js';

const sheet = { id: 1, supplierId: 3 };

function repoWith(items: number[], cells: Record<string, unknown>[] = []) {
  return {
    listServiceItems: vi.fn().mockResolvedValue(items.map((id) => ({ id, name: `Set ${id}` }))),
    listCells: vi.fn().mockResolvedValue(cells),
  } as unknown as PriceSheetsRepository;
}

const run = (patches: Record<string, unknown>[], repo: PriceSheetsRepository, complete = false) =>
  validateRestaurantPatches(fakeDb, sheet, patches as never, repo, complete);

describe('validateRestaurantPatches', () => {
  it('nhận patch suất ăn không có phân khúc', async () => {
    await expect(run([{ serviceItemId: 10, offerPrice: 15 }], repoWith([10, 11]))).resolves.toBeUndefined();
  });

  it('từ chối suất ăn của NCC khác', async () => {
    await expect(run([{ serviceItemId: 99, offerPrice: 15 }], repoWith([10]))).rejects.toThrow(
      /không thuộc nhà cung cấp/,
    );
  });

  it('từ chối patch còn mang phân khúc thị trường', async () => {
    await expect(
      run([{ serviceItemId: 10, marketSegmentId: 1, offerPrice: 15 }], repoWith([10])),
    ).rejects.toThrow(/không chia phân khúc/);
  });

  it('từ chối trùng suất ăn trong cùng lần nhập', async () => {
    await expect(
      run(
        [
          { serviceItemId: 10, offerPrice: 10 },
          { serviceItemId: 10, offerPrice: 15 },
        ],
        repoWith([10]),
      ),
    ).rejects.toThrow(/Trùng suất ăn/);
  });

  it('từ chối giá <= 0', async () => {
    await expect(run([{ serviceItemId: 10, offerPrice: 0 }], repoWith([10]))).rejects.toThrow(/lớn hơn 0/);
  });

  it('từ chối phụ thu phòng đơn / loại xe', async () => {
    await expect(
      run([{ serviceItemId: 10, offerPrice: 15, singleSupplement: 5 }], repoWith([10])),
    ).rejects.toThrow(/không có phụ thu/);
  });

  it('FOC phải đủ cặp', async () => {
    await expect(
      run([{ serviceItemId: 10, offerPrice: 15, focPaidQuantity: 10 }], repoWith([10])),
    ).rejects.toThrow(/FOC/);
  });

  it('complete: thiếu suất ăn thì chặn', async () => {
    const repo = repoWith([10, 11], [{ serviceItemId: 10, offerPrice: 15, marketSegmentId: null }]);
    await expect(run([{ serviceItemId: 10 }], repo, true)).rejects.toThrow(/chưa đủ giá cho mọi suất ăn/);
  });

  it('complete: đủ mọi suất ăn và đều có giá thì qua', async () => {
    const cells = [
      { serviceItemId: 10, offerPrice: 10, commonPrice: null, marketSegmentId: null },
      { serviceItemId: 11, offerPrice: 15, commonPrice: null, marketSegmentId: null },
    ];
    const repo = repoWith([10, 11], cells);
    await expect(run([{ serviceItemId: 10 }, { serviceItemId: 11 }], repo, true)).resolves.toBeUndefined();
  });

  it('complete: ô chưa có giá thì chặn', async () => {
    const cells = [{ serviceItemId: 10, offerPrice: null, commonPrice: null, marketSegmentId: null }];
    const repo = repoWith([10], cells);
    await expect(run([{ serviceItemId: 10 }], repo, true)).rejects.toThrow(/còn suất ăn chưa có giá/);
  });
});
