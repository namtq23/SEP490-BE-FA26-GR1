/** UC-Q09 — chữ trong email báo giá theo ngôn ngữ (vi / en). */
export type EmailLanguage = 'vi' | 'en';

/** Loại dịch vụ của dòng báo giá (service_category) → nhóm hiển thị trong từng ngày. */
export type ServiceGroup = 'ACCOMMODATION' | 'DINING' | 'TRANSPORT' | 'ATTRACTION' | 'OTHER';
export const SERVICE_GROUP_ORDER: ServiceGroup[] = [
  'ACCOMMODATION',
  'DINING',
  'TRANSPORT',
  'ATTRACTION',
  'OTHER',
];

interface Labels {
  subject: (tour: string, code: string, version: number) => string;
  preheader: (
    tour: string,
    dates: string,
    guests: string,
    price: string | null,
    valid: string | null,
  ) => string;
  heading: string;
  greet: (name: string) => string;
  intro: (tour: string) => string;
  summary: string;
  tour: string;
  code: string;
  codeValue: (code: string, version: number) => string;
  dates: string;
  duration: (days: number, nights: number) => string;
  guests: string;
  guestsValue: (pay: number, foc: number) => string;
  perPerson: string;
  total: string;
  policy: string;
  noShopping: string;
  withShopping: string;
  validUntil: string;
  validUntilValue: (date: string) => string;
  tiers: string;
  tiersNote: (currency: string) => string;
  tierGuests: string;
  tierFoc: string;
  tierPrice: string;
  tierRange: (min: number, max: number) => string;
  tierCurrent: string;
  option: (code: string, name: string) => string;
  singleRoom: string;
  /** E1-06: tổng phụ thu phòng đơn các dòng lưu trú, đã gồm trong Tổng đoàn và Giá / khách. */
  singleRoomIncluded: string;
  itinerary: string;
  day: (n: number) => string;
  groups: Record<ServiceGroup, string>;
  rooms: (rooms: number, nights: number) => string;
  inclusions: string;
  exclusions: string;
  terms: string;
  cta: (valid: string | null) => string;
  ctaButton: string;
  confirmSubject: (code: string, version: number) => string;
  regards: string;
  footer: (code: string, version: number) => string;
  weekday: (d: Date) => string;
}

