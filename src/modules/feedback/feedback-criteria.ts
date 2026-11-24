/**
 * Bộ câu hỏi feedback dùng chung mọi tour (UC-D04). Một Google Form + một 问卷星, cùng câu hỏi, cùng thứ tự.
 * Mỗi tiêu đề câu hỏi bắt đầu bằng mã trong ngoặc vuông, vd "[GUIDE] Hướng dẫn viên / …": import CSV (UC-D06)
 * nhận cột theo mã này nên sửa chữ hiển thị không làm hỏng import.
 *
 * - Tiêu chí chấm 1–5: quản lý trong DB (bảng feedback_criterion, Cấu hình › Feedback).
 * - Câu hỏi cố định dưới đây: không đổi được vì import phụ thuộc vào chúng.
 */
export interface FeedbackLabel {
  vi: string;
  en: string;
  zh: string;
}

/** Tiêu chí chấm 1–5 như đọc từ DB. */
export interface FeedbackCriterionDef {
  code: string;
  label: FeedbackLabel;
  isActive: boolean;
}

/** Câu hỏi không chấm điểm. TOUR_CODE được QR điền sẵn bằng số báo giá (quotation_number). */
export const FEEDBACK_FIELDS = [
  { code: 'TOUR_CODE', label: { vi: 'Mã tour', en: 'Tour code', zh: '团号' } },
  { code: 'NAME', label: { vi: 'Họ tên', en: 'Full name', zh: '姓名' } },
  { code: 'NATIONALITY', label: { vi: 'Quốc tịch', en: 'Nationality', zh: '国籍' } },
  {
    code: 'RECOMMEND',
    label: {
      vi: 'Bạn có giới thiệu chúng tôi cho người khác không? (0–10)',
      en: 'How likely are you to recommend us? (0–10)',
      zh: '您向他人推荐我们的可能性有多大？(0–10)',
    },
  },
  { code: 'BEST', label: { vi: 'Điều bạn hài lòng nhất', en: 'What you liked most', zh: '最满意的地方' } },
  { code: 'IMPROVE', label: { vi: 'Điều cần cải thiện', en: 'What we should improve', zh: '需要改进的地方' } },
  {
    code: 'CONSENT',
    label: { vi: 'Đồng ý để chúng tôi liên hệ lại', en: 'May we contact you?', zh: '是否同意我们与您联系' },
  },
] as const satisfies readonly { code: string; label: FeedbackLabel }[];

export type FeedbackFieldCode = (typeof FEEDBACK_FIELDS)[number]['code'];

/** Mã đã dành cho câu hỏi cố định: tiêu chí mới không được trùng. */
export const RESERVED_CODES: ReadonlySet<string> = new Set(FEEDBACK_FIELDS.map((f) => f.code));

/** Placeholder trong link điền sẵn của form; hệ thống thay bằng số báo giá. */
export const TOUR_CODE_PLACEHOLDER = 'MATOUR';

/** Tiêu đề câu hỏi đúng chuẩn để dán vào form: "[MÃ] Việt / English / 中文". */
export const questionTitle = (q: { code: string; label: FeedbackLabel }) =>
  `[${q.code}] ${q.label.vi} / ${q.label.en} / ${q.label.zh}`;
