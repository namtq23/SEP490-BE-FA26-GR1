import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/database.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import { partnerOwnerRepository } from '../partners/partner-owner.repository.js';
import { assertQuotationManager, assertQuotationVisible, isOwnOnlyViewer } from './quotation-access.js';

vi.mock('../partners/partner-owner.repository.js', () => ({
  partnerOwnerRepository: { ownerOfQuotation: vi.fn() },
}));

const db = {} as Executor;
/** Sale 1 đang phụ trách mã khách của báo giá; sale 2 là sale khác. */
const OWNER = 1;
const header = (status: string) => ({ id: 10, status });
const SELLER = { reviewer: false, ownOnly: true };
const visible = (status: string, actorId: number, who: { reviewer: boolean; ownOnly: boolean }) =>
  assertQuotationVisible(db, header(status), actorId, who.reviewer, who.ownOnly);

describe('assertQuotationVisible (theo sale phụ trách mã khách)', () => {
  beforeEach(() => vi.mocked(partnerOwnerRepository.ownerOfQuotation).mockResolvedValue(OWNER));

  it('Trưởng BP Thị trường thấy mọi bản đã gửi', async () => {
    for (const status of ['SENT', 'UNDER_REVIEW', 'CONFIRMED', 'CANCELLED'])
      await expect(visible(status, 3, { reviewer: true, ownOnly: false })).resolves.toBeUndefined();
  });

  it('Trưởng BP: nháp chỉ thấy khi đã gửi duyệt', async () => {
    const head = { reviewer: true, ownOnly: false };
    for (const status of ['DRAFT', 'READY']) await expect(visible(status, 3, head)).rejects.toThrow(NotFoundError);
    for (const approvalStatus of ['PENDING', 'APPROVED', 'REJECTED'])
      await expect(
        assertQuotationVisible(db, { ...header('DRAFT'), approvalStatus }, 3, true, false),
      ).resolves.toBeUndefined();
  });

  it('sale khác: 404 ở mọi trạng thái, kể cả bản đã chốt', async () => {
    for (const status of ['DRAFT', 'READY', 'SENT', 'CONFIRMED', 'CANCELLED'])
      await expect(visible(status, 2, SELLER)).rejects.toThrow(NotFoundError);
  });

  it('sale phụ trách mã khách thấy mọi trạng thái (kể cả báo giá do sale trước tạo)', async () => {
    for (const status of ['DRAFT', 'SENT', 'CONFIRMED'])
      await expect(visible(status, OWNER, SELLER)).resolves.toBeUndefined();
  });

  it('mã khách chưa phân công: không sale nào thấy', async () => {
    vi.mocked(partnerOwnerRepository.ownerOfQuotation).mockResolvedValue(null);
    await expect(visible('SENT', OWNER, SELLER)).rejects.toThrow(NotFoundError);
  });

  it('người chỉ xem khác (Quản lý, Tổng quản): thấy bản đã gửi, không thấy nháp', async () => {
    const manager = { reviewer: false, ownOnly: false };
    await expect(visible('SENT', 4, manager)).resolves.toBeUndefined();
    await expect(visible('DRAFT', 4, manager)).rejects.toThrow(NotFoundError);
  });
});

describe('assertQuotationManager', () => {
  it('chỉ sale đang phụ trách mã khách được thao tác', async () => {
    vi.mocked(partnerOwnerRepository.ownerOfQuotation).mockResolvedValue(OWNER);
    await expect(assertQuotationManager(db, { id: 10 }, OWNER)).resolves.toBeUndefined();
    await expect(assertQuotationManager(db, { id: 10 }, 2)).rejects.toThrow(ForbiddenError);
  });
});

describe('isOwnOnlyViewer', () => {
  it('chỉ áp cho người có quyền lập báo giá', () => {
    expect(isOwnOnlyViewer(new Set([Permission.QuotationManage, Permission.QuotationView]))).toBe(true);
    expect(isOwnOnlyViewer(new Set([Permission.QuotationView]))).toBe(false);
    expect(isOwnOnlyViewer(undefined)).toBe(false);
  });
});
