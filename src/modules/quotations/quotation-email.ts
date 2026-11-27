/**
 * UC-Q09 — nội dung email gửi báo giá cho đối tác (issue #104: bản đầy đủ theo mẫu specs/email-104).
 * Dựng từ export_snapshot (bản gửi khách đã chốt), nên email luôn khớp với bản in UC-Q01 và không có giá vốn.
 * File này tính "mô hình" email (các khối, dòng đã định dạng); quotation-email-html.ts dựng HTML từ đó.
 */
import {
  LABELS,
  SERVICE_GROUP_ORDER,
  type EmailLanguage,
  type ServiceGroup,
} from './quotation-email-labels.js';
import { renderEmailHtml } from './quotation-email-html.js';
import type { PaxTierPriceSnapshot } from './quotation-pax-tier-snapshot.js';

export type { EmailLanguage } from './quotation-email-labels.js';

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
  total: number;
  noShopping?: boolean | null;
  /**
   * Phụ thu phòng đơn chốt lúc gửi. Có `singleSupplementIncluded` (bản gửi từ E1-06 / 0048): tổng phụ thu các dòng
   * lưu trú, đã gồm trong Tổng và Giá / khách. Không có (bản gửi trước): mức cho một khách, không gồm trong giá.
   */
  singleRoomSupplement?: number | null;
  singleSupplementIncluded?: boolean | null;
  itinerary?: { day: number; date: string | null; title: string | null; description: string | null }[] | null;
  items?:
    | { id: number; day: number | null; name: string; quantity: number; occurrences: number; unit: string }[]
    | null;
  terms?: { type: string; content: string; language: string }[] | null;
  /** Bảng giá bậc chốt lúc gửi (UC-Q02); báo giá chưa gửi thì service tính tạm để xem trước. */
  paxTierPrices?: PaxTierPriceSnapshot | null;
}

export interface QuotationEmailInput {
  snapshot: QuotationEmailSnapshot;
  language: EmailLanguage;
  /** Tên người nhận (partner_agent.contact_name); trống thì chào theo tên công ty. */
  contactName?: string | null;
  /** Lời nhắn Sale tự gõ trong hộp gửi; giữ xuống dòng. */
  message?: string | null;
  /** Email của Sale: hiện ở chữ ký và nút "Trả lời" (Reply-To). */
  sellerEmail?: string | null;
  /** service_category của từng dòng (theo id trong snapshot.items) để gom dịch vụ theo ngày. */
  itemCategories?: ReadonlyMap<number, string | null>;
}

export interface EmailModel {
  lang: EmailLanguage;
  subject: string;
  preheader: string;
  heading: string;
  codeLine: string;
  greeting: string;
  intro: string;
  message: string | null;
  summaryTitle: string;
  summary: { label: string; value: string; tone?: 'price' | 'warn' }[];
  tiers: {
    title: string;
    note: string;
    head: string[];
    rows: { cells: string[]; current: boolean }[];
    singleRoom: { label: string; value: string } | null;
  } | null;
  itineraryTitle: string;
  days: {
    badge: string;
    date: string | null;
    title: string | null;
    description: string | null;
    groups: { label: string; lines: string[] }[];
  }[];
  inclusions: { title: string; lines: string[] } | null;
  exclusions: { title: string; lines: string[] } | null;
  terms: { title: string; lines: string[] } | null;
  cta: string;
  ctaButton: { label: string; href: string } | null;
  regards: string;
  signature: string[];
  footer: string;
}

/** Ngoại tệ luôn 2 số lẻ (254,40 USD); VND không có số lẻ. */
const money = (n: number, currency: string, lang: EmailLanguage, withCode = true) => {
  const digits = currency === 'VND' ? 0 : 2;
  const text = new Intl.NumberFormat(lang === 'vi' ? 'vi-VN' : 'en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
  return withCode ? `${text} ${currency}` : text;
};

/** YYYY-MM-DD → dd/mm/yyyy (vi) hoặc giữ yyyy-mm-dd (en, tránh nhầm tháng/ngày). */
const date = (iso: string, lang: EmailLanguage) => (lang === 'vi' ? iso.split('-').reverse().join('/') : iso);
const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

const GROUP_OF: Record<string, ServiceGroup> = {
  ACCOMMODATION: 'ACCOMMODATION',
  DINING: 'DINING',
  TRANSPORT: 'TRANSPORT',
  ATTRACTION: 'ATTRACTION',
};

/** Điều khoản nhiều dòng → mỗi dòng một gạch đầu dòng (bỏ ký hiệu "-", "•" người nhập tự gõ). */
const bullets = (contents: string[]) =>
  contents
    .flatMap((c) => c.split(/\r?\n/))
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);

