import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import type { DirectSheetRow, DirectSheetsRepository } from './direct-sheets.repository.js';
import { createDirectSheetsService, directSheetId, toDirectSheet } from './direct-sheets.service.js';

const row = (over: Partial<DirectSheetRow> = {}): DirectSheetRow => ({
  serviceType: 'visa',
  supplierId: 41,
  supplierName: 'Công ty Đón khách',
  supplierCode: 'NCC-VISA',
  supplierCountryId: 1,
  contractId: null,
  contractCode: null,
  seasonId: null,
  seasonName: null,
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  priceCount: 6,
  updatedAt: '2026-11-10T03:00:00.000Z',
  ...over,
});

describe('direct sheets', () => {
  it('id gộp ổn định theo NCC, hợp đồng, mùa và hiệu lực (0 = không có)', () => {
    expect(directSheetId(row())).toBe('direct:visa:41:0:0:2026-01-01:2026-12-31');
    expect(directSheetId(row({ serviceType: 'attraction', contractId: 7, seasonId: 3 }))).toBe(
      'direct:attraction:41:7:3:2026-01-01:2026-12-31',
    );
  });

  it('luôn Đã duyệt; hết hạn khi ngày kết thúc đã qua', () => {
    expect(toDirectSheet(row(), '2026-11-10')).toMatchObject({ status: 'APPROVED', origin: 'direct', priceCount: 6 });
    expect(toDirectSheet(row({ validTo: '2026-06-30' }), '2026-11-10').status).toBe('EXPIRED');
    expect(toDirectSheet(row({ validTo: '2026-11-10' }), '2026-11-10').status).toBe('APPROVED');
  });

  it('đếm giá thành số (cột count của Postgres có thể là chuỗi)', () => {
    expect(toDirectSheet(row({ priceCount: '4' as unknown as number })).priceCount).toBe(4);
  });

  it('lọc theo loại dịch vụ của bộ phận; null là thấy tất cả', async () => {
    const repo = {
      list: vi.fn().mockResolvedValue([row(), row({ serviceType: 'attraction', supplierId: 9 })]),
    } as unknown as DirectSheetsRepository;
    const service = createDirectSheetsService({ db: fakeDb, repo });
    await expect(service.list(null)).resolves.toHaveLength(2);
    await expect(service.list(['visa', 'vehicle'])).resolves.toMatchObject([{ serviceType: 'visa' }]);
    await expect(service.list(['hotel'])).resolves.toEqual([]);
  });

  it('marks direct sheet EXPIRED at 01:00 VN time when validTo was yesterday (#25)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-14T18:00:00Z')); // 2026-06-15 01:00 Asia/Ho_Chi_Minh
    try {
      expect(toDirectSheet(row({ validTo: '2026-06-14' })).status).toBe('EXPIRED');
    } finally {
      vi.useRealTimers();
    }
  });
});
