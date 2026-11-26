/** Mẩu chữ có vị trí (toạ độ PDF, gốc ở góc dưới trái) — dạng unpdf `extractTextItems` trả về. */
export interface TextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
}

/** Khoảng trống ngang lớn hơn ~1,5 cỡ chữ coi như sang cột khác (ô bảng). */
const CELL_GAP = 1.5;
/** Dòng có từ 3 ô trở lên, liên tiếp ≥ 2 dòng → bảng Markdown. */
const MIN_TABLE_CELLS = 3;

const cellText = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');

/** Gom mẩu chữ thành dòng (cùng độ cao), mỗi dòng tách ô theo khoảng trống lớn. */
export function toRows(items: TextItem[]): string[][] {
  const visible = items.filter((i) => i.str.trim());
  const sorted = [...visible].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextItem[][] = [];
  for (const item of sorted) {
    const line = lines.at(-1);
    const tolerance = Math.max(2, (line?.[0]?.fontSize ?? item.fontSize) * 0.5);
    if (line && Math.abs(line[0]!.y - item.y) <= tolerance) line.push(item);
    else lines.push([item]);
  }
  return lines.map((line) => {
    const cells: string[] = [];
    let end = -Infinity;
    for (const item of line.sort((a, b) => a.x - b.x)) {
      const gap = item.x - end;
      if (cells.length && gap <= CELL_GAP * Math.max(item.fontSize, 1))
        cells[cells.length - 1] += (gap > item.fontSize * 0.2 ? ' ' : '') + item.str;
      else cells.push(item.str);
      end = item.x + item.width;
    }
    return cells.map(cellText).filter(Boolean);
  });
}

/**
 * Dựng Markdown cho một trang có chữ: đoạn văn giữ theo dòng; nhóm dòng nhiều cột (bảng lịch trình
 * "Ngày | Hành trình | Sáng | Trưa | Tối | KS") thành bảng Markdown để model không ghép nhầm cột.
 */
export function pageMarkdown(items: TextItem[]): string {
  const rows = toRows(items);
  const out: string[] = [];
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (j < rows.length && rows[j]!.length >= MIN_TABLE_CELLS) j++;
    if (j - i >= 2) {
      const table = rows.slice(i, j);
      const width = Math.max(...table.map((r) => r.length));
      const line = (r: string[]) => `| ${[...r, ...Array(width - r.length).fill('')].join(' | ')} |`;
      out.push('', line(table[0]!), `|${' --- |'.repeat(width)}`, ...table.slice(1).map(line), '');
      i = j;
    } else {
      out.push(rows[i]!.join(' '));
      i++;
    }
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
