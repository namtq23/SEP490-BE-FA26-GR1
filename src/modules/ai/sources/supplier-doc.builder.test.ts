import { describe, expect, it } from 'vitest';
import {
  buildFeedbackDoc,
  buildFileDoc,
  buildServiceConditionDoc,
  buildSurveyDoc,
  buildVisaDoc,
  isExpired,
} from './supplier-doc.builder.js';

const supplier = { id: 3, name: 'Furama Resort Đà Nẵng', serviceCategory: 'HOTEL' };
const today = '2026-11-26';

describe('tài liệu từ file NCC (HĐ / phụ lục / bảng giá)', () => {
  const base = {
    kind: 'CONTRACT_DOC' as const,
    title: 'HĐ FUR-2026-01 · Furama Resort Đà Nẵng',
    supplier,
    url: 'https://res.cloudinary.com/x/fur.pdf',
    validFrom: '2026-01-01',
    validTo: '2027-03-31',
    ids: { contractId: 14, contractNumber: 'FUR-2026-01' },
    imagePages: [],
    today,
  };

  it('mỗi trang một phần, số trang ở metadata của phần; metadata chung có NCC, hiệu lực, url', () => {
    const doc = buildFileDoc({
      ...base,
      sections: [
        { page: 1, text: 'Điều 1. Giá phòng' },
        { page: 4, text: 'Compulsory Gala Dinner on 24 Dec: VND 2,500,000 net/person' },
      ],
    })!;
    expect(doc.sections.map((s) => s.metadata)).toEqual([
      { page: 1, ocr: false },
      { page: 4, ocr: false },
    ]);
    expect(doc.sections[1]!.text).toBe(
      'HĐ FUR-2026-01 · Furama Resort Đà Nẵng · trang 4\nCompulsory Gala Dinner on 24 Dec: VND 2,500,000 net/person',
    );
    expect(doc.metadata).toMatchObject({
      supplierId: 3,
      serviceCategory: 'HOTEL',
      contractId: 14,
      validFrom: '2026-01-01',
      validTo: '2027-03-31',
      expired: false,
      url: base.url,
      ocr: false,
    });
  });

  it('HĐ hết hạn → expired; trang scan chưa OCR ghi vào pendingOcrPages', () => {
    const doc = buildFileDoc({
      ...base,
      validTo: '2026-03-31',
      sections: [{ page: 1, text: 'x' }],
      imagePages: [2, 3],
    })!;
    expect(doc.metadata).toMatchObject({ expired: true, pendingOcrPages: [2, 3] });
  });

  it('trang đọc từ bản scan: metadata ocr = true ở đoạn đó, tiêu đề ghi rõ; tài liệu có trang scan → ocr chung = true', () => {
    const doc = buildFileDoc({
      ...base,
      sections: [
        { page: 1, text: 'Điều 1. Giá phòng', ocr: false },
        { page: 2, text: 'Gala dinner 24/12 bắt buộc', ocr: true },
      ],
    })!;
    expect(doc.sections.map((s) => s.metadata)).toEqual([
      { page: 1, ocr: false },
      { page: 2, ocr: true },
    ]);
    expect(doc.sections[1]!.text).toContain('· trang 2 · đọc từ bản scan');
    expect(doc.metadata.ocr).toBe(true);
  });

  it('file Word không có số trang; file không có chữ và không có trang scan → null', () => {
    const word = buildFileDoc({ ...base, sections: [{ page: null, text: 'Phụ lục giá Tết' }] })!;
    expect(word.sections[0]!.metadata).toEqual({ ocr: false });
    expect(buildFileDoc({ ...base, sections: [{ page: 1, text: '  ' }] })).toBeNull();
  });
});

describe('điều kiện giá', () => {
  const price = {
    id: 552,
    supplier,
    serviceName: 'Furama Resort Đà Nẵng – Deluxe Garden',
    conditions: 'Trẻ em dưới 6 tuổi ở chung phòng miễn phí.\nHuỷ trước 14 ngày không mất phí.',
    seasonName: 'Cao điểm Tết',
    marketName: null,
    contractNumber: 'FUR-2026-01',
    validFrom: '2026-12-20',
    validTo: '2027-02-28',
    isActive: true,
    today,
  };

  it('văn bản có NCC, dịch vụ, mùa, phân khúc, hiệu lực và điều kiện — không có con số giá', () => {
    const doc = buildServiceConditionDoc(price)!;
    const text = doc.sections[0]!.text;
    expect(text).toContain('Dịch vụ: Furama Resort Đà Nẵng – Deluxe Garden');
    expect(text).toContain('Phân khúc: Mọi phân khúc');
    expect(text).toContain('Hiệu lực: 2026-12-20 → 2027-02-28');
    expect(text).toContain('Huỷ trước 14 ngày');
    expect(doc.metadata).toMatchObject({ supplierId: 3, servicePriceId: 552, expired: false });
  });

  it('giá ẩn hoặc không có điều kiện → null (xoá đoạn cũ)', () => {
    expect(buildServiceConditionDoc({ ...price, isActive: false })).toBeNull();
    expect(buildServiceConditionDoc({ ...price, conditions: '   ' })).toBeNull();
  });
});

