/**
 * Địa danh du lịch quen thuộc (tiếng Trung phồn/giản, Hàn, Anh, Việt không dấu) → tỉnh/thành theo 34 tỉnh sau sáp
 * nhập 2025. BE đối chiếu cố định, không để model đoán: chạy thật, model từng gán 河內 (Hà Nội) thành TP.HCM vì văn
 * bản có "胡志明陵寢" (Lăng Bác), và không biết Tam Đảo nay thuộc Phú Thọ.
 * Chỉ ghi tên đủ chắc chắn; tên mơ hồ (vd "胡志明" đứng một mình = Lăng Bác hay TP.HCM) cố ý không có.
 */
const PLACES: [province: string, aliases: string[]][] = [
  ['Hà Nội', ['河內', '河内', '하노이', 'hanoi', 'ha noi', '還劍湖', '还剑湖', '36古街', '三十六古街']],
  [
    'TP. Hồ Chí Minh',
    ['胡志明市', '西貢', '西贡', '호치민', 'ho chi minh city', 'saigon', 'sai gon', '堤岸'],
  ],
  ['Quảng Ninh', ['下龍', '下龙', '하롱', 'ha long', 'halong', '鴻基', '鸿基']],
  ['Ninh Bình', ['寧平', '宁平', '닌빈', 'ninh binh', '長安', '三谷', 'trang an', 'tam coc']],
  [
    'Lào Cai',
    [
      '沙壩',
      '沙坝',
      '沙巴',
      '老街',
      '사파',
      'sapa',
      'sa pa',
      'lao cai',
      '番西邦',
      '番西邦峰',
      'fansipan',
      '吉吉村',
      'cat cat',
    ],
  ],
  ['Phú Thọ', ['三島', '三岛', 'tam dao', '雄王廟', '雄王庙']],
  [
    'Đà Nẵng',
    ['峴港', '岘港', '다낭', 'da nang', 'danang', '會安', '会安', '호이안', 'hoi an', '巴拿山', 'ba na'],
  ],
  ['Huế', ['順化', '顺化', '후에', 'hue']],
  ['Khánh Hòa', ['芽莊', '芽庄', '나트랑', 'nha trang', '金蘭', 'cam ranh']],
  ['Lâm Đồng', ['大叻', '달랏', 'da lat', 'dalat']],
  ['An Giang', ['富國', '富国', '푸꾸옥', 'phu quoc', '朱篤', 'chau doc']],
  ['Hải Phòng', ['海防', '하이퐁', 'hai phong', '吉婆', 'cat ba']],
];

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/** Bí danh dài trước để "胡志明市" không bị nuốt bởi bí danh ngắn hơn. */
const INDEX = PLACES.flatMap(([province, aliases]) =>
  aliases.map((a) => ({ alias: fold(a), province })),
).sort((a, b) => b.alias.length - a.alias.length);

/** Tỉnh/thành của một địa danh nếu chắc chắn; không biết thì undefined (để model/so tên quyết định). */
export function knownProvince(mention: string): string | undefined {
  const m = fold(mention);
  return INDEX.find(({ alias }) =>
    /^[a-z ]+$/.test(alias) ? new RegExp(`\\b${alias}\\b`).test(m) : m.includes(alias),
  )?.province;
}
