import { redact } from '../redact.js';
import type { SourceDoc } from '../knowledge.types.js';

/**
 * Dựng văn bản + metadata cho các nguồn của hỏi đáp tài liệu (spec BE-AQA §4). Hàm thuần, không đọc DB.
 * Metadata chung: `supplierId(s)`, `serviceCategory`, `validFrom/To`, `expired` — để BE-AQA lọc trước khi tìm.
 */

const clean = (s: string | null | undefined) => (s ?? '').replace(/[ \t]+/g, ' ').trim();
const line = (label: string, value: string | number | null | undefined) =>
  value == null || clean(String(value)) === '' ? [] : [`${label}: ${clean(String(value))}`];
const iso = (d: string | Date | null | undefined) =>
  d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null;

/** Hết hiệu lực khi ngày kết thúc < hôm nay (so chuỗi YYYY-MM-DD). */
export const isExpired = (validTo: string | Date | null | undefined, today: string) => {
  const to = iso(validTo);
  return to != null && to < today;
};

export const todayIso = () => new Date().toISOString().slice(0, 10);

export interface SupplierRef {
  id: number;
  name: string;
  serviceCategory: string;
}

/** Một phần văn bản của file (một trang PDF, hoặc cả file Word). `page` null khi file không chia trang. */
export interface DocumentSection {
  page: number | null;
  text: string;
  /** Chữ do model đọc ảnh trang scan chép lại (BE-AQA-02). */
  ocr?: boolean;
}

export interface FileDocInput {
  kind: 'CONTRACT_DOC' | 'ADDENDUM_DOC' | 'PRICE_SHEET_DOC';
  title: string;
  supplier: SupplierRef;
  url: string;
  validFrom: string | Date | null;
  validTo: string | Date | null;
  /** id riêng của nguồn: contractId, addendumId, priceSheetId, seasonId, version… */
  ids: Record<string, string | number | boolean | null>;
  sections: DocumentSection[];
  /** Trang ảnh chưa đọc được chữ — chờ OCR (BE-AQA-02). */
  imagePages: number[];
  today: string;
}

/**
 * HĐ / phụ lục / bảng giá NCC gửi: mỗi trang một phần, giữ số trang và cờ `ocr` (trang đọc từ bản scan) trong
 * metadata của phần — metadata phần đè metadata chung khi chia đoạn.
 */
export function buildFileDoc(input: FileDocInput): SourceDoc | null {
  const sections = input.sections
    .filter((s) => clean(s.text))
    .map((s) => ({
      text: [
        `${input.title}${s.page ? ` · trang ${s.page}` : ''}${s.ocr ? ' · đọc từ bản scan' : ''}`,
        s.text.trim(),
      ].join('\n'),
      metadata: { ...(s.page ? { page: s.page } : {}), ocr: s.ocr === true },
    }));
  if (!sections.length && !input.imagePages.length) return null;
  return {
    title: input.title,
    metadata: {
      supplierId: input.supplier.id,
      supplierName: input.supplier.name,
      serviceCategory: input.supplier.serviceCategory,
      ...input.ids,
      validFrom: iso(input.validFrom),
      validTo: iso(input.validTo),
      expired: isExpired(input.validTo, input.today),
      url: input.url,
      ocr: sections.some((s) => s.metadata.ocr),
      ...(input.imagePages.length ? { pendingOcrPages: input.imagePages } : {}),
    },
    sections,
  };
}

export interface ServiceConditionInput {
  id: number;
  supplier: SupplierRef;
  serviceName: string | null;
  conditions: string | null;
  seasonName: string | null;
  marketName: string | null;
  contractNumber: string | null;
  validFrom: string | Date;
  validTo: string | Date;
  isActive: boolean;
  today: string;
}

/** Điều kiện của một giá: tên dịch vụ, NCC, mùa, phân khúc, hiệu lực. Không đưa con số giá (lấy qua tool). */
export function buildServiceConditionDoc(p: ServiceConditionInput): SourceDoc | null {
  if (!p.isActive || !clean(p.conditions)) return null;
  const title = `Điều kiện giá · ${p.supplier.name}${p.serviceName ? ` · ${clean(p.serviceName)}` : ''}`;
  const text = [
    title,
    ...line('Nhà cung cấp', p.supplier.name),
    ...line('Dịch vụ', p.serviceName),
    ...line('Mùa', p.seasonName),
    ...line('Phân khúc', p.marketName ?? 'Mọi phân khúc'),
    ...line('Hợp đồng', p.contractNumber),
    `Hiệu lực: ${iso(p.validFrom)} → ${iso(p.validTo)}`,
    `Điều kiện:\n${p.conditions!.trim()}`,
  ].join('\n');
  return {
    title,
    metadata: {
      supplierId: p.supplier.id,
      supplierName: p.supplier.name,
      serviceCategory: p.supplier.serviceCategory,
      servicePriceId: p.id,
      validFrom: iso(p.validFrom),
      validTo: iso(p.validTo),
      expired: isExpired(p.validTo, p.today),
    },
    sections: [{ text }],
  };
}

export interface SurveyInput {
  id: number;
  supplier: SupplierRef;
  status: string;
  surveyDate: string | Date;
  generalNote: string | null;
  reviewComment: string | null;
  scores: { name: string; score: number | null; note: string | null }[];
}