describe('khảo sát NCC', () => {
  const survey = {
    id: 8,
    supplier,
    status: 'reviewed',
    surveyDate: new Date('2026-10-02T00:00:00Z'),
    generalNote: 'Sảnh rộng, gần biển.',
    reviewComment: 'Đồng ý, ưu tiên cho đoàn Hàn.',
    scores: [
      { name: 'Vệ sinh', score: 4, note: 'Phòng tầng 2 hơi ẩm' },
      { name: 'Ăn sáng', score: null, note: null },
    ],
  };

  it('ghi chú chung + điểm từng tiêu chí + nhận xét duyệt; bỏ tiêu chí trống', () => {
    const text = buildSurveyDoc(survey)!.sections[0]!.text;
    expect(text).toContain('Khảo sát NCC · Furama Resort Đà Nẵng · 2026-10-02');
    expect(text).toContain('- Vệ sinh: 4/5 — Phòng tầng 2 hơi ẩm');
    expect(text).not.toContain('Ăn sáng');
    expect(text).toContain('Nhận xét khi duyệt: Đồng ý, ưu tiên cho đoàn Hàn.');
  });

  it('phiếu nháp chưa vào kho', () => {
    expect(buildSurveyDoc({ ...survey, status: 'draft' })).toBeNull();
  });
});

describe('phản hồi khách', () => {
  const feedback = {
    id: 5,
    quotationId: 31,
    quotationNumber: 'BG-2026-031',
    tourName: 'Hà Nội – Hạ Long 4N3Đ',
    market: 'Hàn Quốc',
    nationality: 'Korea',
    recommendScore: 9,
    bestComment: 'Kim Min-ji rất thích HDV, liên hệ kim@example.com',
    improveComment: 'Nhà hàng Hương Sen phục vụ chậm',
    respondentName: 'Kim Min-ji',
    createdAt: '2026-11-01T03:00:00Z',
    supplierIds: [3, 9],
  };

  it('che tên người trả lời và email; metadata có NCC của báo giá và nhãn hạn chế quyền', () => {
    const doc = buildFeedbackDoc(feedback)!;
    const text = doc.sections[0]!.text;
    expect(text).not.toContain('Kim Min-ji');
    expect(text).not.toContain('kim@example.com');
    expect(text).toContain('[NAME_1] rất thích HDV');
    expect(text).toContain('Cần cải thiện: Nhà hàng Hương Sen phục vụ chậm');
    expect(doc.metadata).toMatchObject({
      supplierIds: [3, 9],
      quotationId: 31,
      restricted: 'FEEDBACK_REPORT',
    });
  });

  it('không có nhận xét → null', () => {
    expect(buildFeedbackDoc({ ...feedback, bestComment: null, improveComment: ' ' })).toBeNull();
  });
});

describe('visa', () => {
  const visa = {
    id: 2,
    supplier: { id: 20, name: 'Visa Express', serviceCategory: 'VISA' },
    name: 'Visa du lịch Trung Quốc',
    visaType: 'Du lịch',
    country: 'Trung Quốc',
    countryId: 86,
    serviceLevel: 'Thường',
    serviceTier: 'STANDARD',
    serviceLocation: 'Hà Nội',
    airportCode: null,
    processingDays: 7,
    processNotes: 'Hộ chiếu còn hạn 6 tháng, 2 ảnh 4x6.',
    exemptions: [
      {
        nationality: 'Việt Nam',
        nationalityCountryId: 84,
        area: 'Quảng Tây',
        documentType: 'BORDER_PASS',
        maxStayDays: 7,
        note: null,
      },
    ],
  };

  it('quy trình + miễn thị thực; metadata có quốc tịch được miễn', () => {
    const doc = buildVisaDoc(visa)!;
    const text = doc.sections[0]!.text;
    expect(text).toContain('Thời gian xử lý: 7 ngày');
    expect(text).toContain('Quy trình:\nHộ chiếu còn hạn 6 tháng');
    expect(text).toContain('- Việt Nam vào Quảng Tây bằng giấy thông hành, ở tối đa 7 ngày');
    expect(doc.metadata).toMatchObject({ visaServiceId: 2, countryId: 86, nationalityCountryIds: [84] });
  });

  it('không có ghi chú và không có miễn thị thực → null', () => {
    expect(buildVisaDoc({ ...visa, processNotes: null, exemptions: [] })).toBeNull();
  });
});

it('isExpired so ngày kết thúc với hôm nay', () => {
  expect(isExpired('2026-11-25', today)).toBe(true);
  expect(isExpired('2026-11-26', today)).toBe(false);
  expect(isExpired(null, today)).toBe(false);
});
