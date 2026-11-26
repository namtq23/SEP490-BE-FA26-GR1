import { describe, expect, it } from 'vitest';
import { renderQuotationEmail, type QuotationEmailSnapshot } from './quotation-email.js';

const snapshot: QuotationEmailSnapshot = {
  quotationNumber: 'BG-20261115-53E7',
  version: 2,
  tourName: 'Đà Nẵng – Hội An 3N2Đ',
  partner: 'Happy Travel',
  seller: 'Trần Thu Hà',
  currency: 'USD',
  startDate: '2026-11-19',
  endDate: '2026-11-21',
  validUntil: '2026-11-30',
  payingGuests: 19,
  focGuests: 1,
  pricePerPerson: 254.4,
  total: 4833.6,
  itinerary: [
    { day: 1, date: '2026-11-19', title: 'Đà Nẵng – Bà Nà', description: 'Đón sân bay.' },
    { day: 2, date: '2026-11-20', title: null, description: null },
  ],
  terms: [
    { type: 'GENERAL', content: 'Giá chưa gồm VAT', language: 'vi' },
    { type: 'GENERAL', content: 'Excludes VAT', language: 'en' },
  ],
};

describe('renderQuotationEmail (UC-Q09)', () => {
  it('builds a Vietnamese email from the sent snapshot', () => {
    const mail = renderQuotationEmail({
      snapshot,
      language: 'vi',
      contactName: 'Anh Lâm',
      message: 'Gửi anh báo giá mới\nđã giảm giá phòng.',
      sellerEmail: 'sale01@bbk.local',
    });
    expect(mail.subject).toBe('[BBK Travel] Báo giá Đà Nẵng – Hội An 3N2Đ · BG-20261115-53E7 v2');
    expect(mail.html).toContain('Kính gửi Anh Lâm,');
    expect(mail.html).toContain('19 khách + 1 FOC');
    expect(mail.html).toContain('254,40 USD');
    expect(mail.html).toContain('4.833,60 USD');
    expect(mail.html).toContain('19/11/2026 → 21/11/2026');
    expect(mail.html).toContain('Giá chưa gồm VAT');
    expect(mail.html).not.toContain('Excludes VAT');
    // Ngày không có tiêu đề/mô tả thì bỏ qua.
    expect(mail.text).toContain('- Ngày 1 · 19/11/2026 — Đà Nẵng – Bà Nà: Đón sân bay.');
    expect(mail.text).not.toContain('Ngày 2');
    expect(mail.text).toContain('sale01@bbk.local');
  });

  it('E1-06: tổng phụ thu phòng đơn đã chốt hiện thành dòng riêng (HTML + text), ghi rõ đã gồm trong giá', () => {
    const included = { ...snapshot, singleRoomSupplement: 115, singleSupplementIncluded: true };
    const vi = renderQuotationEmail({ snapshot: included, language: 'vi' });
    expect(vi.html).toContain('Phụ thu phòng đơn (đã gồm trong giá)');
    expect(vi.html).toContain('115,00 USD');
    expect(vi.text).toContain('Phụ thu phòng đơn (đã gồm trong giá): 115,00 USD');
    // Tổng lấy từ snapshot (đã gồm phụ thu do recalculate_quotation), email không cộng thêm.
    expect(vi.text).toContain('Tổng: 4.833,60 USD');
    const en = renderQuotationEmail({ snapshot: included, language: 'en' });
    expect(en.text).toContain('Single supplement (included in price): 115.00 USD');
    // Bản gửi trước 0045 (không có cờ): mức cho một khách, không ghi "đã gồm trong giá".
    const legacy = renderQuotationEmail({ snapshot: { ...snapshot, singleRoomSupplement: 44.8 }, language: 'vi' });
    expect(legacy.text).toContain('Phụ thu phòng đơn / khách: 44,80 USD');
    expect(legacy.text).not.toContain('đã gồm trong giá');
    for (const value of [null, 0, undefined])
      expect(
        renderQuotationEmail({ snapshot: { ...snapshot, singleRoomSupplement: value }, language: 'vi' }).text,
      ).not.toContain('Phụ thu phòng đơn');
  });

  it('greets the company when no contact name, switches to English and escapes HTML', () => {
    const mail = renderQuotationEmail({
      snapshot: { ...snapshot, tourName: '<b>Tour</b>', validUntil: null, pricePerPerson: null },
      language: 'en',
      message: '<script>x</script>',
    });
    expect(mail.subject).toContain('Quotation <b>Tour</b>');
    expect(mail.html).toContain('Dear Happy Travel,');
    expect(mail.html).toContain('&lt;b&gt;Tour&lt;/b&gt;');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('Valid until');
    expect(mail.html).not.toContain('Price / pax');
    expect(mail.html).toContain('Excludes VAT');
  });
});
