import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/database.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import { assertQuotationVisible, isOwnOnlyViewer } from './quotation-access.js';
import { quotationCollaboratorsRepository } from './quotation-collaborators.repository.js';

vi.mock('./quotation-collaborators.repository.js', () => ({
  quotationCollaboratorsRepository: { isCollaborator: vi.fn() },
}));

const db = {} as Executor;
const header = (status: string, approvalStatus = 'NONE') => ({
  id: 10,
  quotationNumber: 'BG-1',
  createdBy: 1,
  status,
  approvalStatus,
});

describe('assertQuotationVisible', () => {
  beforeEach(() => vi.mocked(quotationCollaboratorsRepository.isCollaborator).mockResolvedValue(false));

  it('seller khác: 404 kể cả khi báo giá đã gửi / đã chốt', async () => {
    for (const status of ['DRAFT', 'SENT', 'CONFIRMED', 'CANCELLED'])
      await expect(assertQuotationVisible(db, header(status), 2, false, true)).rejects.toThrow(NotFoundError);
  });

  it('seller: người tạo và người được cấp thấy mọi trạng thái', async () => {
    await expect(assertQuotationVisible(db, header('CONFIRMED'), 1, false, true)).resolves.toBeUndefined();
    vi.mocked(quotationCollaboratorsRepository.isCollaborator).mockResolvedValue(true);
    await expect(assertQuotationVisible(db, header('CONFIRMED'), 2, false, true)).resolves.toBeUndefined();
  });

  it('người chỉ xem (Tổng quản/Quản lý): thấy bản đã gửi, không thấy nháp', async () => {
    await expect(assertQuotationVisible(db, header('CONFIRMED'), 3)).resolves.toBeUndefined();
    await expect(assertQuotationVisible(db, header('DRAFT'), 3)).rejects.toThrow(NotFoundError);
  });

  it('người duyệt thấy nháp đã gửi duyệt', async () => {
    await expect(assertQuotationVisible(db, header('DRAFT', 'PENDING'), 3, true)).resolves.toBeUndefined();
  });
});

describe('isOwnOnlyViewer', () => {
  it('chỉ áp cho người có quyền lập báo giá', () => {
    expect(isOwnOnlyViewer(new Set([Permission.QuotationManage, Permission.QuotationView]))).toBe(true);
    expect(isOwnOnlyViewer(new Set([Permission.QuotationView]))).toBe(false);
    expect(isOwnOnlyViewer(undefined)).toBe(false);
  });
});
