import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { QuotationPricingService } from '../quotations/quotation-pricing.service.js';
import { notificationsRepository as repo } from './notifications.repository.js';
import { createNotificationsService } from './notifications.service.js';

vi.mock('../group-operations/group-status.repository.js', () => ({
  groupStatusRepository: { sync: vi.fn() },
}));
vi.mock('./notifications.repository.js', () => ({
  notificationsRepository: {
    insertScanned: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue({ total: '0' }),
    find: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    sentQuotationsExpiringSoon: vi.fn().mockResolvedValue([]),
    draftQuotations: vi.fn().mockResolvedValue([]),
    draftItemsWithExpiringSupplierPrice: vi.fn().mockResolvedValue([]),
    confirmedOrCancelled: vi.fn().mockResolvedValue([]),
    endedWithoutFeedback: vi.fn().mockResolvedValue([]),
    groupsWithPendingVisa: vi.fn().mockResolvedValue([]),
  },
}));

const fakePricing = { get: vi.fn() } as unknown as QuotationPricingService;

const setup = () => {
  const tx = fakeTxRunner();
  return { s: createNotificationsService({ db: fakeDb, runInTx: tx.runInTx, pricing: fakePricing }), tx };
};

describe('notifications.service (UC-Q07)', () => {
  it('scans sent quotations nearing expiry and inserts a dedupe-keyed notification', async () => {
    vi.mocked(repo.sentQuotationsExpiringSoon).mockResolvedValueOnce([
      { id: 1, quotationNumber: 'BG-1', versionNumber: 1, validUntil: '2026-11-25' },
    ]);
    const { s } = setup();
    await s.list(7, { page: 1, pageSize: 20 });
    expect(repo.insertScanned).toHaveBeenCalledWith(
      fakeDb,
      expect.arrayContaining([
        expect.objectContaining({
          recipientId: 7,
          kind: 'quotation_expiring',
          dedupeKey: 'quotation_expiring:1:2026-11-25',
        }),
      ]),
    );
  });

  it('flags a draft quotation with rule drift surfaced by the pricing service', async () => {
    vi.mocked(repo.draftQuotations).mockResolvedValueOnce([
      { id: 2, quotationNumber: 'BG-2', versionNumber: 1 },
    ]);
    vi.mocked(fakePricing.get).mockResolvedValueOnce({ drift: [{ itemId: 5 }] } as never);
    const { s } = setup();
    await s.list(7, { page: 1, pageSize: 20 });
    expect(repo.insertScanned).toHaveBeenCalledWith(
      fakeDb,
      expect.arrayContaining([
        expect.objectContaining({ kind: 'quotation_rule_drift', dedupeKey: 'quotation_rule_drift:2' }),
      ]),
    );
  });

  it('does not flag a draft quotation with no drift', async () => {
    vi.mocked(repo.draftQuotations).mockResolvedValueOnce([
      { id: 3, quotationNumber: 'BG-3', versionNumber: 1 },
    ]);
    vi.mocked(fakePricing.get).mockResolvedValueOnce({ drift: [] } as never);
    const { s } = setup();
    await s.list(7, { page: 1, pageSize: 20 });
    expect(repo.insertScanned).toHaveBeenCalledWith(fakeDb, []);
  });

  it("is 404 when marking read a notification that is not the caller's own", async () => {
    vi.mocked(repo.find).mockResolvedValueOnce({ id: 9, recipientId: 99, readAt: null });
    const { s } = setup();
    await expect(s.markRead(7, 7, 9)).rejects.toBeInstanceOf(NotFoundError);
    expect(repo.markRead).not.toHaveBeenCalled();
  });

  it('marks a notification read exactly once', async () => {
    vi.mocked(repo.find).mockResolvedValueOnce({ id: 9, recipientId: 7, readAt: null });
    const { s } = setup();
    await s.markRead(7, 7, 9);
    expect(repo.markRead).toHaveBeenCalledWith(expect.anything(), 9);
  });

  it('UC-D08: reminds the Sale when an ended tour still has no feedback', async () => {
    vi.mocked(repo.endedWithoutFeedback).mockResolvedValueOnce([
      {
        groupId: 3,
        groupName: 'Đoàn A',
        id: 5,
        quotationNumber: 'BG-5',
        versionNumber: 2,
        endDate: '2026-11-20',
      },
    ]);
    const { s } = setup();
    await s.list(7, { page: 1, pageSize: 20 });
    expect(repo.insertScanned).toHaveBeenCalledWith(
      fakeDb,
      expect.arrayContaining([
        expect.objectContaining({
          recipientId: 7,
          kind: 'feedback_missing',
          link: '/customer-groups?group=3&tab=feedback',
          dedupeKey: 'feedback_missing:5:2026-11-20',
        }),
      ]),
    );
  });

  it('UC-D08: reminds visa staff about a group departing soon with guests still pending visa', async () => {
    vi.mocked(repo.groupsWithPendingVisa).mockResolvedValueOnce([
      { groupId: 3, groupName: 'Đoàn Seoul', startDate: '2026-11-28', requestId: 9, pending: '2' },
    ]);
    const { s } = setup();
    await s.list(8, { page: 1, pageSize: 20 });
    expect(repo.insertScanned).toHaveBeenCalledWith(
      fakeDb,
      expect.arrayContaining([
        expect.objectContaining({
          recipientId: 8,
          kind: 'group_visa_pending',
          title: 'Đoàn Seoul (đi 2026-11-28): còn 2 khách chưa xong visa',
          link: '/visa-transport?group=3&request=9',
          dedupeKey: 'group_visa_pending:3:2026-11-28',
        }),
      ]),
    );
  });
});
