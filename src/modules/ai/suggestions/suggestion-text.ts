import { redact } from '../redact.js';

export interface RequestFacts {
  durationDays: number | null;
  areaNames: string[];
  stars: number | null;
  marketName: string | null;
  guests: number;
  requirements: string | null;
  otherRequests: string[];
}

/** Số ngày của yêu cầu: số đêm + 1, hoặc từ ngày đi/ngày về; null nếu chưa rõ. */
export function requestDuration(r: {
  nights: number | null;
  startDate: string | null;
  endDate: string | null;
}) {
  if (r.nights !== null) return r.nights + 1;
  if (r.startDate && r.endDate)
    return Math.round((Date.parse(r.endDate) - Date.parse(r.startDate)) / 86_400_000) + 1;
  return null;
}

/**
 * Mô tả yêu cầu bằng tiếng Việt — dùng làm câu truy vấn tìm lai và phần "yêu cầu" gửi model.
 * Không có ngân sách/giá (quyết định Q6), văn bản tự do đã che dữ liệu cá nhân.
 */
export function describeRequest(f: RequestFacts) {
  const lines: string[] = [];
  const head = [
    f.durationDays ? `${f.durationDays} ngày ${Math.max(0, f.durationDays - 1)} đêm` : null,
    f.areaNames.length ? `khu vực ${f.areaNames.join(', ')}` : null,
    f.stars ? `KS ${f.stars}★` : null,
    f.marketName ? `khách thị trường ${f.marketName}` : null,
    f.guests ? `${f.guests} khách` : null,
  ].filter(Boolean);
  lines.push(head.join(' · '));
  const free = [f.requirements ?? '', ...f.otherRequests]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');
  if (free) lines.push(`Yêu cầu: ${redact(free).text}`);
  return lines.join('\n');
}
