import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import { MeWorkQuerySchema, type WorkQuotationRow } from './me-work.schemas.js';
import { createMeWorkService, vietnamDate, workQuotation } from './me-work.service.js';

const row: WorkQuotationRow = {
  id: 7,
  quotationNumber: 'BG-7',
  versionNumber: 7,
  status: 'DRAFT',
  partnerName: 'Agent',
  tourName: 'Tour',
  startDate: '2026-12-10',
  payingGuestCount: 20,
  focGuestCount: 1,
  currencyCode: 'USD',
  pricePerPerson: 100,
  createdAt: '2026-11-01T10:00:00Z',
  sentAt: null,
  validUntil: '2026-11-25',
  appliedVersionId: 2,
  appliedVersionNumber: 2,
};

describe('seller work dates and pagination', () => {
  it('uses the Vietnam date even across UTC midnight', () => {
    expect(vietnamDate(new Date('2026-11-22T18:00:00Z'))).toBe('2026-11-23');
  });
  it.each([
    ['2026-11-22', 'expired', -1],
    ['2026-11-23', 'today', 0],
    ['2026-11-26', 'soon', 3],
    ['2026-11-27', 'valid', 4],
  ])('classifies validity %s independently of waiting days', (validUntil, expiry, days) => {
    expect(
      workQuotation({ ...row, status: 'SENT', validUntil, sentAt: '2026-11-10T18:00:00Z' }, '2026-11-23'),
    ).toMatchObject({ expiry, daysToExpiry: days, waitingDays: 12 });
  });
  it('does not invent a sent date or waiting duration for legacy data', () => {
    expect(workQuotation(row, '2026-11-23').waitingDays).toBeNull();
  });
  it('forwards authenticated owner, returns separate totals and preserves applied reference', async () => {
    const repo = {
      snapshot: vi.fn().mockResolvedValue({
        draftRows: [row],
        waitingRows: [],
        departures: [],
        draftTotal: 21,
        waitingTotal: 0,
        monthlyQuotationCount: 3,
      }),
    };
    const service = createMeWorkService({
      db: fakeDb,
      repo,
      now: () => new Date('2026-11-22T18:00:00Z'),
      overview: vi.fn(),
    });
    const query = MeWorkQuerySchema.parse({ draftPage: 2 });
    const result = await service.get(2, query);
    expect(repo.snapshot).toHaveBeenCalledWith(fakeDb, 2, query, '2026-11-23');
    expect(result.drafts.meta).toEqual({ page: 2, pageSize: 10, total: 21, totalPages: 3 });
    expect(result.drafts.data[0]).toMatchObject({ id: 7, appliedVersionNumber: 2 });
    expect(result.waiting.meta.total).toBe(0);
  });
  it.each([{ ownerId: 3 }, { sellerId: 3 }, { draftPage: 0 }, { waitingPage: 1.5 }, { pageSize: 51 }])(
    'rejects impersonation and invalid query %j',
    (input) => {
      expect(MeWorkQuerySchema.safeParse(input).success).toBe(false);
    },
  );
});
