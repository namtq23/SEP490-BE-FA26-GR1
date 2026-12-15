/*
 * Lịch sử 01/2025 – 11/2026: số đoàn đã đi theo (tour mẫu × thị trường) và các QUY LUẬT feedback cài sẵn.
 * Mỗi quy luật là một "sự thật" mà AI phải tìm ra từ feedback (xem out/answer-key.json và KICH-BAN-DEMO.md).
 */
import type { MarketKey } from './markets.js';
import type { Aspect } from './phrases.js';

export const HISTORY_FROM = '2025-01-06';
export const HISTORY_TO = '2026-11-20';

/** [tour mẫu, thị trường, số đoàn đã đi xong] */
export const VOLUME: [string, MarketKey, number][] = [
  ['T01', 'CN', 22], ['T01', 'IN', 12], ['T01', 'TW', 8], ['T01', 'KR', 6], ['T01', 'JP', 2], ['T01', 'SG', 4],
  ['T02', 'IN', 10], ['T02', 'CN', 4], ['T02', 'MY', 2],
  ['T03', 'CN', 14], ['T03', 'KR', 10], ['T03', 'TW', 6], ['T03', 'HKMO', 3],
  ['T04', 'KR', 8], ['T04', 'CN', 6], ['T04', 'SG', 4],
  ['T05', 'CN', 6], ['T05', 'KR', 4], ['T05', 'IN', 3],
  ['T06', 'TW', 10], ['T06', 'CN', 6], ['T06', 'HKMO', 2],
  ['T07', 'TW', 7], ['T07', 'KR', 5], ['T07', 'SG', 3],
  ['T08', 'CN', 5], ['T08', 'TW', 4],
  ['T09', 'MY', 8], ['T09', 'SG', 3],
  ['T10', 'CN', 12],
  ['T11', 'CN', 16], ['T11', 'KR', 14], ['T11', 'TW', 6], ['T11', 'HKMO', 3],
  ['T12', 'KR', 8], ['T12', 'CN', 8], ['T12', 'TW', 5],
  ['T13', 'TW', 6], ['T13', 'CN', 5],
  ['T14', 'KR', 12],
  ['T15', 'IN', 9],
  ['T16', 'MY', 9], ['T16', 'SG', 2],
  ['T17', 'CN', 10], ['T17', 'KR', 6],
  ['T18', 'CN', 10], ['T18', 'KR', 6], ['T18', 'TW', 5], ['T18', 'HKMO', 2],
  ['T19', 'CN', 6], ['T19', 'KR', 4], ['T19', 'TW', 4],
  ['T20', 'TW', 12], ['T20', 'CN', 4],
  ['T21', 'TW', 4], ['T21', 'CN', 4],
  ['T22', 'TW', 6], ['T22', 'CN', 5], ['T22', 'KR', 3],
  ['T23', 'CN', 6], ['T23', 'TW', 5], ['T23', 'SG', 4], ['T23', 'KR', 3],
  ['T24', 'KR', 4], ['T24', 'CN', 4],
  ['T25', 'MY', 7],
  ['T26', 'KR', 8], ['T26', 'CN', 6], ['T26', 'TW', 4],
  ['T27', 'CN', 4], ['T27', 'SG', 3],
  ['T28', 'IN', 6],
  ['T29', 'KR', 4], ['T29', 'CN', 4],
  ['T30', 'SG', 3], ['T30', 'TW', 3],
  ['T31', 'TW', 6], ['T31', 'HKMO', 2],
  ['T32', 'KR', 6],
  ['T34', 'CN', 4], ['T34', 'KR', 4],
  ['T35', 'KR', 4], ['T35', 'SG', 2],
  ['T36', 'CN', 4], ['T36', 'SG', 3], ['T36', 'IN', 2],
];
/** Báo giá lịch sử không thành (huỷ / lưu trữ) — chỉ để danh sách báo giá có độ dày. */
export const LOST_QUOTES = 90;