export function buildEmailModel(input: QuotationEmailInput): EmailModel {
  const { snapshot: s, language: lang } = input;
  const t = LABELS[lang];
  const days = Math.max(dayCount(s.startDate, s.endDate), 1);
  const dates = `${date(s.startDate, lang)} → ${date(s.endDate, lang)}`;
  const guests = t.guestsValue(s.payingGuests, s.focGuests);
  const price = s.pricePerPerson != null ? money(s.pricePerPerson, s.currency, lang) : null;
  const valid = s.validUntil ? date(s.validUntil, lang) : null;

  const supplementAmount =
    s.singleRoomSupplement != null && Number(s.singleRoomSupplement) > 0 ? Number(s.singleRoomSupplement) : null;
  const included = s.singleSupplementIncluded ? supplementAmount : null;

  const summary: EmailModel['summary'] = [
    { label: t.tour, value: s.tourName },
    { label: t.code, value: t.codeValue(s.quotationNumber, s.version) },
    { label: t.dates, value: `${dates} · ${t.duration(days, days - 1)}` },
    { label: t.guests, value: guests },
    ...(price ? [{ label: t.perPerson, value: price, tone: 'price' as const }] : []),
    { label: t.total, value: money(s.total, s.currency, lang) },
    // E1-06: tổng phụ thu phòng đơn đã gồm trong Tổng và Giá / khách → dòng riêng để đối tác thấy, không cộng thêm.
    ...(included ? [{ label: t.singleRoomIncluded, value: money(included, s.currency, lang) }] : []),
    ...(s.noShopping != null
      ? [{ label: t.policy, value: s.noShopping ? t.noShopping : t.withShopping }]
      : []),
    ...(valid ? [{ label: t.validUntil, value: t.validUntilValue(valid), tone: 'warn' as const }] : []),
  ];

  const tierSource = s.paxTierPrices;
  const options = tierSource?.options ?? [];
  const multi = options.length > 1;
  // Bản gửi trước E1-06: mức cho một khách, cộng thêm ngoài giá → giữ dòng "+ X" dưới bảng bậc.
  const supplement = s.singleSupplementIncluded ? null : supplementAmount;
  const tiers: EmailModel['tiers'] = tierSource?.rows.length
    ? {
        title: t.tiers,
        note: t.tiersNote(tierSource.currency || s.currency),
        head: [
          t.tierGuests,
          t.tierFoc,
          ...(multi ? options.map((o) => t.option(o.code, o.name)) : [t.tierPrice]),
        ],
        rows: tierSource.rows.map((r) => {
          const current = s.payingGuests >= r.min && s.payingGuests <= r.max;
          const prices = (
            multi ? options.map((o) => r.cells.find((c) => c.code === o.code)) : [r.cells[0]]
          ).map((c) => (c ? money(c.price_per_person, tierSource.currency || s.currency, lang, false) : '—'));
          return {
            cells: [
              `${t.tierRange(r.min, r.max)}${current ? ` ${t.tierCurrent}` : ''}`,
              r.foc ? String(r.foc) : '—',
              ...prices,
            ],
            current,
          };
        }),
        singleRoom: supplement
          ? { label: t.singleRoom, value: `+ ${money(supplement, s.currency, lang, false)}` }
          : null,
      }
    : null;

  const categories = input.itemCategories ?? new Map<number, string | null>();
  const items = s.items ?? [];
  const dayList = (s.itinerary ?? []).map((d) => {
    const groups = SERVICE_GROUP_ORDER.map((g) => {
      const lines = items
        .filter((i) => i.day === d.day && (GROUP_OF[categories.get(i.id) ?? ''] ?? 'OTHER') === g)
        .map((i) =>
          g === 'ACCOMMODATION'
            ? `${i.name} · ${t.rooms(Number(i.quantity), Number(i.occurrences))}`
            : Number(i.occurrences) > 1
              ? `${i.name} × ${Number(i.occurrences)}`
              : i.name,
        );
      return { label: t.groups[g], lines };
    }).filter((g) => g.lines.length);
    const when = d.date ? new Date(`${d.date}T00:00:00Z`) : null;
    return {
      badge: t.day(d.day).toUpperCase(),
      date: when && d.date ? `${t.weekday(when)}, ${date(d.date, lang)}` : null,
      title: d.title?.trim() || null,
      description: d.description?.trim() || null,
      groups,
    };
  });

  const terms = (s.terms ?? []).filter((x) => x.language === lang && x.content.trim());
  const ofType = (type: string) => bullets(terms.filter((x) => x.type === type).map((x) => x.content));
  const inclusions = ofType('INCLUSION');
  const exclusions = ofType('EXCLUSION');
  const others = bullets(
    terms.filter((x) => x.type !== 'INCLUSION' && x.type !== 'EXCLUSION').map((x) => x.content),
  );
  const message = input.message?.trim() || null;
  const sellerEmail = input.sellerEmail?.trim() || null;

  return {
    lang,
    subject: t.subject(s.tourName, s.quotationNumber, s.version),
    preheader: t.preheader(s.tourName, dates, guests, price, valid),
    heading: t.heading,
    codeLine: `${s.quotationNumber} v${s.version}`,
    greeting: t.greet(input.contactName?.trim() ? `${input.contactName.trim()} — ${s.partner}` : s.partner),
    intro: t.intro(s.tourName),
    message,
    summaryTitle: t.summary,
    summary,
    tiers,
    itineraryTitle: t.itinerary,
    days: dayList.filter((d) => d.title || d.description || d.groups.length),
    inclusions: inclusions.length ? { title: t.inclusions, lines: inclusions } : null,
    exclusions: exclusions.length ? { title: t.exclusions, lines: exclusions } : null,
    terms: others.length ? { title: t.terms, lines: others } : null,
    cta: t.cta(valid),
    ctaButton: sellerEmail
      ? {
          label: t.ctaButton,
          href: `mailto:${sellerEmail}?subject=${encodeURIComponent(t.confirmSubject(s.quotationNumber, s.version))}`,
        }
      : null,
    regards: t.regards,
    signature: [s.seller, 'BBK Travel', sellerEmail].filter((x): x is string => !!x),
    footer: t.footer(s.quotationNumber, s.version),
  };
}

