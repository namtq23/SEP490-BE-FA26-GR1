import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import type { AnyRoute } from '../../shared/http/route.js';
import { guardQuotationVisibility } from './quotation-access.js';
import type { QuotationCollaboratorsRepository } from './quotation-collaborators.repository.js';
import { quotationCollaboratorsRepository } from './quotation-collaborators.repository.js';
import { createQuotationCollaboratorsService } from './quotation-collaborators.service.js';
import type { QuotationItemsRepository } from './quotation-items.repository.js';
import { quotationsRepository, type QuotationsRepository } from './quotations.repository.js';

vi.mock('./quotation-collaborators.repository.js', () => ({
  quotationCollaboratorsRepository: { isCollaborator: vi.fn().mockResolvedValue(false) },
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

describe('quotation-collaborators.service', () => {
  it('chỉ người tạo được cấp quyền', async () => {
    const { service, collaborators } = setup();
    await expect(service.set(7, 10, [8])).rejects.toMatchObject({ statusCode: 403 });
    expect(collaborators.replace).not.toHaveBeenCalled();
  });

  it('thay danh sách theo mã báo giá, bỏ trùng và bỏ chính người tạo', async () => {
    const { service, collaborators, tx } = setup();
    await service.set(42, 10, [7, 7, 42, 8]);
    expect(collaborators.replace).toHaveBeenCalledWith(expect.anything(), 'BG-1', [7, 8], 42);
    expect(tx.actors).toEqual([42]);
  });

  it('từ chối người không có quyền quản lý báo giá', async () => {
    const { service, collaborators } = setup();
    await expect(service.set(42, 10, [7, 99])).rejects.toMatchObject({ statusCode: 422 });
    expect(collaborators.replace).not.toHaveBeenCalled();
  });

  it('danh sách ứng viên không gồm người gọi', async () => {
    const { service } = setup();
    expect((await service.candidates(42)).map((u) => u.userId)).toEqual([7, 8]);
  });
});

describe('guardQuotationVisibility', () => {
  const handler = vi.fn().mockResolvedValue('ok');
  const route = (path: string) => ({ method: 'get', path, summary: '', response: { status: 200 }, handler }) as AnyRoute;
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

  it('người tạo, người được cấp, và bản đã gửi thì xem được', async () => {
    const [detail] = guardQuotationVisibility(fakeDb, [route('/quotations/:id')]);
    vi.mocked(quotationsRepository.findById).mockResolvedValue(header as never);
    await expect(call(detail!, 42)).resolves.toBe('ok');
    vi.mocked(quotationCollaboratorsRepository.isCollaborator).mockResolvedValueOnce(true);
    await expect(call(detail!, 7)).resolves.toBe('ok');
    vi.mocked(quotationsRepository.findById).mockResolvedValue({ ...header, status: 'SENT' } as never);
    await expect(call(detail!, 7)).resolves.toBe('ok');
  });

  it('không bọc route ngoài /quotations/:id', () => {
    const list = route('/quotations');
    expect(guardQuotationVisibility(fakeDb, [list])[0]).toBe(list);
  });
});
