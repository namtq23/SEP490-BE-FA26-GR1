import { MEAL_CODES, type TourRequestExtraction } from './extraction.schema.js';

/** Một ngày trong lịch trình khách gửi (đã làm sạch) — saler xem/sửa trong form, lưu ở extraction.itinerary. */
export interface ItineraryDay {
  dayNumber: number;
  title: string;
  places: string[];
  province: string | null;
  hotel: string | null;
  hotelStars: number | null;
  meals: (typeof MEAL_CODES)[number][];
}

export interface MappedRefs {
  partnerCandidates: { id: number; code: string; name: string }[];
  areas: { mention: string; administrativeAreaId: number | null; name: string | null }[];
  marketSegmentId: number | null;
  starTierId: number | null;
}

export interface TourRequestDraft {
  partnerAgentId: number | null;
  startDate: string | null;
  endDate: string | null;
  nights: number | null;
  adultCount: number | null;
  childCount: number | null;
  guideCount: number | null;
  areaIds: number[];
  starTierId: number | null;
  marketSegmentId: number | null;
  budgetPerPerson: number | null;
  budgetCurrency: string | null;
  requirements: string | null;
  itinerary: ItineraryDay[];
}

const HOME = /溫暖的家|温暖的家|甜蜜的家|về nhà|home sweet home/i;
const CJK = /[\u3400-\u9fff\uf900-\ufaff]+/g;

/**
 * Tên khách sạn cho saler Việt: "X／或Y／或同級" → "X / Y hoặc tương đương"; bỏ tên dịch tiếng Trung khi còn
 * tên La-tinh; nơi nghỉ "溫暖的家" (về nước) → null.
 */
export function cleanHotel(raw: string | null | undefined): string | null {
  const v = (raw ?? '').trim();
  if (!v || HOME.test(v) || /^null$/i.test(v)) return null;
  const similar = /(或)?(同級|同级)|or similar/i.test(v);
  const parts = v
    .replace(/(或)?(同級|同级)|or similar|hoặc tương đương/gi, '')
    .split(/\s*(?:[／/]\s*或?|、|\s或\s*|\bor\b)\s*/i)
    .map((p) => {
      const latin = p.replace(CJK, ' ').replace(/\s+/g, ' ').trim();
      return /[A-Za-zÀ-ỹ]{3,}/.test(latin) ? latin : p.trim();
    })
    .map((p) => p.replace(/^[,，\s]+|[,，\s]+$/g, ''))
    .filter(Boolean);
  if (!parts.length) return similar ? 'hoặc tương đương' : null;
  return `${parts.join(' / ')}${similar ? ' hoặc tương đương' : ''}`;
}

/** Ô bữa ăn ghi "không có bữa": XXX, —, /, trống, tự túc (自理), không bao gồm (不含), ăn trên máy bay (機上). */
const NO_MEAL =
  /^(x+|-+|—+|–+|\/|／|無|无|none|n\/a|không|không có)$|自理|自備|自备|不含|不包|未含|tự túc|không bao gồm|機上|机上|máy bay|not included/i;

/** Bữa có trong chương trình: model chép nguyên văn ô bữa, BE quy ra B/L/D (model hay đánh dấu đủ 3 bữa). */
export function mealsFromNotes(notes: TourRequestExtraction['itinerary'][number]['mealNotes'] | undefined) {
  const has = (v: string | null | undefined) => !!v && !!v.trim() && !NO_MEAL.test(v.trim());
  return MEAL_CODES.filter((m) =>
    has(m === 'B' ? notes?.breakfast : m === 'L' ? notes?.lunch : notes?.dinner),
  );
}

