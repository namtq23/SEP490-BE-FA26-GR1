import { describe, expect, it } from 'vitest';
import type { AskCitation, AskSource } from './ask-sources.js';
import {
  normalizeText,
  parseAmount,
  quoteFound,
  stripInvalidMarkers,
  unverifiedAmounts,
  verifyCitations,
} from './citation-guard.js';

const source = (over: Partial<AskSource> = {}): AskSource => ({
  n: 1,
  sourceType: 'CONTRACT_DOC',
  sourceId: 14,
  chunkId: 812,
  tool: null,
  title: 'HĐ FUR-2026-01 · Furama Resort',
  page: 4,
  content:
    'Compulsory Gala Dinner on 24 Dec: VND 2,500,000 net/person; children under 6 free of charge.\n' +
    'Trẻ em dưới 6 tuổi ở chung phòng với bố mẹ được miễn phí.',
  validTo: '2027-03-31',
  expired: false,
  ocr: false,
  open: { kind: 'DOCUMENT', sourceType: 'CONTRACT_DOC', sourceId: 14, page: 4 },
  ...over,
});

const priceSource = source({
  n: 2,
  sourceType: 'PRICE_REPOSITORY',
  sourceId: 552,
  chunkId: null,
  tool: 'getServicePrices',
  title: 'Kho giá · Furama · Deluxe Garden · 2026-12-24',
  content: 'Giá NET: 3.640.000 VND/phòng\nGiá riêng cho BBK: 176,4 USD',
  open: { kind: 'PRICE', servicePriceId: 552 },
});

const cite = (s: AskSource, quote: string): AskCitation => ({
  n: s.n,
  sourceType: s.sourceType,
  sourceId: s.sourceId,
  chunkId: s.chunkId,
  tool: s.tool,
  title: s.title,
  page: s.page,
  quote,
  validTo: s.validTo,
  ocr: s.ocr,
  open: s.open,
});

describe('câu trích có trong nguồn', () => {
  it('khớp sau khi bỏ dấu, dấu câu, hoa/thường và khoảng trắng', () => {
    expect(normalizeText('Trẻ  em, ĐƯỢC miễn phí!')).toBe('tre em duoc mien phi');
    expect(quoteFound('tre em duoi 6 tuoi o chung phong', source().content)).toBe(true);
    expect(quoteFound('Compulsory Gala Dinner on 24 Dec: VND 2,500,000', source().content)).toBe(true);
  });

  it('dấu "…" tách nhiều đoạn: đoạn nào cũng phải có', () => {
    expect(quoteFound('Compulsory Gala Dinner… children under 6 free', source().content)).toBe(true);
    expect(quoteFound('Compulsory Gala Dinner… children under 12 free', source().content)).toBe(false);
  });

  it('câu trích dài bị sửa nhẹ (≥ 90% từ có trong nguồn) vẫn nhận; câu bịa hoặc quá ngắn thì bỏ', () => {
    expect(quoteFound('Trẻ em dưới 6 tuổi ở chung phòng với bố mẹ thì được miễn phí', source().content)).toBe(
      true,
    );
    expect(quoteFound('Gala dinner is optional and costs VND 1,000,000', source().content)).toBe(false);
    expect(quoteFound('Gala', source().content)).toBe(false);
  });

  it('verifyCitations bỏ trích dẫn sai câu trích hoặc sai chunkId', () => {
    const s = source();
    const ok = cite(s, 'children under 6 free of charge');
    const fake = cite(s, 'Gala dinner không bắt buộc');
    const wrongChunk = { ...cite(s, 'children under 6 free of charge'), chunkId: 999 };
    expect(verifyCitations([ok, fake, wrongChunk], [s])).toEqual([ok]);
  });
});

it('bỏ dấu [n] của trích dẫn đã bị loại', () => {
  const s = source();
  expect(stripInvalidMarkers('Có gala [1]. Giá 9.999.999 ₫ [3].', [cite(s, 'x')])).toBe(
    'Có gala [1]. Giá 9.999.999 ₫.',
  );
});

describe('số tiền không có trong nguồn', () => {
  it('đọc số theo cả kiểu Việt và kiểu Anh', () => {
    expect(parseAmount('2.500.000')).toBe(2_500_000);
    expect(parseAmount('2,500,000')).toBe(2_500_000);
    expect(parseAmount('2 500 000')).toBe(2_500_000);
    expect(parseAmount('176,4')).toBe(176.4);
    expect(parseAmount('176.40')).toBe(176.4);
    expect(parseAmount('1.234.567,89')).toBe(1_234_567.89);
  });

  it('số tiền khớp nguồn (khác cách viết) → không cảnh báo; ngày, tuổi, số trích dẫn không bị coi là tiền', () => {
    const answer =
      'Furama bắt buộc Gala dinner đêm 24/12/2026, 2.500.000 ₫/khách, trẻ dưới 6 tuổi miễn phí [1]. ' +
      'Giá phòng 3,640,000 VND [2], giá riêng 176.40 USD [2].';
    expect(unverifiedAmounts(answer, [source(), priceSource])).toEqual([]);
  });

  it('số tiền không có trong nguồn nào → trả về để cảnh báo; "2,5 triệu" quy ra 2.500.000', () => {
    expect(unverifiedAmounts('Gala 3.000.000 ₫/khách [1].', [source()])).toEqual(['3.000.000']);
    expect(unverifiedAmounts('Gala 2,5 triệu đồng/khách [1].', [source()])).toEqual([]);
    expect(unverifiedAmounts('Markup 15% [2].', [priceSource])).toEqual(['15']);
  });
});
