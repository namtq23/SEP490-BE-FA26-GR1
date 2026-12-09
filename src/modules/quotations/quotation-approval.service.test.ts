import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/database.js';
import { BusinessRuleError, ForbiddenError } from '../../shared/errors/index.js';
import type { QuotationApprovalRepository } from './quotation-approval.repository.js';
import type { QuotationRepos } from './quotation-detail.js';

vi.mock('./quotation-detail.js', () => ({ loadQuotationDetail: vi.fn(async () => ({ id: 10 })) }));
const { createQuotationApprovalService } = await import('./quotation-approval.service.js');
const { withApprovalBlocker } = await import('./quotation-send-check.service.js');

const SALE = 2;
const MANAGER = 7;
const OTHER_MANAGER = 8;

function setup(approvalStatus: string, opts: { sent?: boolean; blockers?: string[] } = {}) {
  const row = {
    id: 10,
    approvalStatus,
    createdBy: SALE,
    sentAt: opts.sent ? new Date() : null,
    status: 'DRAFT',
    quotationNumber: 'BG-1',
    versionNumber: 1,
  };
  const approvals = {
    lock: vi.fn(async () => row),
    setStatus: vi.fn(),
    log: vi.fn(async () => 99),
    list: vi.fn(async () => []),
    listApproverIds: vi.fn(async () => [MANAGER, OTHER_MANAGER]),
    markSending: vi.fn(),
  } as unknown as QuotationApprovalRepository;
  const sendCheck = {
    check: vi.fn(async () => ({
      quotationId: 10,
      canSend: !opts.blockers?.length,
      blockers: (opts.blockers ?? []).map((code) => ({ code, message: `Lỗi ${code}` })),
      warnings: [],
      passes: [],
    })),
  };
  const notify = vi.fn();
  const db = {} as Executor;
  const service = createQuotationApprovalService({
    db,
    runInTx: ((_: number, fn: (trx: Executor) => unknown) => fn(db)) as never,
    ...({ quotations: { findById: vi.fn(async () => row) }, items: {} } as unknown as QuotationRepos),
    approvals,
    sendCheck,
    notify,
    // Sale phụ trách mã khách = SALE (người tạo) trong các test này.
    ownerOf: async () => SALE,
  });
  return { service, approvals, sendCheck, notify };
}

describe('quotation approval (gửi duyệt / duyệt / trả về)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creator submits a clean quotation → PENDING, logs SUBMIT and notifies every approver', async () => {
    const { service, approvals, notify } = setup('NONE');
    await service.submit(SALE, 10);
    expect(approvals.setStatus).toHaveBeenCalledWith(expect.anything(), 10, 'PENDING');
    expect(approvals.log).toHaveBeenCalledWith(expect.anything(), 10, 'SUBMIT', SALE, undefined);
    const rows = notify.mock.calls[0]![1];
    expect(rows.map((r: { recipientId: number }) => r.recipientId)).toEqual([MANAGER, OTHER_MANAGER]);
    expect(rows[0]).toMatchObject({ kind: 'quotation_approval_requested', link: '/quotations/10' });
  });

  it('can resubmit after being rejected', async () => {
    const { service, approvals } = setup('REJECTED');
    await service.submit(SALE, 10);
    expect(approvals.setStatus).toHaveBeenCalledWith(expect.anything(), 10, 'PENDING');
  });

  it('refuses to submit while the pre-send check still has blockers', async () => {
    const { service, approvals } = setup('NONE', { blockers: ['UNPRICED_ITEM'] });
    await expect(service.submit(SALE, 10)).rejects.toThrow(/Lỗi UNPRICED_ITEM/);
    expect(approvals.setStatus).not.toHaveBeenCalled();
  });

  it('only the creator submits or withdraws', async () => {
    await expect(setup('NONE').service.submit(MANAGER, 10)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setup('PENDING').service.withdraw(MANAGER, 10)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('withdraw puts a pending quotation back to NONE', async () => {
    const { service, approvals } = setup('PENDING');
    await service.withdraw(SALE, 10);
    expect(approvals.setStatus).toHaveBeenCalledWith(expect.anything(), 10, 'NONE');
  });

  it('manager approves a pending quotation and the creator is notified', async () => {
    const { service, approvals, notify } = setup('PENDING');
    await service.approve(MANAGER, 10, 'OK');
    expect(approvals.setStatus).toHaveBeenCalledWith(expect.anything(), 10, 'APPROVED');
    expect(approvals.log).toHaveBeenCalledWith(expect.anything(), 10, 'APPROVE', MANAGER, 'OK');
    expect(notify.mock.calls[0]![1]).toEqual([
      expect.objectContaining({
        recipientId: SALE,
        kind: 'quotation_approved',
        dedupeKey: 'quotation_approved:10:99',
      }),
    ]);
  });

  it('reject stores the reason and tells the creator', async () => {
    const { service, approvals, notify } = setup('PENDING');
    await service.reject(MANAGER, 10, 'Giá xe cao');
    expect(approvals.setStatus).toHaveBeenCalledWith(expect.anything(), 10, 'REJECTED');
    expect(notify.mock.calls[0]![1][0].title).toContain('Giá xe cao');
  });

  it('nobody approves their own quotation', async () => {
    await expect(setup('PENDING').service.approve(SALE, 10)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('approve / reject only from PENDING; sent quotations are out of the flow', async () => {
    await expect(setup('NONE').service.approve(MANAGER, 10)).rejects.toBeInstanceOf(BusinessRuleError);
    await expect(setup('APPROVED').service.reject(MANAGER, 10, 'x')).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
    await expect(setup('PENDING', { sent: true }).service.approve(MANAGER, 10)).rejects.toThrow(/đã gửi/);
  });
});

describe('withApprovalBlocker (send-check)', () => {
  const clean = { quotationId: 1, canSend: true, blockers: [], warnings: [], passes: [] };

  it('adds APPROVAL_REQUIRED for a seller without send_direct until approved', () => {
    for (const status of ['NONE', 'PENDING', 'REJECTED']) {
      const r = withApprovalBlocker(clean, status, false);
      expect(r.canSend).toBe(false);
      expect(r.blockers.map((b) => b.code)).toEqual(['APPROVAL_REQUIRED']);
    }
    expect(withApprovalBlocker(clean, 'APPROVED', false)).toBe(clean);
  });

  it('never blocks a seller who may send directly', () => {
    expect(withApprovalBlocker(clean, 'NONE', true)).toBe(clean);
  });
});
