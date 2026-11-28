/* eslint-disable no-console -- script dòng lệnh */
// TESTSET 60 — Khảo sát & đánh giá NCC của nhân viên giá. Dữ liệu HƯ CẤU.
// Tạo QUA API THẬT (/surveys → submit → review) để điểm có trọng số và kết luận do app tự tính, và phiếu đã nộp
// được xếp việc index cho AI hỏi tài liệu (nguồn SURVEY_NOTE). Người khảo sát = nhân viên giá bộ phận phụ trách NCC,
// người nhận xét = Quản lý bộ phận đó. Cần API chạy và bộ 0–3 đã nạp. Chạy lại: NCC TS-* đã có phiếu → bỏ qua.
// Gỡ: db/testset/sql/60_surveys_down.sql.
import { api, db, one, supplierId } from './_lib.mjs';

// Bộ phận phụ trách: người khảo sát (nhân viên giá) và người nhận xét (Quản lý).
const DEPT = {
  KS: { staff: 'NV-LT', manager: 'QL-LT' },
  NH: { staff: 'NV-NH', manager: 'QL-NH' },
  CD: { staff: 'NV-NH', manager: 'QL-NH' },
  XE: { staff: 'NV-XV', manager: 'QL-XV' },
};

/**
 * Một phiếu: điểm 1–5 theo mã tiêu chí chung (null = không áp dụng cho loại NCC này), ghi chú từng tiêu chí,
 * tiêu chí riêng (custom), trạng thái cuối: draft | submitted | reviewed.
 */
