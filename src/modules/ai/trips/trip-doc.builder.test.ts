import { describe, expect, it } from 'vitest';
import { buildTripDoc, type TripDocInput } from './trip-doc.builder.js';

const input = (): TripDocInput => ({
  kind: 'TEMPLATE',
  tour: {
    id: 18,
    name: 'Hà Nội – Hạ Long – Ninh Bình',
    durationDays: 3,
    description: 'Tour di sản miền Bắc',
  },
  days: [
    {
      dayNumber: 2,
      title: 'Vịnh Hạ Long',
      description: null,
      areaNames: ['Quảng Ninh'],
      administrativeAreaIds: [17],
      items: [
        { description: 'Du thuyền ngày', serviceCategory: 'ATTRACTION', meals: [], roomTypeId: null },
        { description: 'Bữa trưa trên tàu', serviceCategory: 'DINING', meals: ['L'], roomTypeId: null },
        { description: 'Phòng Deluxe', serviceCategory: 'ACCOMMODATION', meals: ['B'], roomTypeId: 5 },
      ],
    },
    {
      dayNumber: 1,
      title: 'Hà Nội → Hạ Long',
      description: 'Đón sân bay',
      areaNames: ['Hà Nội', 'Quảng Ninh'],
      administrativeAreaIds: [1, 17],
      items: [{ description: 'Visa', serviceCategory: 'VISA', meals: [], roomTypeId: null }],
    },
  ],
  hotels: [{ roomTypeId: 5, name: 'Sea Pearl', starRating: 4, starTierIds: [2] }],
  confirmed: [
    {
      marketSegmentId: 2,
      marketName: 'Đài Loan',
      confirmedAt: '2026-10-01T00:00:00.000Z',
      pricePerPerson: 176.4,
      currencyCode: 'USD',
    },
    {
      marketSegmentId: 2,
      marketName: 'Đài Loan',
      confirmedAt: '2026-03-01T00:00:00.000Z',
      pricePerPerson: 160,
      currencyCode: 'USD',
    },
    {
      marketSegmentId: 3,
      marketName: 'Hàn Quốc',
      confirmedAt: null,
      pricePerPerson: 150,
      currencyCode: 'USD',
    },
  ],
});

describe('buildTripDoc', () => {
  it('writes the §6.2 text: header, days in order, meals, hotel, services, description', () => {
    const doc = buildTripDoc(input());
    expect(doc.title).toBe('[Tour] Hà Nội – Hạ Long – Ninh Bình');
    expect(doc.sections[0]!.text).toBe(
      [
        '[Tour] Hà Nội – Hạ Long – Ninh Bình | 3 ngày 2 đêm | Thị trường: Đài Loan (chốt 2 lần), Hàn Quốc (chốt 1 lần)',
        'Ngày 1 · Hà Nội → Hạ Long · khu vực Hà Nội, Quảng Ninh',
        '  Đón sân bay',
        'Ngày 2 · Vịnh Hạ Long · khu vực Quảng Ninh · bữa S, T · KS 4★ Sea Pearl · nghỉ đêm Quảng Ninh',
        '  Dịch vụ: Du thuyền ngày; Bữa trưa trên tàu',
        'Mô tả: Tour di sản miền Bắc',
      ].join('\n'),
    );
  });

  it('keeps prices out of the text and only in metadata', () => {
    const doc = buildTripDoc(input());
    expect(doc.sections[0]!.text).not.toMatch(/176|160|150|USD/);
    expect(doc.metadata).toMatchObject({
      kind: 'TEMPLATE',
      tourId: 18,
      days: 3,
      nights: 2,
      areaIds: [17, 1],
      starTierIds: [2],
      marketSegmentIds: [2, 3],
      markets: {
        2: { count: 2, lastConfirmedAt: '2026-10-01T00:00:00.000Z' },
        3: { count: 1, lastConfirmedAt: null },
      },
      confirmedCount: 3,
      lastConfirmedAt: '2026-10-01T00:00:00.000Z',
      pricePerPersonUsd: 176.4,
    });
  });

  it('labels a confirmed program and records its source template', () => {
    const doc = buildTripDoc({
      ...input(),
      kind: 'CONFIRMED_PROGRAM',
      sourceTourId: 18,
      quotationId: 77,
      confirmed: [],
    });
    expect(doc.title).toBe('[Chương trình đã chốt] Hà Nội – Hạ Long – Ninh Bình');
    expect(doc.metadata).toMatchObject({
      kind: 'CONFIRMED_PROGRAM',
      sourceTourId: 18,
      quotationId: 77,
      pricePerPersonUsd: null,
    });
  });
});