const VI_WEEKDAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const LABELS: Record<EmailLanguage, Labels> = {
  vi: {
    subject: (tour, code, v) => `[BBK Travel] Báo giá ${tour} · ${code} v${v}`,
    preheader: (tour, dates, guests, price, valid) =>
      [`Báo giá ${tour}`, dates, guests, price && `${price}/khách`, valid && `hiệu lực đến ${valid}`]
        .filter(Boolean)
        .join(' · '),
    heading: 'Báo giá tour',
    greet: (name) => `Kính gửi ${name},`,
    intro: (tour) =>
      `BBK Travel trân trọng gửi Quý đối tác báo giá cho chương trình ${tour}. Chi tiết lịch trình, dịch vụ và giá ở bên dưới.`,
    summary: 'Tóm tắt báo giá',
    tour: 'Chương trình',
    code: 'Mã báo giá',
    codeValue: (code, v) => `${code} · phiên bản ${v}`,
    dates: 'Thời gian',
    duration: (d, n) => `${d} ngày ${n} đêm`,
    guests: 'Số khách',
    guestsValue: (pay, foc) => `${pay} khách trả tiền${foc ? ` + ${foc} FOC` : ''}`,
    perPerson: 'Giá / khách',
    total: 'Tổng đoàn',
    policy: 'Chính sách',
    noShopping: 'Không có điểm mua sắm',
    withShopping: 'Có điểm mua sắm',
    validUntil: 'Hiệu lực báo giá',
    validUntilValue: (d) => `Đến hết ${d}`,
    tiers: 'Giá theo số khách',
    tiersNote: (c) => `Đơn vị: ${c} / khách trả tiền.`,
    tierGuests: 'Số khách trả tiền',
    tierFoc: 'FOC',
    tierPrice: 'Giá / khách',
    tierRange: (min, max) => `${min} – ${max} khách`,
    tierCurrent: '(đoàn này)',
    option: (code, name) => `Phương án ${code}${name ? ` · ${name}` : ''}`,
    singleRoom: 'Phụ thu phòng đơn',
    singleRoomIncluded: 'Phụ thu phòng đơn (đã gồm trong giá)',
    itinerary: 'Lịch trình chi tiết',
    day: (n) => `Ngày ${n}`,
    groups: {
      ACCOMMODATION: 'Lưu trú',
      DINING: 'Bữa ăn',
      TRANSPORT: 'Vận chuyển',
      ATTRACTION: 'Tham quan',
      OTHER: 'Dịch vụ khác',
    },
    rooms: (r, n) => `${r} phòng · ${n} đêm`,
    inclusions: '✓ Giá bao gồm',
    exclusions: '✕ Giá không bao gồm',
    terms: 'Điều khoản',
    cta: (valid) =>
      valid
        ? `Quý đối tác vui lòng xác nhận hoặc gửi yêu cầu điều chỉnh bằng cách trả lời email này trước ${valid}.`
        : 'Quý đối tác vui lòng xác nhận hoặc gửi yêu cầu điều chỉnh bằng cách trả lời email này.',
    ctaButton: 'Trả lời / xác nhận báo giá',
    confirmSubject: (code, v) => `Xác nhận báo giá ${code} v${v}`,
    regards: 'Trân trọng,',
    footer: (code, v) => `Email gửi từ hệ thống báo giá BBK Travel. Giá theo báo giá ${code} phiên bản ${v}.`,
    weekday: (d) => VI_WEEKDAYS[d.getUTCDay()]!,
  },
  en: {
    subject: (tour, code, v) => `[BBK Travel] Quotation ${tour} · ${code} v${v}`,
    preheader: (tour, dates, guests, price, valid) =>
      [`Quotation ${tour}`, dates, guests, price && `${price}/pax`, valid && `valid until ${valid}`]
        .filter(Boolean)
        .join(' · '),
    heading: 'Tour quotation',
    greet: (name) => `Dear ${name},`,
    intro: (tour) =>
      `BBK Travel is pleased to send you our quotation for ${tour}. The itinerary, services and prices are detailed below.`,
    summary: 'Quotation summary',
    tour: 'Programme',
    code: 'Quotation no.',
    codeValue: (code, v) => `${code} · version ${v}`,
    dates: 'Travel dates',
    duration: (d, n) => `${d} day${d === 1 ? '' : 's'} ${n} night${n === 1 ? '' : 's'}`,
    guests: 'Guests',
    guestsValue: (pay, foc) => `${pay} paying pax${foc ? ` + ${foc} FOC` : ''}`,
    perPerson: 'Price / pax',
    total: 'Group total',
    policy: 'Policy',
    noShopping: 'No shopping stops',
    withShopping: 'Includes shopping stops',
    validUntil: 'Valid until',
    validUntilValue: (d) => d,
    tiers: 'Price by group size',
    tiersNote: (c) => `Unit: ${c} per paying guest.`,
    tierGuests: 'Paying guests',
    tierFoc: 'FOC',
    tierPrice: 'Price / pax',
    tierRange: (min, max) => `${min} – ${max} pax`,
    tierCurrent: '(this group)',
    option: (code, name) => `Option ${code}${name ? ` · ${name}` : ''}`,
    singleRoom: 'Single room supplement',
    singleRoomIncluded: 'Single room supplement (included in price)',
    itinerary: 'Detailed itinerary',
    day: (n) => `Day ${n}`,
    groups: {
      ACCOMMODATION: 'Accommodation',
      DINING: 'Meals',
      TRANSPORT: 'Transport',
      ATTRACTION: 'Sightseeing',
      OTHER: 'Other services',
    },
    rooms: (r, n) => `${r} room${r === 1 ? '' : 's'} · ${n} night${n === 1 ? '' : 's'}`,
    inclusions: '✓ Price includes',
    exclusions: '✕ Price excludes',
    terms: 'Terms',
    cta: (valid) =>
      valid
        ? `Please confirm or send any changes by replying to this email before ${valid}.`
        : 'Please confirm or send any changes by replying to this email.',
    ctaButton: 'Reply / confirm quotation',
    confirmSubject: (code, v) => `Confirm quotation ${code} v${v}`,
    regards: 'Best regards,',
    footer: (code, v) =>
      `Sent from the BBK Travel quotation system. Prices follow quotation ${code} version ${v}.`,
    weekday: (d) => EN_WEEKDAYS[d.getUTCDay()]!,
  },
};