export interface Rule {
  id: string;
  /** Mô tả "sự thật" để in vào đáp án và kịch bản demo. */
  truth: string;
  markets: MarketKey[] | 'ALL';
  targets: string[]; // khoá dịch vụ (QN-R1…) hoặc 'TOUR'
  aspect: Aspect;
  pol: 1 | -1;
  p: number;
  int: [number, number];
  variant?: 'halal' | 'jain' | 'seafood' | 'tour';
  templates?: string[];
  from?: string;
  to?: string;
}
const r = (id: string, truth: string, markets: Rule['markets'], targets: string[], aspect: Aspect, pol: 1 | -1, p: number, int: [number, number] = [2, 3], extra: Partial<Rule> = {}): Rule =>
  ({ id, truth, markets, targets, aspect, pol, p, int, ...extra });

const NON_VEG_IN = ['HN-R1', 'HN-R2', 'HN-R6', 'NB-R1', 'NB-R3', 'QN-R4', 'QN-R5', 'DN-R1', 'DN-R2', 'DN-R5', 'DN-R7', 'SG-R1', 'SG-R4', 'CT-R1', 'NT-R1', 'NT-R2', 'LC-R1', 'LC-R2'];
const NON_HALAL = ['QN-R1', 'QN-R4', 'QN-R5', 'DN-R1', 'DN-R2', 'DN-R5', 'DN-R7', 'HN-R1', 'HN-R2', 'HN-R6', 'SG-R1', 'SG-R4', 'NT-R1', 'NT-R2', 'CT-R1', 'PQ-R1', 'PQ-R3', 'NB-R1', 'NB-R3'];

