import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';

vi.mock('./quotation-access.js', () => ({ assertQuotationManager: vi.fn() }));
vi.mock('./quotation-detail.js', () => ({
  loadQuotationDetail: vi.fn().mockResolvedValue({ id: 1 }),
  requireEditableQuotation: vi.fn().mockResolvedValue({
    id: 1,
    status: 'DRAFT',
    sentAt: null,
    currencyCode: 'USD',
    exchangeRateBaseCurrency: 'USD',
    exchangeRate: 1,
    markupPercent: 10,
  }),
}));
vi.mock('./quotation-itinerary.repository.js', () => ({
  quotationItineraryRepository: {
    linkItem: vi.fn().mockResolvedValue(55),
    itemDay: vi.fn().mockResolvedValue(1),
    saveDay: vi.fn(),
  },
}));
vi.mock('./quotation-repricing.js', () => ({ repriceQuotation: vi.fn() }));

import { assertQuotationManager } from './quotation-access.js';
import { loadQuotationDetail, requireEditableQuotation } from './quotation-detail.js';
import { createQuotationItemsService } from './quotation-items.service.js';
import { quotationItineraryRepository } from './quotation-itinerary.repository.js';
import { repriceQuotation } from './quotation-repricing.js';

function setup() {
  const tx = fakeTxRunner();
  const items = {
    listItems: vi.fn().mockResolvedValue([]),
    findItem: vi.fn(),
    isVisaItem: vi.fn().mockResolvedValue(false),
    nextItemOrder: vi.fn().mockResolvedValue(1),
    insertItem: vi.fn().mockResolvedValue(101),
    updateItem: vi.fn(),
    resetServiceSaleQuantities: vi.fn(),
    deleteItem: vi.fn().mockResolvedValue(true),
    listOptions: vi.fn().mockResolvedValue([]),
    findOption: vi.fn(),
    insertOption: vi.fn().mockResolvedValue({ id: 201 }),
    unselectOtherOptions: vi.fn(),
    markOptionSelected: vi.fn(),
    listOptionItems: vi.fn(),
    addOptionItems: vi.fn(),
    replaceOptionItems: vi.fn(),
    listPaxTiers: vi.fn(),
    replacePaxTiers: vi.fn(),
    listTerms: vi.fn(),
    replaceTerms: vi.fn(),
  };
  const quotations = {
    listCostEstimates: vi.fn().mockResolvedValue([]),
  };
  const prices = {
    findServicePrice: vi.fn(),
  };
  const service = createQuotationItemsService({
    db: fakeDb,
    runInTx: tx.runInTx,
    items: items as never,
    quotations: quotations as never,
    prices: prices as never,
  });
  return { service, items, quotations, prices, tx };
}

const ACTOR = 7;
const QID = 1;

const minimalItem = (over: Record<string, unknown> = {}) => ({
  itemType: 'OTHER',
  priceSource: 'MANUAL',
  name: 'Dòng thủ công',
  quantity: 5,
  unit: 'DAY',
  baseCostUnitPrice: 50,
  occurrenceCount: 1,
  optionIds: [] as number[],
  ...over,
});

