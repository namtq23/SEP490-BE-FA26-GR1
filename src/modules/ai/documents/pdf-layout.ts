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
 * Văn bản của một trang có chữ: mỗi dòng một hàng, các cột cách nhau " | ". Không tự dựng bảng Markdown: bảng
 * tóm tắt lịch trình hay có ô xuống nhiều dòng, đoán thành bảng dễ lệch cột (tệ hơn không có bảng); giữ ranh giới
 * cột là đủ để model không ghép nhầm ô.
 */
export function pageMarkdown(items: TextItem[]): string {
  return toRows(items)
    .map((cells) => cells.join(' | '))
    .join('\n')
    .trim();
}
