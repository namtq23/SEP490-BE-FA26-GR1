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
const header = (status: string) => ({ id: 10, quotationNumber: 'BG-1', createdBy: 1, status });
const SELLER = { reviewer: false, ownOnly: true };
const visible = (status: string, actorId: number, who: { reviewer: boolean; ownOnly: boolean }) =>
  assertQuotationVisible(db, header(status), actorId, who.reviewer, who.ownOnly);

describe('assertQuotationVisible', () => {
  beforeEach(() => vi.mocked(quotationCollaboratorsRepository.isCollaborator).mockResolvedValue(false));

  it('Trưởng BP Thị trường thấy mọi bản đã gửi, kể cả khi cũng có quyền lập báo giá', async () => {
    for (const status of ['SENT', 'UNDER_REVIEW', 'CONFIRMED', 'CANCELLED'])
      await expect(visible(status, 3, { reviewer: true, ownOnly: true })).resolves.toBeUndefined();
  });

  it('Trưởng BP Thị trường: nháp của seller khác chỉ thấy khi đã gửi duyệt', async () => {
    const director = { reviewer: true, ownOnly: false };
    for (const status of ['DRAFT', 'READY'])
      await expect(visible(status, 3, director)).rejects.toThrow(NotFoundError);
    for (const approvalStatus of ['PENDING', 'APPROVED', 'REJECTED'])
      await expect(
        assertQuotationVisible(db, { ...header('DRAFT'), approvalStatus }, 3, true, false),
      ).resolves.toBeUndefined();
    // Nháp của chính Trưởng BP Thị trường vẫn thấy.
    await expect(visible('DRAFT', 1, director)).resolves.toBeUndefined();
  });

  it('báo giá đã chốt: seller nào cũng xem được', async () => {
    await expect(visible('CONFIRMED', 2, SELLER)).resolves.toBeUndefined();
  });

  it('seller khác: 404 với nháp, bản đã gửi, bản đã huỷ của người khác', async () => {
    for (const status of ['DRAFT', 'READY', 'SENT', 'CANCELLED'])
      await expect(visible(status, 2, SELLER)).rejects.toThrow(NotFoundError);
  });

  it('người tạo và người được cấp thấy mọi trạng thái', async () => {
    await expect(visible('DRAFT', 1, SELLER)).resolves.toBeUndefined();
    vi.mocked(quotationCollaboratorsRepository.isCollaborator).mockResolvedValue(true);
    await expect(visible('DRAFT', 2, SELLER)).resolves.toBeUndefined();
    await expect(visible('SENT', 2, SELLER)).resolves.toBeUndefined();
  });

  it('người chỉ xem khác (Quản lý): thấy bản đã gửi, không thấy nháp', async () => {
    const manager = { reviewer: false, ownOnly: false };
    await expect(visible('SENT', 4, manager)).resolves.toBeUndefined();
    await expect(visible('DRAFT', 4, manager)).rejects.toThrow(NotFoundError);
  });
});

describe('isOwnOnlyViewer', () => {
  it('chỉ áp cho người có quyền lập báo giá', () => {
    expect(isOwnOnlyViewer(new Set([Permission.QuotationManage, Permission.QuotationView]))).toBe(true);
    expect(isOwnOnlyViewer(new Set([Permission.QuotationView]))).toBe(false);
    expect(isOwnOnlyViewer(undefined)).toBe(false);
  });
});