/** Khảo sát NCC đã nộp/duyệt: ghi chú chung, điểm + ghi chú từng tiêu chí, nhận xét người duyệt. */
export function buildSurveyDoc(s: SurveyInput): SourceDoc | null {
  if (s.status !== 'submitted' && s.status !== 'reviewed') return null;
  const date = iso(s.surveyDate);
  const title = `Khảo sát NCC · ${s.supplier.name} · ${date}`;
  const scores = s.scores
    .filter((c) => c.score != null || clean(c.note))
    .map(
      (c) =>
        `- ${clean(c.name)}: ${c.score != null ? `${c.score}/5` : 'chưa chấm'}${clean(c.note) ? ` — ${clean(c.note)}` : ''}`,
    );
  const text = [
    title,
    ...line('Ghi chú chung', s.generalNote),
    ...(scores.length ? ['Điểm theo tiêu chí:', ...scores] : []),
    ...line('Nhận xét khi duyệt', s.reviewComment),
  ].join('\n');
  return {
    title,
    metadata: {
      supplierId: s.supplier.id,
      supplierName: s.supplier.name,
      serviceCategory: s.supplier.serviceCategory,
      surveyId: s.id,
      surveyedAt: date,
      reviewed: s.status === 'reviewed',
    },
    sections: [{ text }],
  };
}

export interface FeedbackInput {
  id: number;
  quotationId: number;
  quotationNumber: string;
  tourName: string | null;
  market: string | null;
  nationality: string | null;
  recommendScore: number | null;
  bestComment: string | null;
  improveComment: string | null;
  respondentName: string | null;
  createdAt: string | Date;
  supplierIds: number[];
}

/**
 * Nhận xét của khách sau tour. Tên người trả lời không vào văn bản; email/điện thoại/tên trong nhận xét
 * được che (quyết định BE-AQA Q2). `restricted` để chỉ người xem được báo cáo phản hồi mới tìm thấy.
 */
export function buildFeedbackDoc(f: FeedbackInput): SourceDoc | null {
  if (!clean(f.bestComment) && !clean(f.improveComment)) return null;
  const names = f.respondentName ? [f.respondentName] : [];
  const hide = (s: string | null) => (clean(s) ? redact(s!.trim(), { names }).text : null);
  const title = `Phản hồi khách · ${f.quotationNumber}${f.tourName ? ` · ${clean(f.tourName)}` : ''}`;
  const text = [
    title,
    ...line('Thị trường', f.market),
    ...line('Quốc tịch', f.nationality),
    ...line('Điểm giới thiệu', f.recommendScore != null ? `${f.recommendScore}/10` : null),
    ...line('Khách thích nhất', hide(f.bestComment)),
    ...line('Cần cải thiện', hide(f.improveComment)),
  ].join('\n');
  return {
    title,
    metadata: {
      supplierIds: f.supplierIds,
      quotationId: f.quotationId,
      market: f.market,
      createdAt: iso(f.createdAt),
      restricted: 'FEEDBACK_REPORT',
    },
    sections: [{ text }],
  };
}

export interface VisaInput {
  id: number;
  supplier: SupplierRef;
  name: string;
  visaType: string | null;
  country: string | null;
  countryId: number | null;
  serviceLevel: string | null;
  serviceTier: string | null;
  serviceLocation: string | null;
  airportCode: string | null;
  processingDays: number | null;
  processNotes: string | null;
  exemptions: {
    nationality: string | null;
    nationalityCountryId: number | null;
    area: string;
    documentType: string;
    maxStayDays: number | null;
    note: string | null;
  }[];
}

const DOC_TYPE: Record<string, string> = { BORDER_PASS: 'giấy thông hành', OTHER: 'giấy tờ khác' };

/** Quy trình làm visa + các trường hợp miễn thị thực của nước làm visa. */
export function buildVisaDoc(v: VisaInput): SourceDoc | null {
  if (!clean(v.processNotes) && !v.exemptions.length) return null;
  const title = `Visa · ${clean(v.name)}${v.country ? ` · ${clean(v.country)}` : ''}`;
  const exemptions = v.exemptions.map(
    (e) =>
      `- ${e.nationality ?? 'Mọi quốc tịch'} vào ${e.area} bằng ${DOC_TYPE[e.documentType] ?? e.documentType}` +
      `${e.maxStayDays ? `, ở tối đa ${e.maxStayDays} ngày` : ''}${clean(e.note) ? ` (${clean(e.note)})` : ''}`,
  );
  const text = [
    title,
    ...line('Nhà cung cấp', v.supplier.name),
    ...line('Loại visa', v.visaType),
    ...line('Mức dịch vụ', [v.serviceLevel, v.serviceTier].filter(Boolean).join(' · ')),
    ...line('Nơi làm', [v.serviceLocation, v.airportCode].filter(Boolean).join(' · ')),
    ...line('Thời gian xử lý', v.processingDays != null ? `${v.processingDays} ngày` : null),
    ...(clean(v.processNotes) ? [`Quy trình:\n${v.processNotes!.trim()}`] : []),
    ...(exemptions.length ? ['Miễn thị thực:', ...exemptions] : []),
  ].join('\n');
  return {
    title,
    metadata: {
      supplierId: v.supplier.id,
      supplierName: v.supplier.name,
      serviceCategory: v.supplier.serviceCategory,
      visaServiceId: v.id,
      countryId: v.countryId,
      nationalityCountryIds: [
        ...new Set(v.exemptions.flatMap((e) => (e.nationalityCountryId ? [e.nationalityCountryId] : []))),
      ],
    },
    sections: [{ text }],
  };
}