const clip = (v: string | null | undefined, max: number) => {
  const t = (v ?? '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};

/**
 * Lịch trình từ model → dạng gọn cho form: theo thứ tự ngày, mỗi ngày một lần, cắt chuỗi quá dài,
 * bỏ ngày rỗng. Tối đa 60 ngày, 10 điểm/ngày.
 */
export function normalizeItinerary(days: TourRequestExtraction['itinerary'] | undefined): ItineraryDay[] {
  const seen = new Set<number>();
  return [...(days ?? [])]
    .filter((d) => Number.isInteger(d.dayNumber) && d.dayNumber >= 1 && d.dayNumber <= 60)
    .sort((a, b) => a.dayNumber - b.dayNumber)
    .filter((d) => !seen.has(d.dayNumber) && seen.add(d.dayNumber))
    .map((d) => ({
      dayNumber: d.dayNumber,
      title: clip(d.title, 200) ?? '',
      places: d.places.flatMap((p) => clip(p, 120) ?? []).slice(0, 10),
      province: clip(d.province, 100),
      hotel: clip(cleanHotel(d.hotel), 300),
      hotelStars: d.hotelStars && d.hotelStars >= 1 && d.hotelStars <= 5 ? d.hotelStars : null,
      meals: mealsFromNotes(d.mealNotes),
    }))
    .filter((d) => d.title || d.places.length || d.hotel);
}

const DIETARY_LABEL: Record<string, string> = {
  VEGETARIAN: 'ăn chay',
  VEGAN: 'ăn thuần chay',
  HALAL: 'ăn Halal',
  NO_PORK: 'không ăn thịt lợn',
  NO_BEEF: 'không ăn thịt bò',
  NO_SEAFOOD: 'không ăn hải sản',
  ALLERGY: 'dị ứng thực phẩm',
  OTHER: 'yêu cầu ăn uống riêng',
};

/**
 * Đoạn trích của ngày phải chứa DẠNG ngày/tháng thật: 20/01, 2027-01-20, 1月20日, 一月, 1월, "tháng 1",
 * "ngày 20", tên tháng tiếng Anh. Chỉ có số ngày ("5天4晚", "5 ngày") hay giờ bay ("16:45/18:35") thì không tính:
 * model đôi khi tự đặt ngày khi brochure chỉ ghi số ngày — khi đó bỏ ngày, không để saler tin nhầm.
 */
const DATE_PATTERNS = [
  /(?<![:\d])\d{1,4}\s*[/\-.]\s*\d{1,2}(?![:\d])/, // 20/01, 20-23, 2027-01
  /\d\s*[月日号號월일]/, // 1月, 20日, 20号, 1월
  /[一二三四五六七八九十]+\s*月/, // 一月
  /tháng\s*\d|\d+\s*tháng|ngày\s*\d{1,2}(?!\d|\s*đêm)/i, // "ngày 20" nhưng không "5 ngày 4 đêm"
  /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i,
];
export const hasDateEvidence = (evidence: string | null) =>
  !!evidence && DATE_PATTERNS.some((re) => re.test(evidence));

const isDate = (v: string | null): v is string =>
  !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Ghi chú yêu cầu bằng tiếng Việt cho ô "Yêu cầu" (ăn uống, không shopping, visa, yêu cầu khác). */
export function requirementsText(x: TourRequestExtraction): string | null {
  const parts: string[] = [];
  for (const d of x.dietary) {
    const who = d.count ? `${d.count} khách` : 'Có khách';
    parts.push(`${who} ${DIETARY_LABEL[d.type]}${d.note ? ` (${d.note})` : ''}.`);
  }
  if (x.noShopping) parts.push('Không shopping.');
  if (x.visaNeeded) parts.push('Cần hỗ trợ visa.');
  if (x.hotelStars) parts.push(`Khách sạn ${x.hotelStars}★.`);
  for (const r of x.otherRequests) {
    // Model hay lặp lại ý đã có cờ riêng ("Muốn không có điểm mua sắm" khi noShopping) — bỏ bản lặp.
    if (!r.trim() || (x.noShopping && /mua sắm|shopping|購物|购物/i.test(r))) continue;
    parts.push(r.trim().replace(/[.。]?$/, '.'));
  }
  const text = parts.join(' ').slice(0, 2000);
  return text || null;
}

/**
 * Dữ liệu điền form "Yêu cầu tour" (khớp TourRequestInput mở rộng) + cảnh báo cho saler. Thuần, không DB.
 */
export function buildDraft(x: TourRequestExtraction, mapped: MappedRefs, today: string) {
  const warnings: string[] = [];
  // Có đoạn trích mà đoạn đó không chứa ngày/tháng (vd chỉ "五天") → ngày là model đoán, bỏ đi.
  const guessed =
    !!(x.dates.startDate || x.dates.endDate) &&
    x.dates.evidence !== null &&
    !hasDateEvidence(x.dates.evidence);
  const dated = !guessed;
  if (guessed) warnings.push('Văn bản không ghi ngày đi cụ thể: đã bỏ ngày AI đoán, hãy nhập tay.');
  const startDate = dated && isDate(x.dates.startDate) ? x.dates.startDate : null;
  let endDate = dated && isDate(x.dates.endDate) ? x.dates.endDate : null;
  if (startDate && endDate && endDate < startDate) {
    warnings.push('Ngày về trước ngày đi: đã bỏ ngày về, hãy kiểm tra.');
    endDate = null;
  }
  if (startDate && startDate < today) warnings.push('Ngày đi đã qua.');
  if (!startDate && !guessed) warnings.push('Chưa xác định ngày đi.');
  const nights =
    x.nights ??
    (startDate && endDate ? Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) : null) ??
    (x.durationDays ? x.durationDays - 1 : null);
  if (!endDate && startDate && nights !== null) endDate = addDays(startDate, nights);

  const adults = x.guests.adults;
  const children = x.guests.children;
  if (!adults && !children) warnings.push('Thiếu số khách.');

  if (!mapped.partnerCandidates.length) warnings.push('Chưa xác định đối tác: chọn trong danh sách.');
  else if (mapped.partnerCandidates.length > 1)
    warnings.push('Có nhiều đối tác gần giống: chọn đúng đối tác.');

  const unmapped = mapped.areas.filter((a) => a.administrativeAreaId === null).map((a) => a.mention);
  if (unmapped.length) warnings.push(`Chưa xác định tỉnh/thành cho: ${unmapped.join(', ')}.`);
  if (x.market && !mapped.marketSegmentId)
    warnings.push(`Chưa có phân khúc cho thị trường ${x.market}: chọn tay.`);
  if (x.hotelStars && !mapped.starTierId) warnings.push(`Chưa có hạng ${x.hotelStars}★ trong danh mục.`);

  const areaIds = [
    ...new Set(mapped.areas.flatMap((a) => (a.administrativeAreaId ? [a.administrativeAreaId] : []))),
  ];
  const currency =
    x.budget.currency && /^[A-Za-z]{3}$/.test(x.budget.currency) ? x.budget.currency.toUpperCase() : null;
  const draft: TourRequestDraft = {
    partnerAgentId: mapped.partnerCandidates.length === 1 ? mapped.partnerCandidates[0]!.id : null,
    startDate,
    endDate,
    nights: nights !== null && nights >= 0 && nights <= 60 ? nights : null,
    adultCount: adults,
    childCount: children,
    guideCount: x.guests.guides,
    areaIds,
    starTierId: mapped.starTierId,
    marketSegmentId: mapped.marketSegmentId,
    budgetPerPerson: x.budget.amountPerPerson,
    budgetCurrency: x.budget.amountPerPerson !== null ? currency : null,
    requirements: requirementsText(x),
    itinerary: normalizeItinerary(x.itinerary),
  };
  return { draft, warnings };
}

function addDays(date: string, n: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
