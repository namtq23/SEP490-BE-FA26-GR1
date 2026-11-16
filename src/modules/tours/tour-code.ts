/**
 * Mã và tên tour mẫu dễ đọc (specs/bao-gia-tour/SPEC-UX.md §1, §3):
 *  - Tour mẫu: TM-0131 (TM = Tour Mẫu, số = id, tối thiểu 4 chữ số).
 *  - Bản sao: TM-0131-BS1, TM-0131-BS2… (BS = Bản Sao). Nhân bản từ một bản sao vẫn đánh số tiếp
 *    theo tour gốc đầu tiên (dãy phẳng) — nhìn mã là biết bản sao của tour nào, không cần cột DB.
 */
export const tourCode = (id: number) => `TM-${String(id).padStart(4, '0')}`;

const COPY_SUFFIX = /-BS\d+$/;
/** Mã tour gốc của một mã bản sao (TM-0131-BS2 → TM-0131); mã gốc giữ nguyên. */
export const rootCode = (code: string) => code.replace(COPY_SUFFIX, '');

/** Số thứ tự bản sao tiếp theo của `root`, dựa trên các mã đã có (bỏ qua mã không cùng gốc). */
export function nextCopyNumber(root: string, existing: string[]) {
  const prefix = `${root}-BS`;
  const used = existing
    .filter((c) => c.startsWith(prefix))
    .map((c) => Number(c.slice(prefix.length)))
    .filter((n) => Number.isInteger(n) && n > 0);
  return (used.length ? Math.max(...used) : 0) + 1;
}

const NAME_MAX = 255;
// Đuôi tên bản sao: mẫu mới " – Bản sao 2" và mẫu cũ " (bản sao)" (có thể lặp nhiều lần).
const COPY_NAME_SUFFIX = /(\s+[–-]\s+Bản sao \d+|\s+\(bản sao\))+$/i;

/** Tên mặc định của bản sao: bỏ đuôi bản sao cũ rồi thêm " – Bản sao n", cắt cho vừa 255 ký tự. */
export function copyName(name: string, n: number) {
  const suffix = ` – Bản sao ${n}`;
  const base = name.replace(COPY_NAME_SUFFIX, '').trim();
  return base.slice(0, NAME_MAX - suffix.length) + suffix;
}
