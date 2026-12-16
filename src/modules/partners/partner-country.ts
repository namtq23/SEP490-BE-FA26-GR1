/**
 * `partner_agent.country` là chữ tự do: form FE lưu mã ("TW"), dữ liệu cũ/seed lưu tên tiếng Anh ("China") hoặc
 * tiếng Việt ("Đài Loan", "Macao"). Phân khúc thị trường lại lưu mã ISO ("{HK,MO}"). Hàm này mở rộng danh sách mã
 * của phân khúc thành mọi cách viết đã gặp để lọc đối tác không bỏ sót.
 */
const COUNTRY_ALIASES: Record<string, string[]> = {
  VN: ['Vietnam', 'Việt Nam'],
  CN: ['Trung Quốc', 'Trung Quốc đại lục', 'Mainland China'],
  TW: ['Đài Loan'],
  HK: ['Hồng Kông', 'Hongkong'],
  MO: ['Macao', 'Ma Cao'],
  KR: ['South Korea', 'Hàn Quốc'],
  IN: ['Ấn Độ'],
  MY: ['Mã Lai'],
  SG: ['Xinh-ga-po'],
  JP: ['Nhật Bản', 'Nhật'],
  US: ['USA', 'United States of America', 'Mỹ', 'Hoa Kỳ'],
  GB: ['UK', 'England', 'Anh', 'Vương quốc Anh'],
  AU: ['Úc', 'Australia'],
  FR: ['Pháp'],
  DE: ['Đức'],
  TH: ['Thái Lan'],
};

const key = (value: string) => value.trim().toLowerCase();

/** Mọi chuỗi (đã viết thường) mà `partner_agent.country` có thể mang cho các nước thuộc phân khúc. */
export function countryTerms(codes: readonly string[], dbNames: readonly string[] = []): string[] {
  const terms = new Set<string>();
  for (const code of codes) {
    terms.add(key(code));
    for (const alias of COUNTRY_ALIASES[code.toUpperCase()] ?? []) terms.add(key(alias));
  }
  for (const name of dbNames) terms.add(key(name));
  terms.delete('');
  return [...terms];
}
