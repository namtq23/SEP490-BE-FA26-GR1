/**
 * UC-Q09 — nội dung email gửi báo giá cho đối tác.
 * Dựng từ export_snapshot (bản gửi khách đã chốt), nên email luôn khớp với bản in UC-Q01 và không có giá vốn.
 * HTML dùng style nội tuyến + bảng để hiển thị ổn trên Gmail/Outlook; kèm bản text thuần cho client không đọc HTML.
 */

export type EmailLanguage = 'vi' | 'en';

/** Các trường của export_snapshot mà email dùng (Kysely CamelCasePlugin đổi khoá JSONB sang camelCase). */
export interface QuotationEmailSnapshot {
  quotationNumber: string;
  version: number;
  tourName: string;
  partner: string;
  seller: string;
  currency: string;
  startDate: string;
  endDate: string;
  validUntil: string | null;
  payingGuests: number;
  focGuests: number;
  pricePerPerson: number | null;
  /**
   * Phụ thu phòng đơn chốt lúc gửi. Có `singleSupplementIncluded` (bản gửi từ 0045): tổng phụ thu các dòng lưu
   * trú, đã gồm trong Tổng và Giá / khách. Không có (bản gửi trước 0045): mức cho một khách, không gồm trong giá.
   */
  singleRoomSupplement?: number | null;
  singleSupplementIncluded?: boolean | null;
  total: number;
  itinerary?: { day: number; date: string | null; title: string | null; description: string | null }[] | null;
  terms?: { type: string; content: string; language: string }[] | null;
}

export interface QuotationEmailInput {
  snapshot: QuotationEmailSnapshot;
  language: EmailLanguage;
  /** Tên người nhận (partner_agent.contact_name); trống thì chào theo tên công ty. */
  contactName?: string | null;
  /** Lời nhắn Sale tự gõ trong hộp gửi; giữ xuống dòng. */
  message?: string | null;
  /** Email của Sale, hiện ở chữ ký để đối tác trả lời đúng người (Reply-To). */
  sellerEmail?: string | null;
}

const L = {
  vi: {
    subject: (s: QuotationEmailSnapshot) =>
      `[BBK Travel] Báo giá ${s.tourName} · ${s.quotationNumber} v${s.version}`,
    greet: (name: string) => `Kính gửi ${name},`,
    intro: 'BBK Travel xin gửi Quý đối tác báo giá cho chương trình dưới đây.',
    tour: 'Chương trình',
    code: 'Mã báo giá',
    dates: 'Thời gian',
    guests: 'Số khách',
    guestsValue: (pay: number, foc: number) => `${pay} khách${foc ? ` + ${foc} FOC` : ''}`,
    perPerson: 'Giá / khách',
    singleSupplement: 'Phụ thu phòng đơn (đã gồm trong giá)',
    singleSupplementLegacy: 'Phụ thu phòng đơn / khách',
    total: 'Tổng',
    validUntil: 'Hiệu lực đến',
    itinerary: 'Lịch trình',
    day: (n: number) => `Ngày ${n}`,
    terms: 'Điều khoản',
    closing: 'Nếu cần điều chỉnh, Quý đối tác vui lòng trả lời email này.',
    regards: 'Trân trọng,',
    auto: 'Email gửi từ hệ thống báo giá BBK Travel. Giá theo bản báo giá đã chốt ở trên.',
  },
  en: {
    subject: (s: QuotationEmailSnapshot) =>
      `[BBK Travel] Quotation ${s.tourName} · ${s.quotationNumber} v${s.version}`,
    greet: (name: string) => `Dear ${name},`,
    intro: 'BBK Travel is pleased to send you our quotation for the programme below.',
    tour: 'Programme',
    code: 'Quotation no.',
    dates: 'Travel dates',
    guests: 'Guests',
    guestsValue: (pay: number, foc: number) => `${pay} pax${foc ? ` + ${foc} FOC` : ''}`,
    perPerson: 'Price / pax',
    singleSupplement: 'Single supplement (included in price)',
    singleSupplementLegacy: 'Single supplement / pax',
    total: 'Total',
    validUntil: 'Valid until',
    itinerary: 'Itinerary',
    day: (n: number) => `Day ${n}`,
    terms: 'Terms',
    closing: 'If you need any changes, simply reply to this email.',
    regards: 'Best regards,',
    auto: 'Sent from the BBK Travel quotation system. Prices follow the confirmed quotation above.',
  },
} as const;

