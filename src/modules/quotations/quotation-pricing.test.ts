import { describe, expect, it } from 'vitest';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { deriveConversionRate, resolveItemPricing, type QuotationCurrency } from './quotation-pricing.js';

const usdQuote: QuotationCurrency = {
  currencyCode: 'USD',
  exchangeRateBaseCurrency: 'VND',
  exchangeRate: 26000,
  markupPercent: null,
};

describe('deriveConversionRate', () => {
  it('is 1 for same currency, 1/rate for base currency, null otherwise', () => {
    expect(deriveConversionRate('USD', usdQuote)).toBe(1);
    expect(deriveConversionRate('VND', usdQuote)).toBeCloseTo(1 / 26000, 12);
    expect(deriveConversionRate('EUR', usdQuote)).toBeNull();
  });
});

describe('resolveItemPricing', () => {
  it('converts a VND repository price to USD cost (650,000 VND → 25 USD)', () => {
    const r = resolveItemPricing({ quantity: 21, supplierFocQuantity: 0 }, usdQuote, {
      netPrice: 650000,
      currencyCode: 'VND',
      pricingUnit: 'PERSON',
    });
    expect(r).toMatchObject({
      unit: 'PERSON',
      costUnitPrice: 25,
      baseCostUnitPrice: 25,
      unitPrice: 25,
      costQuantity: 21,
      saleQuantity: 21,
    });
    expect(r.sourceCurrencyCode).toBe('VND');
  });

  it('subtracts supplier FOC from cost quantity and applies markup to the selling price', () => {
    const r = resolveItemPricing(
      { quantity: 21, supplierFocQuantity: 1 },
      { ...usdQuote, markupPercent: 10 },
      { netPrice: 12, currencyCode: 'USD', pricingUnit: 'PERSON' },
    );
    expect(r.costQuantity).toBe(20);
    expect(r.saleQuantity).toBe(21);
    expect(r.unitPrice).toBeCloseTo(13.2, 6);
  });

  it('keeps explicit values over defaults', () => {
    const r = resolveItemPricing(
      {
        quantity: 10,
        supplierFocQuantity: 0,
        unit: 'ROOM',
        costUnitPrice: 90,
        unitPrice: 120,
        saleQuantity: 9,
      },
      usdQuote,
      { netPrice: 100, currencyCode: 'USD', pricingUnit: 'NIGHT' },
    );
    expect(r).toMatchObject({ unit: 'ROOM', costUnitPrice: 90, unitPrice: 120, saleQuantity: 9 });
  });

  it('rejects when the conversion rate cannot be derived', () => {
    expect(() =>
      resolveItemPricing({ quantity: 1, supplierFocQuantity: 0 }, usdQuote, {
        netPrice: 50,
        currencyCode: 'EUR',
        pricingUnit: 'PERSON',
      }),
    ).toThrow(BusinessRuleError);
  });

  it('rejects when neither cost nor source price is given', () => {
    expect(() => resolveItemPricing({ quantity: 1, supplierFocQuantity: 0, unit: 'PAX' }, usdQuote)).toThrow(
      /Thiếu giá vốn/,
    );
  });
});
