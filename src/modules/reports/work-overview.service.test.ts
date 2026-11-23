import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import type { WorkSnapshot } from './me-work.repository.js';
import { MeWorkQuerySchema, type WorkQuotationRow } from './me-work.schemas.js';
import type { WorkLine } from './work-overview.repository.js';
import { monthRange, workOverview } from './work-overview.service.js';

const quote: WorkQuotationRow = {
  id: 7,
  quotationNumber: 'BG',
  versionNumber: 7,
  status: 'DRAFT',
  partnerName: 'Agent',
  tourName: 'Tour',
  startDate: '2026-12-10',
  payingGuestCount: 20,
  focGuestCount: 1,
  currencyCode: 'USD',
  pricePerPerson: 100,
  createdAt: '2026-11-23T01:00:00Z',
  sentAt: null,
  validUntil: '2026-11-30',
  appliedVersionId: 2,
  appliedVersionNumber: 2,
};
const line: WorkLine = {
  id: 1,
  quotationId: 7,
  name: 'Service',
  supplierName: 'Supplier',
  dayNumber: 1,
  priceSource: 'ESTIMATE',
  sourceUnitPrice: 0,
  sourceCurrencyCode: 'USD',
  conversionRate: 1,
  isApplied: true,
  included: true,
  validFrom: null,
  validTo: null,
  priceMatchesContext: true,
};
const snapshot = {
  draftCandidates: [quote],
  reminders: { expiredOffers: 2, expiringOffers: 1, overdueDrafts: 0, departingSoon: 3 },
} as WorkSnapshot;
function setup(lines: WorkLine[] = [line]) {
  const repo = { lines: vi.fn().mockResolvedValue(lines), finance: vi.fn().mockResolvedValue([]) };
  const check = vi.fn().mockResolvedValue([]);
  const get = (query = {}) =>
    workOverview(fakeDb, 2, MeWorkQuerySchema.parse(query), '2026-11-23', snapshot, { repo, check });
  return { get, repo, check };
}
describe('seller work overview', () => {
  it('uses calendar months through leap years and year boundaries', () => {
    expect(monthRange('2026-12-20')).toEqual({ from: '2026-12-01', until: '2027-01-01', to: '2026-12-31' });
    expect(monthRange('2028-02-20').to).toBe('2028-02-29');
  });
  it('accepts confirmed zero price and does not flag excluded lines', async () => {
    const { get } = setup([line, { ...line, id: 2, included: false, sourceUnitPrice: null }]);
    expect((await get()).pendingPrices.meta.total).toBe(0);
  });
  it('includes requested prices outside financial totals and missing conversion on active lines', async () => {
    const { get } = setup([
      { ...line, priceSource: 'REQUESTED', sourceUnitPrice: null, included: false, isApplied: false },
      { ...line, id: 2, conversionRate: null },
    ]);
    const result = await get({ pageSize: 1, pendingPage: 2 });
    expect(result.pendingPrices.meta).toMatchObject({ page: 2, total: 2, totalPages: 2 });
    expect(result.pendingPrices.data[0]?.itemId).toBe(2);
    expect(result.reminders).toEqual(snapshot.reminders);
  });
  it('groups context and engine warnings into one quote without changing source data', async () => {
    const { get, check } = setup([{ ...line, validTo: '2026-12-01' }]);
    check.mockResolvedValue([
      { code: 'BELOW_MARGIN_FLOOR', message: 'Below floor', itemId: null, itemName: null, dayNumber: null },
    ]);
    const result = await get();
    expect(result.ruleAlerts.meta.total).toBe(1);
    expect(result.ruleAlerts.data[0]?.issues.map((i) => i.code)).toEqual([
      'INVALID_PRICE',
      'BELOW_MARGIN_FLOOR',
    ]);
    expect(quote.appliedVersionNumber).toBe(2);
  });
  it('keeps currencies separate and scopes finance by owner and month', async () => {
    const { get, repo } = setup();
    repo.finance.mockResolvedValue([
      { currencyCode: 'USD', revenue: 100, cost: 80, grossProfit: 20, marginPct: 20, quotationCount: 1 },
      {
        currencyCode: 'VND',
        revenue: 2000000,
        cost: 1500000,
        grossProfit: 500000,
        marginPct: 25,
        quotationCount: 2,
      },
    ]);
    const result = await get();
    expect(repo.finance).toHaveBeenCalledWith(fakeDb, 2, '2026-11-01', '2026-12-01');
    expect(result.monthlyFinance.confirmedCount).toBe(3);
    expect(result.monthlyFinance.currencies).toHaveLength(2);
  });
  it('does not turn engine failure into an all-clear list', async () => {
    const { get, check } = setup();
    check.mockRejectedValue(new Error('Rule lookup failed'));
    await expect(get()).rejects.toThrow('Rule lookup failed');
  });
});