const esc = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Ngoại tệ luôn 2 số lẻ (254,40 USD); VND không có số lẻ. */
const money = (n: number, currency: string, lang: EmailLanguage) => {
  const digits = currency === 'VND' ? 0 : 2;
  const format = new Intl.NumberFormat(lang === 'vi' ? 'vi-VN' : 'en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${format.format(n)} ${currency}`;
};

/** YYYY-MM-DD → dd/mm/yyyy (vi) hoặc yyyy-mm-dd giữ nguyên (en, tránh nhầm tháng/ngày). */
const date = (iso: string, lang: EmailLanguage) => (lang === 'vi' ? iso.split('-').reverse().join('/') : iso);

export function renderQuotationEmail(input: QuotationEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const { snapshot: s, language: lang } = input;
  const t = L[lang];
  const name = input.contactName?.trim() || s.partner;
  const rows: [string, string][] = [
    [t.tour, s.tourName],
    [t.code, `${s.quotationNumber} v${s.version}`],
    [t.dates, `${date(s.startDate, lang)} → ${date(s.endDate, lang)}`],
    [t.guests, t.guestsValue(s.payingGuests, s.focGuests)],
    ...(s.pricePerPerson != null
      ? [[t.perPerson, money(s.pricePerPerson, s.currency, lang)] as [string, string]]
      : []),
    // E1-06: dòng riêng báo tổng phụ thu phòng đơn (đã gồm trong Tổng và Giá / khách).
    ...(s.singleRoomSupplement != null && Number(s.singleRoomSupplement) > 0
      ? [
          [
            s.singleSupplementIncluded ? t.singleSupplement : t.singleSupplementLegacy,
            money(Number(s.singleRoomSupplement), s.currency, lang),
          ] as [string, string],
        ]
      : []),
    [t.total, money(s.total, s.currency, lang)],
    ...(s.validUntil ? [[t.validUntil, date(s.validUntil, lang)] as [string, string]] : []),
  ];
  const days = (s.itinerary ?? []).filter((d) => d.title || d.description);
  const terms = (s.terms ?? []).filter((x) => x.language === lang && x.content.trim());
  const message = input.message?.trim();
  const signature = [s.seller, input.sellerEmail, 'BBK Travel'].filter(Boolean) as string[];

  const cell = 'padding:10px 14px;font-size:14px;border-top:1px solid #e5e7eb;';
  const html = `<!doctype html>
<html lang="${lang}">
  <body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:32px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
          <tr><td style="background:#1f2937;padding:20px 32px;font-size:18px;font-weight:700;color:#ffffff;">BBK Travel</td></tr>
          <tr><td style="padding:28px 32px;color:#374151;font-size:15px;line-height:1.6;">
            <p style="margin:0 0 12px;">${esc(t.greet(name))}</p>
            <p style="margin:0 0 16px;">${esc(t.intro)}</p>
            ${message ? `<p style="margin:0 0 16px;white-space:pre-wrap;">${esc(message)}</p>` : ''}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate;">
              ${rows
                .map(
                  ([k, v], i) =>
                    `<tr><td style="${cell}color:#6b7280;width:38%;${i ? '' : 'border-top:0;'}">${esc(k)}</td><td style="${cell}color:#111827;font-weight:600;${i ? '' : 'border-top:0;'}">${esc(v)}</td></tr>`,
                )
                .join('')}
            </table>
            ${
              days.length
                ? `<h3 style="margin:24px 0 8px;font-size:16px;color:#111827;">${esc(t.itinerary)}</h3>
            ${days
              .map(
                (d) =>
                  `<p style="margin:0 0 10px;"><strong>${esc(t.day(d.day))}${d.date ? ` · ${esc(date(d.date, lang))}` : ''}${d.title ? ` — ${esc(d.title)}` : ''}</strong>${d.description ? `<br>${esc(d.description)}` : ''}</p>`,
              )
              .join('')}`
                : ''
            }
            ${
              terms.length
                ? `<h3 style="margin:24px 0 8px;font-size:16px;color:#111827;">${esc(t.terms)}</h3>
            <ul style="margin:0;padding-left:20px;">${terms.map((x) => `<li style="white-space:pre-wrap;">${esc(x.content)}</li>`).join('')}</ul>`
                : ''
            }
            <p style="margin:24px 0 4px;">${esc(t.closing)}</p>
            <p style="margin:16px 0 0;">${esc(t.regards)}<br>${signature.map(esc).join('<br>')}</p>
          </td></tr>
          <tr><td style="padding:16px 32px;background:#f9fafb;color:#9ca3af;font-size:12px;line-height:1.6;">${esc(t.auto)}</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  const text = [
    t.greet(name),
    '',
    t.intro,
    ...(message ? ['', message] : []),
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(days.length
      ? [
          '',
          `${t.itinerary}:`,
          ...days.map(
            (d) =>
              `- ${t.day(d.day)}${d.date ? ` · ${date(d.date, lang)}` : ''}${d.title ? ` — ${d.title}` : ''}${d.description ? `: ${d.description}` : ''}`,
          ),
        ]
      : []),
    ...(terms.length ? ['', `${t.terms}:`, ...terms.map((x) => `- ${x.content}`)] : []),
    '',
    t.closing,
    '',
    t.regards,
    ...signature,
  ].join('\n');

  return { subject: t.subject(s), html, text };
}