/** Bản text thuần cho email client không đọc HTML. */
function renderEmailText(m: EmailModel): string {
  const section = (title: string, lines: string[]) => (lines.length ? ['', `${title}:`, ...lines] : []);
  return [
    m.greeting,
    '',
    m.intro,
    ...(m.message ? ['', m.message] : []),
    ...section(
      m.summaryTitle,
      m.summary.map((r) => `${r.label}: ${r.value}`),
    ),
    ...(m.tiers
      ? section(m.tiers.title, [
          ...m.tiers.rows.map((r) => `- ${r.cells.join(' | ')}`),
          ...(m.tiers.singleRoom ? [`- ${m.tiers.singleRoom.label}: ${m.tiers.singleRoom.value}`] : []),
        ])
      : []),
    ...section(
      m.itineraryTitle,
      m.days.flatMap((d) => [
        `- ${[d.badge, d.date, d.title].filter(Boolean).join(' · ')}${d.description ? `: ${d.description}` : ''}`,
        ...d.groups.map((g) => `    ${g.label}: ${g.lines.join('; ')}`),
      ]),
    ),
    ...(m.inclusions
      ? section(
          m.inclusions.title,
          m.inclusions.lines.map((l) => `- ${l}`),
        )
      : []),
    ...(m.exclusions
      ? section(
          m.exclusions.title,
          m.exclusions.lines.map((l) => `- ${l}`),
        )
      : []),
    ...(m.terms
      ? section(
          m.terms.title,
          m.terms.lines.map((l) => `- ${l}`),
        )
      : []),
    '',
    m.cta,
    '',
    m.regards,
    ...m.signature,
  ].join('\n');
}

export function renderQuotationEmail(input: QuotationEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const model = buildEmailModel(input);
  return { subject: model.subject, html: renderEmailHtml(model), text: renderEmailText(model) };
}
