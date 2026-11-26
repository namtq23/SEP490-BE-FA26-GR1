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

/**
 * Khác biệt có cấu trúc giữa tour và yêu cầu — BE tính, gửi model như dữ kiện chắc chắn. Model không tự so tỉnh /
 * số ngày / hạng KS (nó không biết vd Phú Quốc thuộc An Giang sau sáp nhập và hay nhận xét sai).
 */
export function tourFacts(
  request: { areaIds: number[]; durationDays: number | null; stars: number | null },
  tour: { areaIds: number[]; durationDays: number; hotelStars: number[] },
  areaName: (id: number) => string,
): string {
  const names = (ids: number[]) => (ids.length ? ids.map(areaName).join(', ') : 'không có');
  const lines = [
    `- Tỉnh trùng yêu cầu: ${names(tour.areaIds.filter((a) => request.areaIds.includes(a)))}`,
    `- Tỉnh yêu cầu mà tour thiếu: ${names(request.areaIds.filter((a) => !tour.areaIds.includes(a)))}`,
    `- Tỉnh tour có thêm: ${names(tour.areaIds.filter((a) => !request.areaIds.includes(a)))}`,
  ];
  const days = request.durationDays;
  const diff = days === null ? null : tour.durationDays - days;
  lines.push(
    `- Số ngày: tour ${tour.durationDays} ngày ${tour.durationDays - 1} đêm` +
      (diff === null
        ? ' (yêu cầu chưa rõ số ngày)'
        : diff === 0
          ? ', khớp yêu cầu'
          : diff > 0
            ? `, thừa ${diff} ngày so với yêu cầu ${days} ngày`
            : `, thiếu ${-diff} ngày so với yêu cầu ${days} ngày`),
  );
  const stars = [...new Set(tour.hotelStars)].sort();
  lines.push(
    `- Hạng KS: tour ${stars.length ? stars.map((s) => `${s}★`).join('/') : 'chưa rõ'}` +
      (request.stars ? `, yêu cầu ${request.stars}★` : ', yêu cầu không nêu'),
  );
  return lines.join('\n');
}