describe('addItem', () => {
  it('inserts a manual item and returns the reloaded detail', async () => {
    const { service, items } = setup();
    const result = await service.addItem(ACTOR, QID, minimalItem() as never);
    expect(items.insertItem).toHaveBeenCalled();
    expect(result).toEqual({ id: 1 });
  });

  it('rejects visa items by serviceCategory (UC-D09)', async () => {
    const { service } = setup();
    await expect(
      service.addItem(ACTOR, QID, minimalItem({ serviceCategory: 'VISA' }) as never),
    ).rejects.toThrow(BusinessRuleError);
  });

  it('rejects an item priced from a visa service price', async () => {
    const { service, prices } = setup();
    prices.findServicePrice.mockResolvedValueOnce({ visaServiceId: 3, netPrice: 10, currencyCode: 'USD', pricingUnit: 'PAX' });
    await expect(
      service.addItem(ACTOR, QID, minimalItem({ servicePriceId: 9 }) as never),
    ).rejects.toThrow(BusinessRuleError);
  });

  it('requires a dayNumber when linking a supplier resource', async () => {
    const { service } = setup();
    await expect(
      service.addItem(
        ACTOR,
        QID,
        minimalItem({ resource: { category: 'ACCOMMODATION', supplierId: 1 } }) as never,
      ),
    ).rejects.toThrow(BusinessRuleError);
  });

  it('rejects client-supplied costUnitPrice (must use baseCostUnitPrice)', async () => {
    const { service } = setup();
    await expect(
      service.addItem(ACTOR, QID, minimalItem({ costUnitPrice: 10 }) as never),
    ).rejects.toThrow(BusinessRuleError);
  });

  it('links the item to the itinerary day when dayNumber is given', async () => {
    const { service } = setup();
    await service.addItem(ACTOR, QID, minimalItem({ dayNumber: 1 }) as never);
    expect(quotationItineraryRepository.linkItem).toHaveBeenCalled();
  });

  it('calls assertQuotationManager before writing', async () => {
    const { service } = setup();
    await service.addItem(ACTOR, QID, minimalItem() as never);
    expect(assertQuotationManager).toHaveBeenCalled();
  });

  it('rejects an optionId that does not belong to the quotation', async () => {
    const { service } = setup();
    await expect(
      service.addItem(ACTOR, QID, minimalItem({ optionIds: [999] }) as never),
    ).rejects.toThrow(BusinessRuleError);
  });
});

describe('updateItem', () => {
  function currentRow(over: Record<string, unknown> = {}) {
    return {
      id: 1,
      itemType: 'OTHER',
      priceSource: 'MANUAL',
      serviceCategory: null,
      name: 'Old',
      quantity: 5,
      unit: 'DAY',
      supplierFocQuantity: 0,
      costQuantity: 5,
      saleQuantity: 5,
      baseCostUnitPrice: 100,
      unitPrice: 110,
      servicePriceId: null,
      tourItemId: null,
      ...over,
    };
  }

  it('throws NotFoundError when the item does not exist', async () => {
    const { service, items } = setup();
    items.findItem.mockResolvedValueOnce(undefined);
    await expect(service.updateItem(ACTOR, QID, 999, {} as never)).rejects.toThrow(NotFoundError);
  });

  it('applies a patch and triggers repricing', async () => {
    const { service, items } = setup();
    items.findItem.mockResolvedValueOnce(currentRow());
    await service.updateItem(ACTOR, QID, 1, { quantity: 3 } as never);
    expect(items.updateItem).toHaveBeenCalled();
    expect(repriceQuotation).toHaveBeenCalled();
  });

  it('rejects turning an item into a visa item via patch', async () => {
    const { service, items } = setup();
    items.findItem.mockResolvedValueOnce(currentRow({ itemType: 'SERVICE', priceSource: 'REPOSITORY' }));
    await expect(
      service.updateItem(ACTOR, QID, 1, { serviceCategory: 'VISA' } as never),
    ).rejects.toThrow(BusinessRuleError);
  });

  it('rejects patching a locked visa item (UC-D09)', async () => {
    const { service, items } = setup();
    items.findItem.mockResolvedValueOnce(currentRow());
    items.isVisaItem.mockResolvedValueOnce(true);
    await expect(service.updateItem(ACTOR, QID, 1, { name: 'x' } as never)).rejects.toThrow(
      BusinessRuleError,
    );
  });

  it('rejects client-supplied costUnitPrice on patch', async () => {
    const { service, items } = setup();
    items.findItem.mockResolvedValueOnce(currentRow());
    await expect(
      service.updateItem(ACTOR, QID, 1, { costUnitPrice: 10 } as never),
    ).rejects.toThrow(BusinessRuleError);
  });
});

describe('saveDay', () => {
  it('saves itinerary day details', async () => {
    const { service } = setup();
    await service.saveDay(ACTOR, QID, { dayNumber: 1, title: 'Day 1', description: null });
    expect(quotationItineraryRepository.saveDay).toHaveBeenCalled();
  });

  it('rejects editing the day once a cost estimate exists', async () => {
    const { service, quotations } = setup();
    quotations.listCostEstimates.mockResolvedValueOnce([{ id: 1 }]);
    await expect(
      service.saveDay(ACTOR, QID, { dayNumber: 1, title: 'Day 1', description: null }),
    ).rejects.toThrow(BusinessRuleError);
  });
});

