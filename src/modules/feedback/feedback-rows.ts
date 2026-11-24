import { createHash } from 'node:crypto';
import { FEEDBACK_FIELDS, type FeedbackCriterionDef, type FeedbackFieldCode } from './feedback-criteria.js';

export type FeedbackSource = 'GOOGLE_FORM' | 'WENJUANXING';

/** ok: nhập được · no_tour_code: thiếu mã tour, Sale chọn gán tay · other_tour: mã của tour khác · invalid: lỗi dữ liệu. */
export type FeedbackRowStatus = 'ok' | 'no_tour_code' | 'other_tour' | 'invalid';

export interface ParsedFeedbackRow {
  /** Số dòng trong file (dòng tiêu đề là 1). */
  rowNumber: number;
  status: FeedbackRowStatus;
  errors: string[];
  tourCode: string | null;
  submittedAtText: string | null;
  respondentName: string | null;
  nationality: string | null;
  recommendScore: number | null;
  bestComment: string | null;
  improveComment: string | null;
  contactConsent: boolean | null;
  ratings: Record<string, number>;
  responseHash: string;
}

export interface MappedFeedbackFile {
  rows: ParsedFeedbackRow[];
  /** Mã tiêu chí đang bật nhưng không có cột trong file (form dựng thiếu câu hỏi). */
  missingCriteria: string[];
}

const FIELD_CODES = new Set<string>(FEEDBACK_FIELDS.map((f) => f.code));
/** Cột thời điểm gửi: Google Form (EN/VI) và 问卷星. */
const SUBMITTED_AT_HEADER = /^(timestamp|dấu thời gian|提交答卷时间|提交时间|答题时间)$/i;
// Không dùng \b: trong JS \b chỉ hiểu chữ ASCII nên "是" không khớp. Chặn chữ cái/số đứng ngay sau thay thế.
const CONSENT_YES = /^(có|co|yes|y|是|同意|true|1)(?![\p{L}\p{N}])/iu;
const CONSENT_NO = /^(không|khong|no|n|否|不同意|false|0)(?![\p{L}\p{N}])/iu;

const codeOf = (header: string) => /\[([A-Z][A-Z0-9_]*)\]/.exec(header)?.[1] ?? null;
const textOrNull = (v: string | undefined) => (v && v.trim() !== '' ? v.trim() : null);
/** Lấy số nguyên đầu tiên trong ô: "5", "5分", "5 - Rất tốt" đều ra 5. */
const intOf = (v: string) => {
  const m = /-?\d+/.exec(v);
  return m ? Number(m[0]) : null;
};

export function mapFeedbackRows(
  table: string[][],
  source: FeedbackSource,
  quotationNumber: string,
  /** Mọi tiêu chí trong DB, kể cả đã tắt: file cũ có cột tiêu chí đã tắt vẫn nhập được điểm. */
  criteria: FeedbackCriterionDef[],
): MappedFeedbackFile | { error: string } {
  const [header, ...body] = table;
  if (!header) return { error: 'File trống' };

  const criterionCodes = new Set(criteria.map((c) => c.code));
  const criterionCol = new Map<string, number>();
  const fieldCol = new Map<FeedbackFieldCode, number>();
  let submittedAtCol: number | null = null;
  for (const [i, h] of header.entries()) {
    const code = codeOf(h);
    if (code && criterionCodes.has(code)) criterionCol.set(code, i);
    else if (code && FIELD_CODES.has(code)) fieldCol.set(code as FeedbackFieldCode, i);
    else if (SUBMITTED_AT_HEADER.test(h.trim())) submittedAtCol = i;
  }
  if (criterionCol.size === 0)
    return { error: 'File không có cột tiêu chí nào theo mẫu "[MÃ] …" (vd "[GUIDE] Hướng dẫn viên …")' };

  const missingCriteria = criteria.filter((c) => c.isActive && !criterionCol.has(c.code)).map((c) => c.code);
  const target = quotationNumber.trim().toUpperCase();

  const rows = body.map((cells, idx): ParsedFeedbackRow => {
    const field = (code: FeedbackFieldCode) => {
      const i = fieldCol.get(code);
      return i === undefined ? null : textOrNull(cells[i]);
    };
    const errors: string[] = [];

    const ratings: ParsedFeedbackRow['ratings'] = {};
    for (const [code, i] of criterionCol) {
      const raw = textOrNull(cells[i]);
      if (raw === null) continue;
      const n = intOf(raw);
      if (n === null || n < 1 || n > 5) errors.push(`${code}: điểm "${raw}" không nằm trong 1–5`);
      else ratings[code] = n;
    }

    const recommendRaw = field('RECOMMEND');
    let recommendScore: number | null = null;
    if (recommendRaw !== null) {
      recommendScore = intOf(recommendRaw);
      if (recommendScore === null || recommendScore < 0 || recommendScore > 10) {
        errors.push(`RECOMMEND: "${recommendRaw}" không nằm trong 0–10`);
        recommendScore = null;
      }
    }

    const consentRaw = field('CONSENT');
    const contactConsent =
      consentRaw === null ? null : CONSENT_YES.test(consentRaw) ? true : CONSENT_NO.test(consentRaw) ? false : null;

    const tourCode = field('TOUR_CODE');
    const submittedAtText = submittedAtCol === null ? null : textOrNull(cells[submittedAtCol]);
    // Băm theo nội dung đã nhận diện (không theo cột thừa như 序号/IP) để file xuất lại vẫn nhận ra trùng.
    const mapped = [
      submittedAtText,
      tourCode,
      ...[...criterionCol.values(), ...fieldCol.values()].map((i) => (cells[i] ?? '').trim()),
    ];
    const responseHash = createHash('sha256').update(JSON.stringify([source, mapped])).digest('hex');

    const status: FeedbackRowStatus =
      errors.length > 0
        ? 'invalid'
        : tourCode === null
          ? 'no_tour_code'
          : tourCode.toUpperCase() !== target
            ? 'other_tour'
            : 'ok';

    return {
      rowNumber: idx + 2,
      status,
      errors,
      tourCode,
      submittedAtText,
      respondentName: field('NAME'),
      nationality: field('NATIONALITY'),
      recommendScore,
      bestComment: field('BEST'),
      improveComment: field('IMPROVE'),
      contactConsent,
      ratings,
      responseHash,
    };
  });

  return { rows, missingCriteria };
}
