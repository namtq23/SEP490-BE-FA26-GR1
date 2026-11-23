import { describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../db/database.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { CostEstimatesRepository } from './cost-estimates.repository.js';
import { createCostEstimatesService } from './cost-estimates.service.js';

const header = {
  id: 5,
  estimateNumber: 'DT-BG-1-v1',
  versionNumber: 1,
  quotationId: 9,
  quotationNumber: 'BG-1',
  quotationVersionNumber: 1,
  quotationOptionId: null,
  optionCode: null,
  optionName: null,
  payingGuestCount: 20,
  focGuestCount: 1,
  currencyCode: 'USD',
  exchangeRateBaseCurrency: 'VND',
  exchangeRate: '26000',
  createdAt: new Date('2026-11-23T03:00:00Z'),
  estimatedReceipts: 1080,
  estimatedCost: 900,
  estimatedDifference: 180,
};
const line = {
  id: 1,
  quotationItemId: 77,
  dayNumber: 1,
  description: 'Biển Xanh – đêm 1',
  categoryCode: 'ACCOMMODATION',
  categoryName: 'Accommodation',
  quantity: '10',
  occurrenceCount: '1',
  unit: 'ROOM',
  unitPrice: '90',
  currencyCode: 'USD',
  totalAmount: 900,
};

const setup = (found = true) => {
  const estimates = {
    findHeader: vi.fn().mockResolvedValue(found ? header : undefined),
    listLines: vi.fn().mockResolvedValue([line, { ...line, id: 2, quotationItemId: 78 }]),
  } as unknown as CostEstimatesRepository;
  const suppliers = vi.fn().mockResolvedValue([{ id: 77, supplierId: 3, supplierName: 'KS Biển Xanh' }]);
  return {
    s: createCostEstimatesService({ db: {} as Executor, estimates, suppliers }),
    estimates,
    suppliers,
  };
};

describe('costEstimatesService.detail (UC-Q06)', () => {
  it('returns header, totals and numeric lines with their supplier', async () => {
    const { s, estimates } = setup();
    const r = await s.detail(9, 5);
    expect(estimates.findHeader).toHaveBeenCalledWith({}, 9, 5);
    expect(r).toMatchObject({
      estimateNumber: 'DT-BG-1-v1',
      exchangeRate: 26000,
      createdAt: '2026-11-23T03:00:00.000Z',
      estimatedDifference: 180,
    });
    expect(r.lines[0]).toMatchObject({
      supplierId: 3,
      supplierName: 'KS Biển Xanh',
      quantity: 10,
      unitPrice: 90,
      totalAmount: 900,
    });
    // Dòng không suy ra được NCC (vd dịch vụ nhập tay) vẫn hiện, NCC để trống.
    expect(r.lines[1]).toMatchObject({ supplierId: null, supplierName: null });
  });

  it('is 404 when the estimate does not belong to the quotation', async () => {
    const { s, estimates } = setup(false);
    await expect(s.detail(9, 5)).rejects.toBeInstanceOf(NotFoundError);
    expect(estimates.listLines).not.toHaveBeenCalled();
  });
});
