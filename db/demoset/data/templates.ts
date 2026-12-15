/*
 * 36 tour mẫu (ACTIVE, không có báo giá) — gốc cho gợi ý tour và cho các bản sao QG- của lịch sử.
 * Mỗi ngày: khu vực, khách sạn (đêm đó), bữa trưa/tối, điểm tham quan, tuyến xe.
 */
import type { AreaKey } from './catalog.js';

export interface DayDef { area: AreaKey; title: string; desc: string; h?: string; l?: string; d?: string; a: string[]; v: string[] }
export interface TemplateDef { key: string; name: string; desc: string; seller: 'SALE-01' | 'SALE-02'; days: DayDef[] }

const D = (area: AreaKey, title: string, desc: string, o: Partial<Omit<DayDef, 'area' | 'title' | 'desc'>> = {}): DayDef =>
  ({ area, title, desc, a: o.a ?? [], v: o.v ?? [], ...(o.h ? { h: o.h } : {}), ...(o.l ? { l: o.l } : {}), ...(o.d ? { d: o.d } : {}) });

/* Khối ngày dùng lại */
const HN_ARR = (h: string, d = 'HN-R1') => D('HN', 'Đón sân bay Nội Bài – Hà Nội', 'Đón khách tại sân bay, nhận phòng, dạo hồ Hoàn Kiếm buổi tối.', { h, d, a: ['HN-A1'], v: ['V-HN-AIR'] });
const HN_CITY = (h: string, l = 'HN-R1', d = 'HN-R6', a = ['HN-A3', 'HN-A2', 'HN-A5', 'HN-A4']) =>
  D('HN', 'Hà Nội: Lăng Bác – Văn Miếu – phố cổ', 'Tham quan Lăng Chủ tịch Hồ Chí Minh, Văn Miếu, dạo phố cổ bằng xích lô, tối xem múa rối nước.', { h, l, d, a, v: ['V-HN-CITY'] });