const SURVEYS = [
  // ------------------------------------------------------------ Lưu trú
  {
    sup: 'TS-KS-01', date: '2025-10-14', status: 'reviewed',
    note: 'Khảo sát định kỳ 2025. Phòng sạch, vị trí tốt nhưng ăn sáng ít món, thang máy hay chờ lâu giờ cao điểm.',
    scores: { LOCATION: 5, ROOM: 3, CLEAN: 4, SERVICE: 3, BREAKFAST: 3, FACILITY: 3, SAFETY: 4, VALUE: 4 },
    notes: { BREAKFAST: 'Buffet sáng khoảng 25 món, thiếu món Hoa cho khách Đài Loan/Trung Quốc.', FACILITY: '2 thang máy cho 180 phòng.' },
    review: 'Đồng ý. Đề nghị KS bổ sung món Hoa buổi sáng trước mùa cao điểm; khảo sát lại sau 12 tháng.',
  },
  {
    sup: 'TS-KS-01', date: '2026-10-08', status: 'reviewed',
    note: 'Tái khảo sát 2026: KS đã thêm quầy món Hoa buổi sáng và thang máy thứ 3; phòng Deluxe hướng biển mới sửa.',
    scores: { LOCATION: 5, ROOM: 4, CLEAN: 4, SERVICE: 4, BREAKFAST: 4, FACILITY: 4, SAFETY: 4, VALUE: 4 },
    notes: { BREAKFAST: 'Có quầy cháo, dimsum, mì xào — khách đoàn Đài Loan phản hồi tốt.' },
    review: 'Cải thiện rõ so với 2025. Ưu tiên dùng cho đoàn Đài Loan 4★ khu vực Đà Nẵng.',
  },
  {
    sup: 'TS-KS-03', date: '2026-09-20', status: 'reviewed',
    note: 'Khách sạn 5★ ngay bãi Cháy, view vịnh đẹp; nhân viên nói được tiếng Trung. Gala bắt buộc dịp Noel – Tết giá cao.',
    scores: { LOCATION: 5, ROOM: 5, CLEAN: 5, SERVICE: 5, BREAKFAST: 4, FACILITY: 5, SAFETY: 4, VALUE: 4 },
    notes: { SERVICE: 'Lễ tân có 2 người nói tiếng Trung; check-in đoàn 30 khách dưới 15 phút.', VALUE: 'Giá cao nhất khu vực nhưng tương xứng; FOC 15+1.' },
    custom: [{ name: 'Bãi đỗ xe 45 chỗ', detail: 'Có chỗ đỗ xe đoàn trước sảnh', score: 5 }],
    review: 'Đề xuất dùng cho đoàn cao cấp Hạ Long. Lưu ý báo khách phụ thu Gala 24/12 và 31/12 khi chào giá.',
  },
  {
    sup: 'TS-KS-04', date: '2026-11-20', status: 'submitted',
    note: 'KS 3★ phố cổ, vị trí rất tiện đi bộ nhưng phòng nhỏ, đường vào hẹp xe 45 chỗ không vào được.',
    scores: { LOCATION: 5, ROOM: 2, CLEAN: 3, SERVICE: 4, BREAKFAST: 3, FACILITY: 2, SAFETY: 3, VALUE: 4 },
    notes: { ROOM: 'Phòng Standard ~16 m², không có cửa sổ ở tầng 2.', FACILITY: 'Không có phòng họp; thang máy nhỏ 6 người.', SAFETY: 'Lối thoát hiểm tầng 5 đang để đồ.' },
    custom: [{ name: 'Xe đoàn tiếp cận', detail: 'Xe 45 chỗ phải dừng ở Trần Quang Khải, đi bộ 300 m', score: 2 }],
  },
  {
    sup: 'TS-KS-07', date: '2026-08-15', status: 'reviewed',
    note: 'Nhiều phản ánh của đoàn tháng 6–7: điều hoà hỏng, nước nóng yếu, nhân viên ca đêm không xử lý được.',
    scores: { LOCATION: 4, ROOM: 2, CLEAN: 2, SERVICE: 2, BREAKFAST: 3, FACILITY: 2, SAFETY: 3, VALUE: 3 },
    notes: { ROOM: '6/20 phòng kiểm tra có điều hoà kêu to hoặc không lạnh.', CLEAN: 'Thảm hành lang ẩm mốc.', SERVICE: 'Ca đêm 1 nhân viên, không nói được tiếng Anh/Trung.' },
    review: 'Không đề xuất dùng tiếp. Không gia hạn hợp đồng 2027; chuyển đoàn Huế sang NCC khác.',
  },
  {
    sup: 'TS-KS-05', date: '2026-11-25', status: 'draft',
    note: 'Đang khảo sát dở — chưa xem khu villa và nhà hàng.',
    scores: { LOCATION: 5, ROOM: 4, CLEAN: 5, SERVICE: null, BREAKFAST: null, FACILITY: 4, SAFETY: null, VALUE: null },
  },
  // ------------------------------------------------------------ Nhà hàng (tiêu chí Phòng / Ăn sáng không áp dụng)
  {
    sup: 'TS-NH-04', date: '2026-10-05', status: 'reviewed',
    note: 'Buffet hải sản sức chứa 300 khách, phục vụ đoàn nhanh; giờ cao điểm trưa phải chờ bàn 10–15 phút.',
    scores: { LOCATION: 4, ROOM: null, CLEAN: 4, SERVICE: 3, BREAKFAST: null, FACILITY: 4, SAFETY: 4, VALUE: 4 },
    notes: { SERVICE: 'Đoàn > 40 khách cần báo trước 24 h để giữ khu riêng.' },
    custom: [{ name: 'Chất lượng món ăn', detail: 'Độ tươi hải sản, đa dạng món', score: 4 }],
    review: 'Dùng được cho đoàn phổ thông. Sale nhớ đặt khu riêng khi đoàn trên 40 khách.',
  },
  {
    sup: 'TS-NH-01', date: '2026-11-18', status: 'submitted',
    note: 'Nhà hàng view biển Mỹ Khê, set menu Việt – Hoa hợp khẩu vị khách Trung Quốc.',
    scores: { LOCATION: 5, ROOM: null, CLEAN: 5, SERVICE: 4, BREAKFAST: null, FACILITY: 4, SAFETY: 4, VALUE: 4 },
    custom: [{ name: 'Chất lượng món ăn', detail: 'Độ tươi hải sản, đa dạng món', score: 5 }],
  },
  // ------------------------------------------------------------ Cảnh điểm
  {
    sup: 'TS-CD-02', date: '2026-09-28', status: 'reviewed',
    note: 'Du thuyền ngày vịnh Hạ Long, tàu mới đóng 2024; áo phao đủ, có thuyết minh tiếng Trung.',
    scores: { LOCATION: 4, ROOM: null, CLEAN: 4, SERVICE: 4, BREAKFAST: null, FACILITY: 4, SAFETY: 5, VALUE: 4 },
    custom: [{ name: 'Hướng dẫn trên tàu', detail: 'Thuyết minh, ngôn ngữ', score: 4 }],
    review: 'Đề xuất dùng. Lịch tàu hay đổi khi có gió mùa — Sale báo khách điều kiện huỷ do thời tiết.',
  },
  // ------------------------------------------------------------ Xe (tiêu chí Phòng / Ăn sáng không áp dụng)
  {
    sup: 'TS-XE-01', date: '2026-10-20', status: 'reviewed',
    note: 'Đội xe 16–45 chỗ đời 2021–2024, tài xế đúng giờ; xe 45 chỗ cuối tuần hay hết.',
    scores: { LOCATION: null, ROOM: null, CLEAN: 4, SERVICE: 5, BREAKFAST: null, FACILITY: 4, SAFETY: 5, VALUE: 4 },
    custom: [
      { name: 'Đời xe', detail: 'Tuổi trung bình đội xe', score: 4 },
      { name: 'Tài xế', detail: 'Đúng giờ, thái độ, rành đường', score: 5 },
    ],
    review: 'Đề xuất dùng. Đặt xe 45 chỗ cuối tuần trước ít nhất 7 ngày.',
  },
  {
    sup: 'TS-XE-05', date: '2026-07-30', status: 'reviewed',
    note: 'Hai lần xe limousine đến trễ hơn 40 phút đón đoàn sân bay Vân Đồn; một xe hỏng điều hoà giữa đường.',
    scores: { LOCATION: null, ROOM: null, CLEAN: 3, SERVICE: 2, BREAKFAST: null, FACILITY: 2, SAFETY: 2, VALUE: 3 },
    notes: { SAFETY: 'Một xe chưa đăng kiểm lại đúng hạn.' },
    custom: [
      { name: 'Đời xe', detail: 'Tuổi trung bình đội xe', score: 2 },
      { name: 'Tài xế', detail: 'Đúng giờ, thái độ, rành đường', score: 2 },
    ],
    review: 'Không đề xuất. Ngừng hợp tác từ 09/2026.',
  },
];

