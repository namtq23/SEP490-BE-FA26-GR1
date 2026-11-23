import { describe, expect, it } from 'vitest';
import type { QuotationDetail } from './quotation-detail.js';
import { buildSendCheck, nightsWithoutHotel, activeItems } from './quotation-send-check.service.js';

type Item = QuotationDetail['items'][number];

const item = (over: Partial<Item> & { id: number }): Item =>
  ({
    name: `Dòng ${over.id}`,
    dayNumber: 1,
    isApplied: true,
    serviceCategory: 'DINING',
    occurrenceCount: 1,
    sourceUnitPrice: 100,
    sourceCurrencyCode: 'USD',
    conversionRate: 1,
    optionIds: [],
    ...over,
  }) as Item;

const detail = (over: Partial<QuotationDetail> = {}): QuotationDetail =>
  ({
    id: 7,
    status: 'DRAFT',
    sentAt: null,
    archivedAt: null,
    currencyCode: 'USD',
    totalCostAmount: 1000,
    totalAmount: 1200,
    itinerary: [{ dayNumber: 1 }, { dayNumber: 2 }, { dayNumber: 3 }],
    items: [
      item({ id: 1, serviceCategory: 'ACCOMMODATION', occurrenceCount: 2 }),
      item({ id: 2, dayNumber: 2 }),
    ],
    options: [],
    unpricedItemIds: [],
    invalidPriceItemIds: [],
    ...over,
  }) as unknown as QuotationDetail;

const codes = (xs: { code: string }[]) => xs.map((x) => x.code);

describe('buildSendCheck (UC-Q03)', () => {
  it('a clean draft can be sent and lists the passed checks', () => {
    const r = buildSendCheck(detail(), [], []);
    expect(r.canSend).toBe(true);
    expect(r.blockers).toEqual([]);
    expect(codes(r.passes)).toEqual(['ALL_PRICED', 'PRICES_MATCH', 'MARGIN_OK']);
  });

  it('collects every blocker at once instead of stopping at the first', () => {
    const r = buildSendCheck(
      detail({
        totalAmount: 880,
        unpricedItemIds: [3],
        invalidPriceItemIds: [2],
        items: [
          item({ id: 1, serviceCategory: 'ACCOMMODATION', occurrenceCount: 2, conversionRate: null }),
          item({ id: 2, dayNumber: 2 }),
          item({ id: 3, dayNumber: 2, isApplied: false, sourceUnitPrice: null }),
        ],
      }),
      [],
      [2],
    );
    expect(r.canSend).toBe(false);
    expect(codes(r.blockers)).toEqual([
      'UNPRICED_ITEM',
      'INVALID_PRICE',
      'MISSING_SOURCE_PRICE',
      'SALE_BELOW_COST',
      'PARTNER_RESTRICTED_RESTAURANT',
    ]);
    expect(r.blockers[0]).toMatchObject({ itemId: 3, itemName: 'Dòng 3', dayNumber: 2 });
    expect(r.blockers[3]).toMatchObject({ data: { gap: 120 } });
    expect(r.blockers[3]!.message).toMatch(/120 USD/);
  });

  it('requires exactly one selected option and only counts its items', () => {
    const items = [
      item({ id: 1, serviceCategory: 'ACCOMMODATION', occurrenceCount: 2, optionIds: [10] }),
      item({ id: 2, optionIds: [11], conversionRate: null }),
    ];
    const none = buildSendCheck(
      detail({
        items,
        options: [
          { id: 10, code: 'A', isSelected: false },
          { id: 11, code: 'B', isSelected: false },
        ] as QuotationDetail['options'],
      }),
      [],
      [],
    );
    expect(codes(none.blockers)).toEqual(['OPTION_NOT_SELECTED', 'NO_ACTIVE_ITEMS']);

    const a = buildSendCheck(
      detail({
        items,
        options: [
          { id: 10, code: 'A', isSelected: true },
          { id: 11, code: 'B', isSelected: false },
        ] as QuotationDetail['options'],
      }),
      [],
      [],
    );
    expect(a.canSend).toBe(true); // dòng 2 thiếu tỷ giá nhưng thuộc phương án B (không chọn)
    expect(a.passes).toContainEqual({ code: 'OPTION_SELECTED', message: 'Có 2 phương án, đang chọn A' });
  });

  it('keeps pricing warnings and night-without-hotel as non-blocking warnings', () => {
    const r = buildSendCheck(
      detail({ items: [item({ id: 1, serviceCategory: 'ACCOMMODATION' }), item({ id: 2, dayNumber: 2 })] }),
      [
        { code: 'BELOW_MARGIN_FLOOR', message: 'Lãi gộp 10% dưới sàn 12%', data: { gapPerPerson: 2.35 } },
        { code: 'RULE_DRIFT', message: '1 dòng khác với quy tắc hiện tại' },
        { code: 'MIN_STAY_NOT_MET', message: 'Chưa đủ số đêm', itemId: 1 },
      ],
      [],
    );
    expect(r.canSend).toBe(true);
    expect(codes(r.warnings)).toEqual([
      'BELOW_MARGIN_FLOOR',
      'RULE_DRIFT',
      'MIN_STAY_NOT_MET',
      'NIGHT_WITHOUT_HOTEL',
    ]);
    expect(r.warnings[0]).toMatchObject({ data: { gapPerPerson: 2.35 } });
    expect(r.warnings[2]).toMatchObject({ itemId: 1, itemName: 'Dòng 1', dayNumber: 1 });
    expect(r.warnings[3]).toMatchObject({ dayNumber: 2, message: 'Đêm ngày 2 chưa có khách sạn' });
    expect(codes(r.passes)).not.toContain('MARGIN_OK');
  });

  it('stops at NOT_SENDABLE for sent, archived or non-draft quotations', () => {
    expect(buildSendCheck(detail({ sentAt: new Date() } as never), [], []).blockers).toEqual([
      { code: 'NOT_SENDABLE', message: 'Báo giá đã gửi' },
    ]);
    expect(buildSendCheck(detail({ archivedAt: new Date() } as never), [], []).blockers[0]!.message).toBe(
      'Báo giá đã lưu trữ',
    );
    const cancelled = buildSendCheck(detail({ status: 'CANCELLED' } as never), [], []);
    expect(cancelled).toMatchObject({ canSend: false, warnings: [], passes: [] });
  });
});

describe('nightsWithoutHotel', () => {
  it('treats occurrence count as nights and ignores the last day', () => {
    const d = detail({
      itinerary: [1, 2, 3, 4].map((dayNumber) => ({ dayNumber })) as QuotationDetail['itinerary'],
      items: [item({ id: 1, serviceCategory: 'ACCOMMODATION', occurrenceCount: 2 })],
    });
    expect(nightsWithoutHotel(d, activeItems(d))).toEqual([3]);
  });

  it('does not flag nights whose hotel line is only waiting for a price', () => {
    const r = buildSendCheck(
      detail({
        unpricedItemIds: [1],
        items: [
          item({ id: 1, serviceCategory: 'ACCOMMODATION', occurrenceCount: 2, isApplied: false }),
          item({ id: 2, dayNumber: 2 }),
        ],
      }),
      [],
      [],
    );
    expect(r.blockers.map((b) => b.code)).toEqual(['UNPRICED_ITEM']);
    expect(r.warnings).toEqual([]);
  });
});