export const TEMPLATES: TemplateDef[] = [
  {
    key: 'T01', seller: 'SALE-01', name: 'Hà Nội – Hạ Long – Ninh Bình 5N4Đ (hải sản, Hang Múa)',
    desc: 'Tour miền Bắc kinh điển 5 ngày 4 đêm: Hà Nội, du thuyền vịnh Hạ Long với bữa hải sản Vịnh Ngọc, Tràng An và leo Hang Múa ở Ninh Bình, ghé trung tâm ngọc trai.',
    days: [
      HN_ARR('HN-H2'),
      HN_CITY('HN-H2'),
      D('QN', 'Hà Nội – Hạ Long: du thuyền vịnh', 'Đi Hạ Long, du thuyền 4 giờ thăm hang Sửng Sốt, đảo Ti Tốp, trưa hải sản tại nhà hàng Vịnh Ngọc, chiều ghé trung tâm ngọc trai.', { h: 'QN-H2', l: 'QN-R1', d: 'QN-R4', a: ['QN-A1', 'QN-A2', 'QN-A3', 'QN-A4'], v: ['V-HN-QN'] }),
      D('NB', 'Hạ Long – Ninh Bình: Tràng An – Hang Múa', 'Đi Ninh Bình, đi thuyền Tràng An, chiều leo 500 bậc Hang Múa ngắm toàn cảnh Tam Cốc.', { h: 'NB-H2', l: 'NB-R1', d: 'NB-R3', a: ['NB-A1', 'NB-A2'], v: ['V-QN-NB'] }),
      D('HN', 'Ninh Bình – Hà Nội – tiễn sân bay', 'Về Hà Nội, mua sắm, ra sân bay.', { l: 'HN-R1', v: ['V-NB-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T02', seller: 'SALE-02', name: 'Hà Nội – Hạ Long – Ninh Bình 5N4Đ (thực đơn chay, Bái Đính)',
    desc: 'Phiên bản cho khách ăn chay và khách lớn tuổi: nhà hàng chay/Ấn Độ ở mọi điểm, du thuyền Hạ Long, chùa Bái Đính có xe điện thay Hang Múa, không ghé điểm mua sắm.',
    days: [
      HN_ARR('HN-H2', 'HN-R4'),
      HN_CITY('HN-H2', 'HN-R3', 'HN-R4', ['HN-A3', 'HN-A2', 'HN-A5']),
      D('QN', 'Hà Nội – Hạ Long: du thuyền vịnh', 'Du thuyền vịnh Hạ Long, trưa chay tại nhà hàng Bồ Đề, tối món Ấn tại Masala.', { h: 'QN-H2', l: 'QN-R2', d: 'QN-R3', a: ['QN-A1', 'QN-A2'], v: ['V-HN-QN'] }),
      D('NB', 'Hạ Long – Ninh Bình: Tràng An – Bái Đính', 'Đi thuyền Tràng An, chiều viếng chùa Bái Đính bằng xe điện.', { h: 'NB-H2', l: 'NB-R2', d: 'NB-R2', a: ['NB-A1', 'NB-A3'], v: ['V-QN-NB'] }),
      D('HN', 'Ninh Bình – Hà Nội – tiễn sân bay', 'Về Hà Nội, ra sân bay.', { l: 'HN-R3', v: ['V-NB-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T03', seller: 'SALE-01', name: 'Hà Nội – Hạ Long 4N3Đ cổ điển',
    desc: 'Hà Nội 2 đêm, Hạ Long 1 đêm, du thuyền và đảo Ti Tốp.',
    days: [
      HN_ARR('HN-H3'),
      HN_CITY('HN-H3'),
      D('QN', 'Hà Nội – Hạ Long', 'Du thuyền vịnh, hang Sửng Sốt, đảo Ti Tốp, trưa trên du thuyền.', { h: 'QN-H3', l: 'QN-R5', d: 'QN-R4', a: ['QN-A1', 'QN-A2', 'QN-A3'], v: ['V-HN-QN'] }),
      D('HN', 'Hạ Long – Hà Nội – tiễn sân bay', 'Về Hà Nội, ghé Bát Tràng, ra sân bay.', { l: 'HN-R1', a: ['HN-A6'], v: ['V-QN-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T04', seller: 'SALE-02', name: 'Hà Nội – Hạ Long 3N2Đ nghỉ đêm trên vịnh',
    desc: 'Tour ngắn: Hà Nội 1 đêm, khách sạn 5 sao Hạ Long, du thuyền.',
    days: [
      HN_ARR('HN-H4', 'HN-R2'),
      D('QN', 'Hà Nội – Hạ Long', 'Du thuyền vịnh Hạ Long, Sun World buổi tối.', { h: 'QN-H4', l: 'QN-R5', d: 'QN-R1', a: ['QN-A1', 'QN-A5'], v: ['V-HN-QN'] }),
      D('HN', 'Hạ Long – Hà Nội – tiễn sân bay', 'Về Hà Nội, ra sân bay.', { l: 'HN-R1', v: ['V-QN-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T05', seller: 'SALE-01', name: 'Hà Nội – Ninh Bình 3N2Đ',
    desc: 'Hà Nội, Tràng An, Hoa Lư, Tam Cốc.',
    days: [
      HN_ARR('HN-H2'),
      D('NB', 'Hà Nội – Ninh Bình', 'Cố đô Hoa Lư, thuyền Tam Cốc, tối dê núi.', { h: 'NB-H1', l: 'NB-R3', d: 'NB-R1', a: ['NB-A5', 'NB-A4'], v: ['V-HN-NB'] }),
      D('HN', 'Ninh Bình – Hà Nội – tiễn sân bay', 'Thuyền Tràng An, về Hà Nội.', { l: 'NB-R3', a: ['NB-A1'], v: ['V-NB-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T06', seller: 'SALE-02', name: 'Hà Nội – Sa Pa – Hạ Long 6N5Đ (Fansipan, bản Cát Cát)',
    desc: 'Tây Bắc và vịnh Hạ Long: cáp treo Fansipan, đi bộ bản Cát Cát, du thuyền Hạ Long.',
    days: [
      HN_ARR('HN-H2'),
      D('LC', 'Hà Nội – Sa Pa: bản Cát Cát', 'Cao tốc lên Sa Pa, chiều đi bộ bản Cát Cát, tối chợ đêm.', { h: 'LC-H2', l: 'LC-R2', d: 'LC-R1', a: ['LC-A2', 'LC-A3'], v: ['V-HN-LC'] }),
      D('LC', 'Sa Pa: chinh phục Fansipan', 'Cáp treo Fansipan, leo bậc lên đỉnh.', { h: 'LC-H2', l: 'LC-R2', d: 'LC-R1', a: ['LC-A1'], v: ['V-LC-CITY'] }),
      D('HN', 'Sa Pa – Hà Nội', 'Về Hà Nội, tối múa rối nước.', { h: 'HN-H2', d: 'HN-R6', a: ['HN-A4'], v: ['V-LC-HN'] }),
      D('QN', 'Hà Nội – Hạ Long', 'Du thuyền vịnh Hạ Long.', { h: 'QN-H2', l: 'QN-R5', d: 'QN-R4', a: ['QN-A1', 'QN-A2'], v: ['V-HN-QN'] }),
      D('HN', 'Hạ Long – Hà Nội – tiễn sân bay', 'Về Hà Nội, ra sân bay.', { l: 'HN-R1', v: ['V-QN-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T07', seller: 'SALE-01', name: 'Hà Nội – Sa Pa 4N3Đ (Mường Hoa nhẹ nhàng)',
    desc: 'Sa Pa nhịp chậm: thung lũng Mường Hoa bằng xe, chợ đêm, không leo núi.',
    days: [
      HN_ARR('HN-H3'),
      D('LC', 'Hà Nội – Sa Pa', 'Lên Sa Pa, chiều thung lũng Mường Hoa.', { h: 'LC-H3', l: 'LC-R2', d: 'LC-R1', a: ['LC-A4'], v: ['V-HN-LC'] }),
      D('LC', 'Sa Pa tự do – chợ đêm', 'Nghỉ dưỡng, tối chợ đêm Sa Pa.', { h: 'LC-H3', l: 'LC-R3', d: 'LC-R1', a: ['LC-A3'], v: ['V-LC-CITY'] }),
      D('HN', 'Sa Pa – Hà Nội – tiễn sân bay', 'Về Hà Nội, ra sân bay.', { l: 'HN-R1', v: ['V-LC-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T08', seller: 'SALE-02', name: 'Hà Nội – Hạ Long – Ninh Bình – Sa Pa 7N6Đ',
    desc: 'Trọn miền Bắc trong 7 ngày.',
    days: [
      HN_ARR('HN-H2'),
      HN_CITY('HN-H2'),
      D('QN', 'Hà Nội – Hạ Long', 'Du thuyền vịnh.', { h: 'QN-H3', l: 'QN-R5', d: 'QN-R4', a: ['QN-A1', 'QN-A3'], v: ['V-HN-QN'] }),
      D('NB', 'Hạ Long – Ninh Bình', 'Tràng An, Bái Đính.', { h: 'NB-H2', l: 'NB-R3', d: 'NB-R1', a: ['NB-A1', 'NB-A3'], v: ['V-QN-NB'] }),
      D('HN', 'Ninh Bình – Hà Nội', 'Về Hà Nội nghỉ đêm.', { h: 'HN-H2', d: 'HN-R2', v: ['V-NB-HN'] }),
      D('LC', 'Hà Nội – Sa Pa', 'Lên Sa Pa, Mường Hoa.', { h: 'LC-H2', l: 'LC-R2', d: 'LC-R1', a: ['LC-A4', 'LC-A3'], v: ['V-HN-LC'] }),
      D('HN', 'Sa Pa – Hà Nội – tiễn sân bay', 'Về Hà Nội, ra sân bay.', { l: 'LC-R2', v: ['V-LC-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T09', seller: 'SALE-01', name: 'Hà Nội – Hạ Long 5N4Đ (halal)',
    desc: 'Tour cho khách Hồi giáo: mọi bữa tại nhà hàng halal hoặc chay, có giờ cầu nguyện.',
    days: [
      HN_ARR('HN-H3', 'HN-R5'),
      HN_CITY('HN-H3', 'HN-R5', 'HN-R5', ['HN-A3', 'HN-A2', 'HN-A1']),
      D('QN', 'Hà Nội – Hạ Long', 'Du thuyền vịnh, trưa chay Bồ Đề.', { h: 'QN-H3', l: 'QN-R2', d: 'QN-R3', a: ['QN-A1', 'QN-A2'], v: ['V-HN-QN'] }),
      D('QN', 'Hạ Long: Sun World', 'Sun World Hạ Long.', { h: 'QN-H3', l: 'QN-R3', d: 'QN-R2', a: ['QN-A5'], v: ['V-QN-CITY'] }),
      D('HN', 'Hạ Long – Hà Nội – tiễn sân bay', 'Về Hà Nội, ra sân bay.', { l: 'HN-R5', v: ['V-QN-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T10', seller: 'SALE-02', name: 'Hà Nội – Hạ Long – Ninh Bình 6N5Đ (mua sắm)',
    desc: 'Tour 6 ngày nhiều điểm mua sắm: Bát Tràng, ngọc trai Hạ Long, hải sản mỗi tối.',
    days: [
      HN_ARR('HN-H3', 'HN-R2'),
      HN_CITY('HN-H3', 'HN-R1', 'HN-R6', ['HN-A3', 'HN-A2', 'HN-A6']),
      D('QN', 'Hà Nội – Hạ Long', 'Du thuyền, ngọc trai.', { h: 'QN-H3', l: 'QN-R1', d: 'QN-R4', a: ['QN-A1', 'QN-A4'], v: ['V-HN-QN'] }),
      D('QN', 'Hạ Long: Sun World', 'Sun World, tối hải sản.', { h: 'QN-H3', l: 'QN-R4', d: 'QN-R1', a: ['QN-A5'], v: ['V-QN-CITY'] }),
      D('NB', 'Hạ Long – Ninh Bình', 'Tràng An, Hang Múa.', { h: 'NB-H2', l: 'NB-R1', d: 'NB-R3', a: ['NB-A1', 'NB-A2'], v: ['V-QN-NB'] }),
      D('HN', 'Ninh Bình – Hà Nội – tiễn sân bay', 'Về Hà Nội.', { l: 'HN-R1', v: ['V-NB-HN', 'V-HN-AIR'] }),
    ],
  },
  /* ── Miền Trung ── */
  {
    key: 'T11', seller: 'SALE-01', name: 'Đà Nẵng – Hội An 4N3Đ (Bà Nà, hải sản Mỹ Khê)',
    desc: 'Đà Nẵng biển Mỹ Khê, Bà Nà Hills Cầu Vàng, phố cổ Hội An về đêm, hải sản Biển Xanh.',
    days: [
      D('DN', 'Đón sân bay Đà Nẵng – Sơn Trà', 'Đón khách, chùa Linh Ứng Sơn Trà, tối hải sản Biển Xanh.', { h: 'DN-H2', d: 'DN-R1', a: ['DN-A4'], v: ['V-DN-AIR'] }),
      D('DN', 'Bà Nà Hills – Cầu Vàng', 'Cả ngày Bà Nà Hills.', { h: 'DN-H2', l: 'DN-R5', d: 'DN-R2', a: ['DN-A1'], v: ['V-DN-CITY'] }),
      D('DN', 'Ngũ Hành Sơn – Hội An', 'Ngũ Hành Sơn, làng đá Non Nước, phố cổ Hội An về đêm.', { h: 'DN-H2', l: 'DN-R1', d: 'DN-R5', a: ['DN-A3', 'DN-A5', 'DN-A2'], v: ['V-DN-CITY'] }),
      D('DN', 'Tiễn sân bay Đà Nẵng', 'Tự do tắm biển, ra sân bay.', { l: 'DN-R5', v: ['V-DN-AIR'] }),
    ],
  },
  {
    key: 'T12', seller: 'SALE-02', name: 'Đà Nẵng – Hội An – Huế 5N4Đ',
    desc: 'Hành trình di sản miền Trung.',
    days: [
      D('DN', 'Đón sân bay Đà Nẵng', 'Nhận phòng, dạo cầu Rồng.', { h: 'DN-H2', d: 'DN-R1', v: ['V-DN-AIR'] }),
      D('DN', 'Bà Nà Hills', 'Cả ngày Bà Nà.', { h: 'DN-H2', l: 'DN-R5', d: 'DN-R7', a: ['DN-A1'], v: ['V-DN-CITY'] }),
      D('DN', 'Hội An', 'Rừng dừa Bảy Mẫu, phố cổ Hội An.', { h: 'DN-H3', l: 'DN-R5', d: 'DN-R5', a: ['DN-A6', 'DN-A2'], v: ['V-DN-CITY'] }),
      D('HU', 'Đà Nẵng – Huế', 'Đèo Hải Vân, Đại Nội, thuyền rồng sông Hương.', { h: 'HU-H2', l: 'HU-R3', d: 'HU-R1', a: ['HU-A1', 'HU-A4'], v: ['V-DN-HU'] }),
      D('HU', 'Huế – tiễn sân bay', 'Chùa Thiên Mụ, ra sân bay Phú Bài.', { l: 'HU-R1', a: ['HU-A2'], v: ['V-HU-AIR'] }),
    ],
  },
  {
    key: 'T13', seller: 'SALE-01', name: 'Huế – Đà Nẵng – Hội An 5N4Đ (ẩm thực cung đình)',
    desc: 'Bắt đầu ở Huế với ẩm thực cung đình, kết thúc ở Hội An.',
    days: [
      D('HU', 'Đón sân bay Phú Bài – Huế', 'Thuyền rồng sông Hương.', { h: 'HU-H3', d: 'HU-R1', a: ['HU-A4'], v: ['V-HU-AIR'] }),
      D('HU', 'Đại Nội – lăng Khải Định', 'Đại Nội, lăng Khải Định, chùa Thiên Mụ.', { h: 'HU-H3', l: 'HU-R3', d: 'HU-R1', a: ['HU-A1', 'HU-A3', 'HU-A2'], v: ['V-HU-CITY'] }),
      D('DN', 'Huế – Đà Nẵng', 'Qua đèo Hải Vân, Ngũ Hành Sơn.', { h: 'DN-H3', l: 'DN-R5', d: 'DN-R1', a: ['DN-A3'], v: ['V-HU-DN'] }),
      D('DN', 'Hội An', 'Phố cổ Hội An.', { h: 'DN-H3', l: 'DN-R5', d: 'DN-R5', a: ['DN-A2'], v: ['V-DN-CITY'] }),
      D('DN', 'Tiễn sân bay Đà Nẵng', 'Ra sân bay.', { l: 'DN-R1', v: ['V-DN-AIR'] }),
    ],
  },
  {
    key: 'T14', seller: 'SALE-02', name: 'Đà Nẵng – Hội An 5N4Đ (cho khách Hàn)',
    desc: 'Bà Nà, Hội An, rừng dừa, BBQ Hàn Quốc, nghỉ dưỡng biển.',
    days: [
      D('DN', 'Đón sân bay Đà Nẵng', 'Nhận phòng resort, BBQ tối.', { h: 'DN-H4', d: 'DN-R7', v: ['V-DN-AIR'] }),
      D('DN', 'Bà Nà Hills', 'Bà Nà Hills.', { h: 'DN-H4', l: 'DN-R5', d: 'DN-R7', a: ['DN-A1'], v: ['V-DN-CITY'] }),
      D('DN', 'Hội An – rừng dừa', 'Thuyền thúng rừng dừa, phố cổ.', { h: 'DN-H4', l: 'DN-R5', d: 'DN-R1', a: ['DN-A6', 'DN-A2'], v: ['V-DN-CITY'] }),
      D('DN', 'Sơn Trà – nghỉ dưỡng', 'Chùa Linh Ứng, nghỉ dưỡng.', { h: 'DN-H4', l: 'DN-R1', d: 'DN-R7', a: ['DN-A4'], v: ['V-DN-CITY'] }),
      D('DN', 'Tiễn sân bay', 'Ra sân bay.', { l: 'DN-R5', v: ['V-DN-AIR'] }),
    ],
  },
  {
    key: 'T15', seller: 'SALE-01', name: 'Đà Nẵng – Hội An 4N3Đ (chay & Ấn Độ)',
    desc: 'Cho đoàn Ấn Độ: nhà hàng Ấn/chay, nhịp nhẹ, không điểm mua sắm.',
    days: [
      D('DN', 'Đón sân bay Đà Nẵng', 'Nhận phòng, tối món Ấn.', { h: 'DN-H2', d: 'DN-R4', v: ['V-DN-AIR'] }),
      D('DN', 'Bà Nà Hills', 'Bà Nà Hills.', { h: 'DN-H2', l: 'DN-R6', d: 'DN-R4', a: ['DN-A1'], v: ['V-DN-CITY'] }),
      D('DN', 'Hội An – Sơn Trà', 'Chùa Linh Ứng, phố cổ Hội An.', { h: 'DN-H2', l: 'DN-R6', d: 'DN-R4', a: ['DN-A4', 'DN-A2'], v: ['V-DN-CITY'] }),
      D('DN', 'Tiễn sân bay', 'Ra sân bay.', { l: 'DN-R6', v: ['V-DN-AIR'] }),
    ],
  },
  {
    key: 'T16', seller: 'SALE-02', name: 'Đà Nẵng – Hội An 4N3Đ (halal)',
    desc: 'Cho khách Malaysia/Indonesia: nhà hàng halal mỗi bữa.',
    days: [
      D('DN', 'Đón sân bay Đà Nẵng', 'Nhận phòng.', { h: 'DN-H5', d: 'DN-R3', v: ['V-DN-AIR'] }),
      D('DN', 'Bà Nà Hills', 'Bà Nà Hills.', { h: 'DN-H5', l: 'DN-R3', d: 'DN-R3', a: ['DN-A1'], v: ['V-DN-CITY'] }),
      D('DN', 'Hội An – Ngũ Hành Sơn', 'Ngũ Hành Sơn, phố cổ.', { h: 'DN-H5', l: 'DN-R6', d: 'DN-R3', a: ['DN-A3', 'DN-A2'], v: ['V-DN-CITY'] }),
      D('DN', 'Tiễn sân bay', 'Ra sân bay.', { l: 'DN-R3', v: ['V-DN-AIR'] }),
    ],
  },
  {
    key: 'T17', seller: 'SALE-01', name: 'Đà Nẵng – Hội An 4N3Đ (buffet Hoa Hạ)',
    desc: 'Phiên bản giá tốt: buffet Trung Hoa, làng đá mỹ nghệ.',
    days: [
      D('DN', 'Đón sân bay Đà Nẵng', 'Nhận phòng, buffet tối.', { h: 'DN-H1', d: 'DN-R2', v: ['V-DN-AIR'] }),
      D('DN', 'Bà Nà Hills', 'Bà Nà.', { h: 'DN-H1', l: 'DN-R2', d: 'DN-R2', a: ['DN-A1'], v: ['V-DN-CITY'] }),
      D('DN', 'Ngũ Hành Sơn – Non Nước – Hội An', 'Làng đá, phố cổ.', { h: 'DN-H1', l: 'DN-R5', d: 'DN-R2', a: ['DN-A3', 'DN-A5', 'DN-A2'], v: ['V-DN-CITY'] }),
      D('DN', 'Tiễn sân bay', 'Ra sân bay.', { l: 'DN-R2', v: ['V-DN-AIR'] }),
    ],
  },
  {
    key: 'T18', seller: 'SALE-02', name: 'Nha Trang 4N3Đ (Sea Pearl, 3 đảo, tắm bùn)',
    desc: 'Biển Nha Trang: tour 3 đảo, tắm bùn khoáng, Tháp Bà, khách sạn Sea Pearl.',
    days: [
      D('NT', 'Đón sân bay Cam Ranh', 'Nhận phòng Sea Pearl, tối hải sản.', { h: 'NT-H2', d: 'NT-R1', v: ['V-NT-AIR'] }),
      D('NT', 'Tour 3 đảo', 'Ca nô 3 đảo.', { h: 'NT-H2', l: 'NT-R1', d: 'NT-R2', a: ['NT-A2'], v: ['V-NT-CITY'] }),
      D('NT', 'Tháp Bà – tắm bùn – yến sào', 'Tháp Bà Ponagar, tắm bùn, trung tâm yến sào.', { h: 'NT-H2', l: 'NT-R4', d: 'NT-R2', a: ['NT-A3', 'NT-A4', 'NT-A5'], v: ['V-NT-CITY'] }),
      D('NT', 'Tiễn sân bay Cam Ranh', 'Ra sân bay.', { l: 'NT-R4', v: ['V-NT-AIR'] }),
    ],
  },
  {
    key: 'T19', seller: 'SALE-01', name: 'Nha Trang 4N3Đ (Trần Phú Seaview, Hòn Tre)',
    desc: 'Nha Trang gia đình: công viên Hòn Tre, khách sạn Trần Phú Seaview.',
    days: [
      D('NT', 'Đón sân bay Cam Ranh', 'Nhận phòng.', { h: 'NT-H3', d: 'NT-R1', v: ['V-NT-AIR'] }),
      D('NT', 'Hòn Tre', 'Cả ngày công viên Hòn Tre.', { h: 'NT-H3', l: 'NT-R4', d: 'NT-R2', a: ['NT-A1'], v: ['V-NT-CITY'] }),
      D('NT', 'Tháp Bà – tắm bùn', 'Tháp Bà, tắm bùn.', { h: 'NT-H3', l: 'NT-R4', d: 'NT-R1', a: ['NT-A3', 'NT-A4'], v: ['V-NT-CITY'] }),
      D('NT', 'Tiễn sân bay', 'Ra sân bay.', { l: 'NT-R2', v: ['V-NT-AIR'] }),
    ],
  },
  {
    key: 'T20', seller: 'SALE-02', name: 'Nha Trang – Đà Lạt 5N4Đ',
    desc: 'Biển và cao nguyên: tắm bùn Nha Trang, vườn hoa và đồi chè Đà Lạt.',
    days: [
      D('NT', 'Đón sân bay Cam Ranh', 'Nhận phòng.', { h: 'NT-H3', d: 'NT-R1', v: ['V-NT-AIR'] }),
      D('NT', 'Tháp Bà – tắm bùn', 'Tháp Bà, tắm bùn.', { h: 'NT-H3', l: 'NT-R4', d: 'NT-R2', a: ['NT-A3', 'NT-A4'], v: ['V-NT-CITY'] }),
      D('DL', 'Nha Trang – Đà Lạt', 'Lên Đà Lạt, vườn hoa, chợ đêm.', { h: 'DL-H2', l: 'DL-R3', d: 'DL-R1', a: ['DL-A1', 'DL-A5'], v: ['V-NT-DL'] }),
      D('DL', 'Đà Lạt: Trúc Lâm – Cầu Đất', 'Thiền viện Trúc Lâm, đồi chè Cầu Đất.', { h: 'DL-H2', l: 'DL-R3', d: 'DL-R1', a: ['DL-A2', 'DL-A4'], v: ['V-DL-CITY'] }),
      D('DL', 'Tiễn sân bay Liên Khương', 'Ra sân bay.', { l: 'DL-R1', v: ['V-DL-AIR'] }),
    ],
  },
  {
    key: 'T21', seller: 'SALE-01', name: 'Đà Lạt 3N2Đ',
    desc: 'Đà Lạt ngắn ngày: thác Datanla, vườn hoa, chợ đêm.',
    days: [
      D('DL', 'Đón sân bay Liên Khương', 'Vườn hoa, chợ đêm.', { h: 'DL-H1', d: 'DL-R1', a: ['DL-A1', 'DL-A5'], v: ['V-DL-AIR'] }),
      D('DL', 'Datanla – Trúc Lâm', 'Thác Datanla máng trượt, thiền viện Trúc Lâm.', { h: 'DL-H1', l: 'DL-R3', d: 'DL-R1', a: ['DL-A3', 'DL-A2'], v: ['V-DL-CITY'] }),
      D('DL', 'Tiễn sân bay', 'Đồi chè, ra sân bay.', { l: 'DL-R3', a: ['DL-A4'], v: ['V-DL-AIR'] }),
    ],
  },
  {
    key: 'T22', seller: 'SALE-02', name: 'Nha Trang – Đà Lạt 6N5Đ (nghỉ dưỡng)',
    desc: 'Resort Cam Ranh và Tuyền Lâm, nhịp chậm.',
    days: [
      D('NT', 'Đón sân bay Cam Ranh', 'Nhận phòng resort.', { h: 'NT-H4', d: 'NT-R1', v: ['V-NT-AIR'] }),
      D('NT', 'Tour 3 đảo', '3 đảo.', { h: 'NT-H4', l: 'NT-R1', d: 'NT-R2', a: ['NT-A2'], v: ['V-NT-CITY'] }),
      D('NT', 'Tắm bùn – nghỉ dưỡng', 'Tắm bùn.', { h: 'NT-H4', l: 'NT-R4', d: 'NT-R1', a: ['NT-A4'], v: ['V-NT-CITY'] }),
      D('DL', 'Nha Trang – Đà Lạt', 'Lên Đà Lạt, vườn hoa.', { h: 'DL-H3', l: 'DL-R3', d: 'DL-R1', a: ['DL-A1'], v: ['V-NT-DL'] }),
      D('DL', 'Đà Lạt: Trúc Lâm – Cầu Đất', 'Trúc Lâm, Cầu Đất.', { h: 'DL-H3', l: 'DL-R3', d: 'DL-R2', a: ['DL-A2', 'DL-A4'], v: ['V-DL-CITY'] }),
      D('DL', 'Tiễn sân bay', 'Ra sân bay.', { l: 'DL-R1', v: ['V-DL-AIR'] }),
    ],
  },
  /* ── Miền Nam ── */
  {
    key: 'T23', seller: 'SALE-01', name: 'TP. Hồ Chí Minh – Cần Thơ 4N3Đ (miệt vườn)',
    desc: 'Sài Gòn và chợ nổi Cái Răng.',
    days: [
      D('SG', 'Đón sân bay Tân Sơn Nhất', 'Nhà thờ Đức Bà, Bưu điện.', { h: 'SG-H2', d: 'SG-R1', a: ['SG-A3'], v: ['V-SG-AIR'] }),
      D('CT', 'Sài Gòn – Cần Thơ', 'Đi Cần Thơ, vườn trái cây, bến Ninh Kiều.', { h: 'CT-H2', l: 'CT-R1', d: 'CT-R1', a: ['CT-A2', 'CT-A3'], v: ['V-SG-CT'] }),
      D('SG', 'Chợ nổi – về Sài Gòn', 'Chợ nổi Cái Răng, về Sài Gòn, Dinh Độc Lập.', { h: 'SG-H2', l: 'CT-R1', d: 'SG-R4', a: ['CT-A1', 'SG-A2'], v: ['V-CT-SG'] }),
      D('SG', 'Tiễn sân bay', 'Chợ Bến Thành, ra sân bay.', { l: 'SG-R1', a: ['SG-A4'], v: ['V-SG-AIR'] }),
    ],
  },
  {
    key: 'T24', seller: 'SALE-02', name: 'TP. Hồ Chí Minh – Củ Chi 3N2Đ',
    desc: 'Sài Gòn và địa đạo Củ Chi.',
    days: [
      D('SG', 'Đón sân bay', 'Dinh Độc Lập, Nhà thờ Đức Bà.', { h: 'SG-H2', d: 'SG-R1', a: ['SG-A2', 'SG-A3'], v: ['V-SG-AIR'] }),
      D('SG', 'Địa đạo Củ Chi – du thuyền', 'Củ Chi, tối du thuyền sông Sài Gòn.', { h: 'SG-H2', l: 'SG-R1', a: ['SG-A1', 'SG-A5'], v: ['V-SG-CITY'] }),
      D('SG', 'Tiễn sân bay', 'Chợ Bến Thành.', { l: 'SG-R4', a: ['SG-A4'], v: ['V-SG-AIR'] }),
    ],
  },
  {
    key: 'T25', seller: 'SALE-01', name: 'TP. Hồ Chí Minh – Cần Thơ 5N4Đ (halal)',
    desc: 'Cho khách Malaysia: nhà hàng halal Rahmah, chợ nổi.',
    days: [
      D('SG', 'Đón sân bay', 'Nhận phòng.', { h: 'SG-H3', d: 'SG-R2', v: ['V-SG-AIR'] }),
      D('SG', 'City tour – Bến Thành', 'Dinh Độc Lập, Bến Thành.', { h: 'SG-H3', l: 'SG-R2', d: 'SG-R2', a: ['SG-A2', 'SG-A4'], v: ['V-SG-CITY'] }),
      D('CT', 'Sài Gòn – Cần Thơ', 'Vườn trái cây.', { h: 'CT-H2', l: 'CT-R2', d: 'CT-R2', a: ['CT-A2'], v: ['V-SG-CT'] }),
      D('SG', 'Chợ nổi – về Sài Gòn', 'Chợ nổi, du thuyền tối.', { h: 'SG-H3', l: 'CT-R2', d: 'SG-R2', a: ['CT-A1', 'SG-A5'], v: ['V-CT-SG'] }),
      D('SG', 'Tiễn sân bay', 'Ra sân bay.', { l: 'SG-R2', v: ['V-SG-AIR'] }),
    ],
  },
  {
    key: 'T26', seller: 'SALE-02', name: 'Phú Quốc 4N3Đ',
    desc: 'Đảo ngọc: cáp treo Hòn Thơm, lặn ngắm san hô, chợ đêm.',
    days: [
      D('PQ', 'Đón sân bay Phú Quốc', 'Nhận phòng, chợ đêm.', { h: 'PQ-H2', d: 'PQ-R1', a: ['PQ-A3'], v: ['V-PQ-AIR'] }),
      D('PQ', 'Cáp treo Hòn Thơm', 'Cáp treo Hòn Thơm.', { h: 'PQ-H2', l: 'PQ-R3', d: 'PQ-R1', a: ['PQ-A1'], v: ['V-PQ-CITY'] }),
      D('PQ', 'Câu cá – lặn ngắm san hô', 'Tour biển, nhà thùng nước mắm.', { h: 'PQ-H2', l: 'PQ-R1', d: 'PQ-R3', a: ['PQ-A2', 'PQ-A4'], v: ['V-PQ-CITY'] }),
      D('PQ', 'Tiễn sân bay', 'Ra sân bay.', { l: 'PQ-R3', v: ['V-PQ-AIR'] }),
    ],
  },
  {
    key: 'T27', seller: 'SALE-01', name: 'Sài Gòn – Phú Quốc 5N4Đ',
    desc: 'Sài Gòn 2 đêm, Phú Quốc 2 đêm (bay nội địa tự túc).',
    days: [
      D('SG', 'Đón sân bay Tân Sơn Nhất', 'Nhà thờ Đức Bà.', { h: 'SG-H2', d: 'SG-R4', a: ['SG-A3'], v: ['V-SG-AIR'] }),
      D('SG', 'Củ Chi – Bến Thành', 'Củ Chi, Bến Thành.', { h: 'SG-H2', l: 'SG-R1', d: 'SG-R4', a: ['SG-A1', 'SG-A4'], v: ['V-SG-CITY'] }),
      D('PQ', 'Bay Phú Quốc', 'Đón sân bay Phú Quốc, chợ đêm.', { h: 'PQ-H3', d: 'PQ-R1', a: ['PQ-A3'], v: ['V-PQ-AIR'] }),
      D('PQ', 'Hòn Thơm', 'Cáp treo Hòn Thơm.', { h: 'PQ-H3', l: 'PQ-R3', d: 'PQ-R1', a: ['PQ-A1'], v: ['V-PQ-CITY'] }),
      D('PQ', 'Tiễn sân bay', 'Ra sân bay.', { l: 'PQ-R3', v: ['V-PQ-AIR'] }),
    ],
  },
  {
    key: 'T28', seller: 'SALE-02', name: 'TP. Hồ Chí Minh – Cần Thơ 4N3Đ (Ấn Độ)',
    desc: 'Cho đoàn Ấn Độ: nhà hàng Saffron và chay.',
    days: [
      D('SG', 'Đón sân bay', 'Nhà thờ Đức Bà.', { h: 'SG-H2', d: 'SG-R3', a: ['SG-A3'], v: ['V-SG-AIR'] }),
      D('CT', 'Sài Gòn – Cần Thơ', 'Vườn trái cây.', { h: 'CT-H2', l: 'CT-R2', d: 'CT-R2', a: ['CT-A2'], v: ['V-SG-CT'] }),
      D('SG', 'Chợ nổi – về Sài Gòn', 'Chợ nổi.', { h: 'SG-H2', l: 'CT-R2', d: 'SG-R3', a: ['CT-A1'], v: ['V-CT-SG'] }),
      D('SG', 'Tiễn sân bay', 'Ra sân bay.', { l: 'SG-R5', v: ['V-SG-AIR'] }),
    ],
  },
  /* ── Liên vùng & đặc thù ── */
  {
    key: 'T29', seller: 'SALE-01', name: 'Hà Nội – Hạ Long – Đà Nẵng – Hội An 7N6Đ',
    desc: 'Bắc – Trung trong một chuyến (bay nội địa tự túc).',
    days: [
      HN_ARR('HN-H2'),
      HN_CITY('HN-H2'),
      D('QN', 'Hà Nội – Hạ Long', 'Du thuyền vịnh.', { h: 'QN-H2', l: 'QN-R5', d: 'QN-R4', a: ['QN-A1', 'QN-A2'], v: ['V-HN-QN'] }),
      D('DN', 'Bay Đà Nẵng', 'Về Hà Nội bay Đà Nẵng.', { h: 'DN-H2', d: 'DN-R1', v: ['V-QN-HN', 'V-DN-AIR'] }),
      D('DN', 'Bà Nà Hills', 'Bà Nà.', { h: 'DN-H2', l: 'DN-R5', d: 'DN-R7', a: ['DN-A1'], v: ['V-DN-CITY'] }),
      D('DN', 'Hội An', 'Phố cổ.', { h: 'DN-H2', l: 'DN-R5', d: 'DN-R5', a: ['DN-A2'], v: ['V-DN-CITY'] }),
      D('DN', 'Tiễn sân bay', 'Ra sân bay.', { l: 'DN-R1', v: ['V-DN-AIR'] }),
    ],
  },
  {
    key: 'T30', seller: 'SALE-02', name: 'Xuyên Việt Hà Nội – Đà Nẵng – Sài Gòn 8N7Đ',
    desc: 'Ba miền trong 8 ngày.',
    days: [
      HN_ARR('HN-H3'),
      HN_CITY('HN-H3'),
      D('QN', 'Hà Nội – Hạ Long', 'Du thuyền vịnh.', { h: 'QN-H3', l: 'QN-R5', d: 'QN-R4', a: ['QN-A1'], v: ['V-HN-QN'] }),
      D('DN', 'Bay Đà Nẵng', 'Bay Đà Nẵng.', { h: 'DN-H2', d: 'DN-R1', v: ['V-QN-HN', 'V-DN-AIR'] }),
      D('DN', 'Bà Nà – Hội An', 'Bà Nà, phố cổ.', { h: 'DN-H2', l: 'DN-R5', d: 'DN-R5', a: ['DN-A1', 'DN-A2'], v: ['V-DN-CITY'] }),
      D('SG', 'Bay Sài Gòn', 'Bay Sài Gòn.', { h: 'SG-H2', d: 'SG-R4', v: ['V-DN-AIR', 'V-SG-AIR'] }),
      D('SG', 'City tour – du thuyền', 'Dinh Độc Lập, du thuyền tối.', { h: 'SG-H2', l: 'SG-R1', a: ['SG-A2', 'SG-A5'], v: ['V-SG-CITY'] }),
      D('SG', 'Tiễn sân bay', 'Ra sân bay.', { l: 'SG-R1', a: ['SG-A4'], v: ['V-SG-AIR'] }),
    ],
  },
  {
    key: 'T31', seller: 'SALE-01', name: 'Đà Nẵng – Hội An – Huế 6N5Đ (nhịp chậm, khách lớn tuổi)',
    desc: 'Ít leo bậc, thuyền rồng sông Hương, chùa Linh Ứng có xe đưa.',
    days: [
      D('DN', 'Đón sân bay Đà Nẵng', 'Nhận phòng.', { h: 'DN-H5', d: 'DN-R5', v: ['V-DN-AIR'] }),
      D('DN', 'Sơn Trà – Hội An', 'Chùa Linh Ứng, phố cổ.', { h: 'DN-H5', l: 'DN-R5', d: 'DN-R1', a: ['DN-A4', 'DN-A2'], v: ['V-DN-CITY'] }),
      D('DN', 'Rừng dừa – tự do', 'Rừng dừa, nghỉ.', { h: 'DN-H5', l: 'DN-R5', d: 'DN-R2', a: ['DN-A6'], v: ['V-DN-CITY'] }),
      D('HU', 'Đà Nẵng – Huế', 'Thuyền rồng sông Hương.', { h: 'HU-H3', l: 'HU-R1', d: 'HU-R1', a: ['HU-A4', 'HU-A2'], v: ['V-DN-HU'] }),
      D('HU', 'Huế tự do', 'Chợ Đông Ba tự do.', { h: 'HU-H3', l: 'HU-R2', d: 'HU-R1', v: ['V-HU-CITY'] }),
      D('HU', 'Tiễn sân bay', 'Ra sân bay.', { l: 'HU-R3', v: ['V-HU-AIR'] }),
    ],
  },
  {
    key: 'T32', seller: 'SALE-02', name: 'Hà Nội – Hạ Long 4N3Đ (gia đình, Sun World)',
    desc: 'Gia đình có trẻ em: Sun World, múa rối nước.',
    days: [
      HN_ARR('HN-H4', 'HN-R7'),
      HN_CITY('HN-H4', 'HN-R7', 'HN-R1', ['HN-A1', 'HN-A4', 'HN-A5']),
      D('QN', 'Hà Nội – Hạ Long', 'Sun World, du thuyền.', { h: 'QN-H4', l: 'QN-R5', d: 'QN-R4', a: ['QN-A5', 'QN-A1'], v: ['V-HN-QN'] }),
      D('HN', 'Hạ Long – Hà Nội – tiễn sân bay', 'Về Hà Nội.', { l: 'HN-R7', v: ['V-QN-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T33', seller: 'SALE-01', name: 'Sa Pa trekking 5N4Đ (phượt bản làng)',
    desc: 'Cho khách thích đi bộ: Cát Cát, Mường Hoa, chinh phục Fansipan.',
    days: [
      HN_ARR('HN-H1'),
      D('LC', 'Hà Nội – Sa Pa: Cát Cát', 'Trekking Cát Cát.', { h: 'LC-H1', l: 'LC-R2', d: 'LC-R1', a: ['LC-A2'], v: ['V-HN-LC'] }),
      D('LC', 'Trekking Mường Hoa', 'Đi bộ thung lũng Mường Hoa.', { h: 'LC-H1', l: 'LC-R2', d: 'LC-R2', a: ['LC-A4'], v: ['V-LC-CITY'] }),
      D('LC', 'Fansipan', 'Fansipan, chợ đêm.', { h: 'LC-H1', l: 'LC-R3', d: 'LC-R1', a: ['LC-A1', 'LC-A3'], v: ['V-LC-CITY'] }),
      D('HN', 'Sa Pa – Hà Nội – tiễn sân bay', 'Về Hà Nội.', { l: 'LC-R2', v: ['V-LC-HN', 'V-HN-AIR'] }),
    ],
  },
  {
    key: 'T34', seller: 'SALE-02', name: 'Nha Trang 5N4Đ (gia đình, Hòn Tre)',
    desc: 'Nha Trang 5 ngày cho gia đình.',
    days: [
      D('NT', 'Đón sân bay Cam Ranh', 'Nhận phòng.', { h: 'NT-H3', d: 'NT-R2', v: ['V-NT-AIR'] }),
      D('NT', 'Hòn Tre', 'Hòn Tre.', { h: 'NT-H3', l: 'NT-R4', d: 'NT-R1', a: ['NT-A1'], v: ['V-NT-CITY'] }),
      D('NT', 'Tour 3 đảo', '3 đảo.', { h: 'NT-H3', l: 'NT-R1', d: 'NT-R2', a: ['NT-A2'], v: ['V-NT-CITY'] }),
      D('NT', 'Tháp Bà – tắm bùn', 'Tháp Bà, tắm bùn.', { h: 'NT-H3', l: 'NT-R4', d: 'NT-R1', a: ['NT-A3', 'NT-A4'], v: ['V-NT-CITY'] }),
      D('NT', 'Tiễn sân bay', 'Ra sân bay.', { l: 'NT-R4', v: ['V-NT-AIR'] }),
    ],
  },
  {
    key: 'T35', seller: 'SALE-01', name: 'Phú Quốc 5N4Đ (resort Bãi Sao)',
    desc: 'Nghỉ dưỡng 5 sao Bãi Sao.',
    days: [
      D('PQ', 'Đón sân bay Phú Quốc', 'Nhận phòng.', { h: 'PQ-H3', d: 'PQ-R1', v: ['V-PQ-AIR'] }),
      D('PQ', 'Hòn Thơm', 'Cáp treo Hòn Thơm.', { h: 'PQ-H3', l: 'PQ-R3', d: 'PQ-R1', a: ['PQ-A1'], v: ['V-PQ-CITY'] }),
      D('PQ', 'Tour biển', 'Câu cá, lặn.', { h: 'PQ-H3', l: 'PQ-R1', d: 'PQ-R3', a: ['PQ-A2'], v: ['V-PQ-CITY'] }),
      D('PQ', 'Tự do – chợ đêm', 'Nhà thùng nước mắm, chợ đêm.', { h: 'PQ-H3', l: 'PQ-R2', d: 'PQ-R1', a: ['PQ-A4', 'PQ-A3'], v: ['V-PQ-CITY'] }),
      D('PQ', 'Tiễn sân bay', 'Ra sân bay.', { l: 'PQ-R3', v: ['V-PQ-AIR'] }),
    ],
  },
  {
    key: 'T36', seller: 'SALE-02', name: 'TP. Hồ Chí Minh 4N3Đ (thành phố & du thuyền)',
    desc: 'Sài Gòn 4 ngày: Củ Chi, du thuyền, Chợ Lớn.',
    days: [
      D('SG', 'Đón sân bay', 'Nhà thờ Đức Bà.', { h: 'SG-H3', d: 'SG-R4', a: ['SG-A3'], v: ['V-SG-AIR'] }),
      D('SG', 'Củ Chi', 'Địa đạo Củ Chi.', { h: 'SG-H3', l: 'SG-R1', d: 'SG-R1', a: ['SG-A1'], v: ['V-SG-CITY'] }),
      D('SG', 'Dinh Độc Lập – du thuyền', 'Dinh Độc Lập, Bến Thành, du thuyền tối.', { h: 'SG-H3', l: 'SG-R4', a: ['SG-A2', 'SG-A4', 'SG-A5'], v: ['V-SG-CITY'] }),
      D('SG', 'Tiễn sân bay', 'Ra sân bay.', { l: 'SG-R1', v: ['V-SG-AIR'] }),
    ],
  },
];