async function main() {
  await db.connect();
  try {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM bbk_travel.surveys sv JOIN bbk_travel.supplier s ON s.id = sv.supplier_id
        WHERE s.code LIKE 'TS-%'`,
    );
    if (rows[0].n === SURVEYS.length) return console.log('  Khảo sát NCC TS-* đã có — bỏ qua');
    if (rows[0].n > 0)
      throw new Error(`NCC TS-* đang có ${rows[0].n}/${SURVEYS.length} phiếu (dở dang) — chạy 60_surveys_down.sql trước`);

    const criteria = new Map();
    for (const code of ['LOCATION', 'ROOM', 'CLEAN', 'SERVICE', 'BREAKFAST', 'FACILITY', 'SAFETY', 'VALUE'])
      criteria.set(code, String(await one('SELECT id FROM bbk_travel.survey_criteria WHERE code = $1', [code], `tiêu chí ${code}`)));

    const done = {};
    for (const [i, s] of SURVEYS.entries()) {
      const dept = DEPT[s.sup.split('-')[1]];
      const scores = [
        ...Object.entries(s.scores).map(([code, score]) => ({
          criterionId: criteria.get(code),
          score,
          ...(s.notes?.[code] ? { note: s.notes[code] } : {}),
        })),
        ...(s.custom ?? []).map((c, j) => ({
          criterionId: `crit-custom-ts-${i}-${j}`,
          score: c.score,
          criterionName: c.name,
          criterionDetail: c.detail,
          isCustom: true,
        })),
      ];
      const created = await api(dept.staff, 'POST', '/surveys', {
        supplierId: await supplierId(s.sup),
        surveyDate: s.date,
        generalNote: s.note,
        scores,
      });
      if (s.status !== 'draft') await api(dept.staff, 'POST', `/surveys/${created.id}/submit`);
      if (s.status === 'reviewed') await api(dept.manager, 'POST', `/surveys/${created.id}/review`, { comment: s.review });
      done[s.status] = (done[s.status] ?? 0) + 1;
    }
    console.log(
      `  ${SURVEYS.length} phiếu khảo sát: ${done.reviewed ?? 0} đã nhận xét · ${done.submitted ?? 0} chờ Quản lý · ${done.draft ?? 0} nháp`,
    );
  } finally {
    await db.end();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
