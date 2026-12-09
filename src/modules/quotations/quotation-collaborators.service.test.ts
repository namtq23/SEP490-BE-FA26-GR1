import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import type { AnyRoute } from '../../shared/http/route.js';
import { guardQuotationVisibility } from './quotation-access.js';
import type { QuotationCollaboratorsRepository } from './quotation-collaborators.repository.js';
import { partnerOwnerRepository } from '../partners/partner-owner.repository.js';
import { createQuotationCollaboratorsService } from './quotation-collaborators.service.js';
import type { QuotationItemsRepository } from './quotation-items.repository.js';
import { quotationsRepository, type QuotationsRepository } from './quotations.repository.js';

vi.mock('../partners/partner-owner.repository.js', () => ({
  partnerOwnerRepository: { ownerOfQuotation: vi.fn().mockResolvedValue(42) },
}));
vi.mock('./quotations.repository.js', () => ({ quotationsRepository: { findById: vi.fn() } }));

const header = { id: 10, quotationNumber: 'BG-1', createdBy: 42, status: 'DRAFT', deletedAt: null };

function setup() {
  const quotations = { findById: vi.fn().mockResolvedValue(header) } as unknown as QuotationsRepository;
  const collaborators = {
    list: vi.fn().mockResolvedValue([]),
    replace: vi.fn(),
    candidates: vi.fn().mockResolvedValue([
      { userId: 42, employeeCode: 'SALE-01', fullName: 'Chủ' },
      { userId: 7, employeeCode: 'SALE-02', fullName: 'B' },
      { userId: 8, employeeCode: 'SALE-03', fullName: 'C' },
    ]),
  } as unknown as QuotationCollaboratorsRepository;
  const tx = fakeTxRunner();
  const service = createQuotationCollaboratorsService({
    db: fakeDb,
    runInTx: tx.runInTx,
    quotations,
    items: {} as QuotationItemsRepository,
    collaborators,
  });
  return { service, collaborators, tx };
}

describe('quotation-collaborators.service (đã bỏ chia sẻ, specs/truong-bp-sale)', () => {
  it('sale không phụ trách mã khách không đổi được danh sách', async () => {
    const { service, collaborators } = setup();
    await expect(service.set(7, 10, [])).rejects.toMatchObject({ statusCode: 403 });
    expect(collaborators.replace).not.toHaveBeenCalled();
  });

  it('cấp quyền cùng sửa cho sale khác → 422', async () => {
    const { service, collaborators } = setup();
    await expect(service.set(42, 10, [7])).rejects.toMatchObject({ statusCode: 422 });
    expect(collaborators.replace).not.toHaveBeenCalled();
  });

  it('sale phụ trách thu hồi hết người cùng sửa cũ', async () => {
    const { service, collaborators, tx } = setup();
    await service.set(42, 10, []);
    expect(collaborators.replace).toHaveBeenCalledWith(expect.anything(), 'BG-1', [], 42);
    expect(tx.actors).toEqual([42]);
  });
});

describe('guardQuotationVisibility', () => {
  const handler = vi.fn().mockResolvedValue('ok');
  const route = (path: string) =>
    ({ method: 'get', path, summary: '', response: { status: 200 }, handler }) as AnyRoute;
  const call = (r: AnyRoute, userId: number) =>
    r.handler({ params: { id: 10 }, user: { id: userId } } as never);

  it('báo giá DRAFT/READY của người khác trả 404, kể cả endpoint con', async () => {
    const [detail, pricing] = guardQuotationVisibility(fakeDb, [
      route('/quotations/:id'),
      route('/quotations/:id/pricing'),
    ]);
    for (const status of ['DRAFT', 'READY']) {
      vi.mocked(quotationsRepository.findById).mockResolvedValue({ ...header, status } as never);
      await expect(call(detail!, 7)).rejects.toMatchObject({ statusCode: 404 });
      await expect(call(pricing!, 7)).rejects.toMatchObject({ statusCode: 404 });
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it('sale phụ trách mã khách xem được; người chỉ xem thấy bản đã gửi', async () => {
    const [detail] = guardQuotationVisibility(fakeDb, [route('/quotations/:id')]);
    vi.mocked(quotationsRepository.findById).mockResolvedValue(header as never);
    await expect(call(detail!, 42)).resolves.toBe('ok');
    vi.mocked(partnerOwnerRepository.ownerOfQuotation).mockResolvedValueOnce(42);
    await expect(call(detail!, 7)).rejects.toMatchObject({ statusCode: 404 });
    vi.mocked(quotationsRepository.findById).mockResolvedValue({ ...header, status: 'SENT' } as never);
    await expect(call(detail!, 7)).resolves.toBe('ok'); // user không có quyền lập báo giá (người chỉ xem)
  });

  it('không bọc route ngoài /quotations/:id', () => {
    const list = route('/quotations');
    expect(guardQuotationVisibility(fakeDb, [list])[0]).toBe(list);
  });
});