export const RULES: Rule[] = [
  /* ★ Kịch bản 1 — Ấn Độ chê, Trung Quốc khen cùng tour T01 */
  r('IN-QN-R1-DIET', 'Khách Ấn chê nhà hàng Hải Sản Vịnh Ngọc (Hạ Long) không có món chay', ['IN'], ['QN-R1'], 'FOOD_DIETARY', -1, 0.6, [2, 3]),
  r('IN-NB-A2-PACE', 'Khách Ấn chê leo 500 bậc Hang Múa quá sức người lớn tuổi', ['IN'], ['NB-A2'], 'PACE', -1, 0.45, [2, 3]),
  r('IN-QN-A4-SHOP', 'Khách Ấn khó chịu khi bị dừng ở trung tâm ngọc trai', ['IN'], ['QN-A4'], 'SHOPPING', -1, 0.35, [2, 3]),
  r('IN-T01-PACE', 'Khách Ấn thấy lịch trình T01/T10 quá dày', ['IN'], ['TOUR'], 'PACE', -1, 0.2, [1, 2], { variant: 'tour', templates: ['T01', 'T10'] }),
  r('CN-QN-R1-TASTE', 'Khách Trung Quốc khen hải sản Vịnh Ngọc', ['CN'], ['QN-R1'], 'FOOD_TASTE', 1, 0.5, [2, 3], { variant: 'seafood' }),
  r('CN-QN-A4-SHOP', 'Khách Trung Quốc thích điểm ngọc trai/làng nghề', ['CN'], ['QN-A4', 'HN-A6', 'DN-A5', 'NT-A5'], 'SHOPPING', 1, 0.3, [1, 2]),
  r('CN-NB-A2-VIEW', 'Khách Trung Quốc khen view Hang Múa', ['CN'], ['NB-A2'], 'ATTRACTION', 1, 0.25, [2, 3]),
  r('ALL-QN-A1', 'Du thuyền Hạ Long được mọi thị trường khen', 'ALL', ['QN-A1'], 'ATTRACTION', 1, 0.35, [2, 3]),
  /* ★ Phương án thay thế mà AI phải đề xuất cho khách Ấn */
  r('IN-VEG-REST', 'Khách Ấn khen các nhà hàng chay/Ấn Độ (Bồ Đề, Masala, Tâm An, Spice Route, Bái Đính Viên…)', ['IN'], ['QN-R2', 'QN-R3', 'HN-R3', 'HN-R4', 'NB-R2', 'DN-R4', 'DN-R6', 'SG-R3', 'SG-R5', 'CT-R2'], 'FOOD_DIETARY', 1, 0.45, [2, 3]),
  r('IN-JAIN', 'Khách Ấn đánh giá cao món Jain ở Masala Hạ Long và Saffron', ['IN'], ['QN-R3', 'SG-R3'], 'FOOD_DIETARY', 1, 0.2, [3, 3], { variant: 'jain' }),
  r('IN-NB-A3-PACE', 'Khách Ấn khen chùa Bái Đính có xe điện, hợp người lớn tuổi', ['IN'], ['NB-A3'], 'PACE', 1, 0.4, [2, 3]),
  r('IN-NONVEG', 'Khách Ấn phàn nàn thiếu món chay ở các nhà hàng thường', ['IN'], NON_VEG_IN, 'FOOD_DIETARY', -1, 0.18, [1, 2]),
  /* Khách Trung Quốc chê nhà hàng chay nhạt → khác biệt giữa thị trường */
  r('CN-VEG-BLAND', 'Khách Trung Quốc chê món chay nhạt (Bồ Đề, Bái Đính Viên, Tâm An)', ['CN'], ['QN-R2', 'NB-R2', 'HN-R3'], 'FOOD_TASTE', -1, 0.4, [1, 2]),
  r('CN-SEAFOOD', 'Khách Trung Quốc khen các nhà hàng hải sản', ['CN'], ['QN-R5', 'HN-R2', 'NT-R1', 'PQ-R1'], 'FOOD_TASTE', 1, 0.3, [2, 3], { variant: 'seafood' }),
  r('CN-DN-R2', 'Khách Trung Quốc khen buffet Hoa Hạ Đà Nẵng', ['CN'], ['DN-R2'], 'FOOD_TASTE', 1, 0.35, [2, 3]),
  /* ★ Kịch bản 2 — khách Đài Loan lớn tuổi: sợ leo bậc, thích nhịp chậm */
  r('TW-WALK', 'Khách Đài Loan chê các điểm phải đi bộ/leo nhiều (Cát Cát, Fansipan, Hang Múa, Đại Nội, Ngũ Hành Sơn, Datanla)', ['TW', 'HKMO'], ['LC-A2', 'LC-A1', 'NB-A2', 'HU-A1', 'DN-A3', 'DL-A3'], 'PACE', -1, 0.38, [2, 3]),
  r('TW-EASY', 'Khách Đài Loan khen điểm nhẹ nhàng (Mường Hoa, vườn hoa Đà Lạt, Tràng An, Linh Ứng)', ['TW', 'HKMO'], ['LC-A4', 'DL-A1', 'NB-A1', 'DN-A4'], 'PACE', 1, 0.33, [2, 3]),
  r('TW-ATTR', 'Khách Đài Loan thích thuyền rồng sông Hương, tắm bùn, đồi chè', ['TW', 'HKMO'], ['HU-A4', 'NT-A4', 'DL-A4'], 'ATTRACTION', 1, 0.35, [2, 3]),
  r('TW-SAPA-ROAD', 'Khách Đài Loan chê chặng xe Hà Nội – Sa Pa quá dài', ['TW', 'HKMO'], ['V-HN-LC', 'V-LC-HN'], 'TRANSPORT', -1, 0.28, [2, 3]),
  r('TW-T06-PACE', 'Khách Đài Loan thấy T06/T08 quá dồn dập', ['TW'], ['TOUR'], 'PACE', -1, 0.25, [2, 2], { variant: 'tour', templates: ['T06', 'T08'] }),
  r('TW-FOOD', 'Khách Đài Loan khen lẩu gà Đà Lạt và hải sản Hòn Chồng', ['TW', 'HKMO'], ['DL-R1', 'NT-R1'], 'FOOD_TASTE', 1, 0.3, [2, 3]),
  /* Kịch bản 3 — Hàn Quốc */
  r('KR-BUFFET', 'Khách Hàn chê buffet Hoa Hạ Đà Nẵng không hợp khẩu vị', ['KR'], ['DN-R2'], 'FOOD_TASTE', -1, 0.45, [2, 3]),
  r('KR-BBQ', 'Khách Hàn khen BBQ Seoul Garden', ['KR'], ['DN-R7'], 'FOOD_TASTE', 1, 0.5, [2, 3]),
  r('KR-DN-ATTR', 'Khách Hàn khen Bà Nà, Hội An, rừng dừa, 3 đảo, lặn biển', ['KR'], ['DN-A1', 'DN-A2', 'DN-A6', 'NT-A2', 'PQ-A2'], 'ATTRACTION', 1, 0.35, [2, 3]),
  r('KR-SHOP', 'Khách Hàn không thích điểm mua sắm', ['KR'], ['QN-A4', 'DN-A5', 'NT-A5', 'HN-A6'], 'SHOPPING', -1, 0.35, [2, 3]),
  /* Kịch bản 4 — Malaysia cần halal */
  r('MY-HALAL', 'Khách Malaysia khen nhà hàng halal', ['MY'], ['HN-R5', 'DN-R3', 'SG-R2'], 'FOOD_DIETARY', 1, 0.5, [2, 3], { variant: 'halal' }),
  r('MY-VEG-OK', 'Khách Malaysia chấp nhận nhà hàng chay', ['MY'], ['QN-R2', 'QN-R3', 'DN-R6', 'CT-R2', 'HN-R3'], 'FOOD_DIETARY', 1, 0.2, [1, 2]),
  r('MY-NONHALAL', 'Khách Malaysia chê nhà hàng không halal', ['MY'], NON_HALAL, 'FOOD_DIETARY', -1, 0.42, [2, 3], { variant: 'halal' }),
  /* ★ Kịch bản 5 — khách sạn có vấn đề ở mọi thị trường */
  r('ALL-NT-H2', 'Khách sạn Sea Pearl Nha Trang bị chê phòng cũ, điều hòa ồn (mọi thị trường)', 'ALL', ['NT-H2'], 'HOTEL_QUALITY', -1, 0.42, [2, 3]),
  r('ALL-NT-GOOD', 'Trần Phú Seaview và Cam Ranh Azure được khen', 'ALL', ['NT-H3', 'NT-H4'], 'HOTEL_QUALITY', 1, 0.3, [2, 3]),
  r('ALL-DN-H1', 'Khách sạn 3 sao Mỹ Khê Blue bị chê', 'ALL', ['DN-H1'], 'HOTEL_QUALITY', -1, 0.35, [2, 3]),
  /* ★ Kịch bản 6 — nhà hàng đã cải thiện (độ mới của dữ liệu) */
  r('DN-R1-OLD', 'Trước 04/2026: Biển Xanh Mỹ Khê bị chê hải sản không tươi', 'ALL', ['DN-R1'], 'FOOD_QUALITY', -1, 0.38, [2, 2], { to: '2026-03-31' }),
  r('DN-R1-NEW', 'Từ 04/2026: Biển Xanh Mỹ Khê sửa sang, được khen sạch và tươi', 'ALL', ['DN-R1'], 'FOOD_QUALITY', 1, 0.55, [2, 3], { from: '2026-04-01' }),
  /* Nền */
  r('JP-LIKE', 'Khách Nhật thích du thuyền và múa rối', ['JP'], ['QN-A1', 'HN-A4'], 'ATTRACTION', 1, 0.4, [2, 3]),
  r('SG-LIKE', 'Khách Singapore thích Bà Nà và du thuyền sông Sài Gòn', ['SG'], ['DN-A1', 'SG-A5'], 'ATTRACTION', 1, 0.3, [2, 3]),
  r('ALL-QN-NB-ROAD', 'Chặng Hạ Long – Ninh Bình dài, đường xấu', 'ALL', ['V-QN-NB'], 'TRANSPORT', -1, 0.3, [2, 3]),
];
