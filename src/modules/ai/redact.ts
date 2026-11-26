/**
 * Che dữ liệu cá nhân trước khi gửi model (spec BE-AIR §5.2, quyết định Q2): email, số điện thoại,
 * số hộ chiếu, ngày sinh (có từ khoá đi kèm), tên khách trong danh sách đoàn → `[EMAIL_1]`, `[PHONE_1]`…
 * `restore` đổi nhãn về giá trị gốc cho dữ liệu trả lại saler (vd đoạn trích nguồn).
 */
export type RedactKind = 'EMAIL' | 'PHONE' | 'PASSPORT' | 'DOB' | 'NAME';

export interface Redacted {
  text: string;
  /** nhãn → giá trị gốc */
  values: Map<string, string>;
  restore(s: string): string;
}

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const DOB =
  /((?:DOB|D\.O\.B\.?|date of birth|birth ?date|born|ngày sinh|sinh ngày|ns|出生日期|出生|生日|생년월일)\s*[:：]?\s*)(\d{1,4}\s*[/.\-年]\s*\d{1,2}\s*[/.\-月]\s*\d{1,4}日?)/giu;
// Hộ chiếu: 1–2 chữ cái + 6–8 chữ số (VN C1234567, TW/KR/CN có tiền tố chữ), hoặc sau từ khoá hộ chiếu.
const PASSPORT_KEYWORD =
  /((?:passport(?: no\.?| number)?|hộ chiếu|số hộ chiếu|护照(?:号码?)?|護照(?:號碼?)?|여권(?:번호)?)\s*[:：#]?\s*)([A-Z0-9]{6,12})/giu;
const PASSPORT = /(?<![\p{L}\p{N}])[A-Z]{1,2}\d{6,8}(?![\p{L}\p{N}])/gu;
// Điện thoại: chuỗi số (có thể có +, khoảng trắng, chấm, gạch, ngoặc) với 9–15 chữ số.
const PHONE = /(?<![\p{L}\p{N}])\+?\(?\d[\d\s.\-()]{7,}\d(?![\p{L}\p{N}])/gu;

const digitCount = (s: string) => (s.match(/\d/g) ?? []).length;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function redact(input: string, opts: { names?: string[] } = {}): Redacted {
  const values = new Map<string, string>();
  const counters = new Map<RedactKind, number>();
  const byValue = new Map<string, string>();
  const label = (kind: RedactKind, value: string) => {
    const key = `${kind}:${value}`;
    const existing = byValue.get(key);
    if (existing) return existing;
    const n = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, n);
    const tag = `[${kind}_${n}]`;
    values.set(tag, value);
    byValue.set(key, tag);
    return tag;
  };

  let text = input.replace(EMAIL, (m) => label('EMAIL', m));
  text = text.replace(DOB, (_m, prefix: string, date: string) => prefix + label('DOB', date));
  text = text.replace(PASSPORT_KEYWORD, (_m, prefix: string, no: string) =>
    /\d/.test(no) ? prefix + label('PASSPORT', no) : _m,
  );
  text = text.replace(PASSPORT, (m) => label('PASSPORT', m));
  text = text.replace(PHONE, (m) => {
    const n = digitCount(m);
    return n >= 9 && n <= 15 ? label('PHONE', m.trim()) : m;
  });
  const names = [...new Set((opts.names ?? []).map((n) => n.trim()).filter((n) => n.length >= 2))];
  names.sort((a, b) => b.length - a.length);
  for (const name of names) {
    text = text.replace(new RegExp(escapeRegExp(name), 'giu'), (m) => label('NAME', m));
  }

  const restore = (s: string) =>
    values.size ? s.replace(/\[(?:EMAIL|PHONE|PASSPORT|DOB|NAME)_\d+\]/g, (t) => values.get(t) ?? t) : s;
  return { text, values, restore };
}