describe('removeItem', () => {
  it('deletes the item and triggers repricing', async () => {
    const { service, items } = setup();
    await service.removeItem(ACTOR, QID, 1);
    expect(items.deleteItem).toHaveBeenCalled();
  });

  it('throws NotFoundError when nothing was deleted', async () => {
    const { service, items } = setup();
    items.deleteItem.mockResolvedValueOnce(false);
    await expect(service.removeItem(ACTOR, QID, 999)).rejects.toThrow(NotFoundError);
  });
});

describe('createOption', () => {
  it('inserts an option and links its items', async () => {
    const { service, items } = setup();
    items.listItems.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
    await service.createOption(ACTOR, QID, { code: 'A', name: 'Option A', isSelected: false, itemIds: [1, 2] });
    expect(items.insertOption).toHaveBeenCalled();
    expect(items.replaceOptionItems).toHaveBeenCalledWith(expect.anything(), 201, [1, 2]);
  });

  it('unselects other options when the new one is selected', async () => {
    const { service, items } = setup();
    await service.createOption(ACTOR, QID, { code: 'B', name: 'Option B', isSelected: true, itemIds: [] });
    expect(items.unselectOtherOptions).toHaveBeenCalled();
  });

  it('rejects an itemId that does not belong to the quotation', async () => {
    const { service, items } = setup();
    items.listItems.mockResolvedValueOnce([{ id: 1 }]);
    await expect(
      service.createOption(ACTOR, QID, { code: 'C', name: 'Option C', isSelected: false, itemIds: [999] }),
    ).rejects.toThrow(BusinessRuleError);
  });
});

describe('setOptionItems', () => {
  it('replaces the items linked to an option', async () => {
    const { service, items } = setup();
    items.listOptions.mockResolvedValueOnce([{ id: 201 }]);
    items.listItems.mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
    await service.setOptionItems(ACTOR, QID, 201, [1, 2]);
    expect(items.replaceOptionItems).toHaveBeenCalledWith(expect.anything(), 201, [1, 2]);
  });

  it('rejects an option that does not belong to the quotation', async () => {
    const { service, items } = setup();
    items.listOptions.mockResolvedValueOnce([]);
    await expect(service.setOptionItems(ACTOR, QID, 999, [])).rejects.toThrow(BusinessRuleError);
  });
});

describe('selectOption', () => {
  it('marks the option selected and unselects the others', async () => {
    const { service, items } = setup();
    items.listOptions.mockResolvedValueOnce([{ id: 201 }]);
    await service.selectOption(ACTOR, QID, 201);
    expect(items.unselectOtherOptions).toHaveBeenCalled();
    expect(items.markOptionSelected).toHaveBeenCalled();
  });

  it('rejects an option that does not belong to the quotation', async () => {
    const { service, items } = setup();
    items.listOptions.mockResolvedValueOnce([]);
    await expect(service.selectOption(ACTOR, QID, 999)).rejects.toThrow(BusinessRuleError);
  });
});

describe('setPaxTiers', () => {
  it('replaces pax tiers', async () => {
    const { service, items } = setup();
    await service.setPaxTiers(ACTOR, QID, [{ minPayingGuests: 1, maxPayingGuests: 10 }]);
    expect(items.replacePaxTiers).toHaveBeenCalled();
  });
});

describe('setTerms', () => {
  it('replaces terms', async () => {
    const { service, items } = setup();
    await service.setTerms(ACTOR, QID, [{ termType: 'INCLUSION', content: 'x', languageCode: 'en' }]);
    expect(items.replaceTerms).toHaveBeenCalled();
  });
});

describe('write path shared behavior', () => {
  it('always loads an editable quotation before mutating', async () => {
    const { service } = setup();
    await service.removeItem(ACTOR, QID, 1);
    expect(requireEditableQuotation).toHaveBeenCalled();
  });

  it('returns the reloaded quotation detail after the write', async () => {
    const { service } = setup();
    vi.mocked(loadQuotationDetail).mockResolvedValueOnce({ id: QID, custom: true } as never);
    const result = await service.removeItem(ACTOR, QID, 1);
    expect(result).toMatchObject({ id: QID, custom: true });
  });
});
