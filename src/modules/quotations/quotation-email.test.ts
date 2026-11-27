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
    expect(mail.html).toContain('Kính gửi Anh Lâm — Happy Travel,');
    expect(mail.html).toContain('19 khách trả tiền + 1 FOC');
    expect(mail.html).toContain('254,40 USD');
    expect(mail.html).toContain('4.833,60 USD');
    expect(mail.html).toContain('19/11/2026 → 21/11/2026 · 3 ngày 2 đêm');
    expect(mail.html).toContain('Giá chưa gồm VAT');
    expect(mail.html).not.toContain('Excludes VAT');
    // Ngày không có tiêu đề/mô tả/dịch vụ thì bỏ qua.
    expect(mail.text).toContain('- NGÀY 1 · Thứ Năm, 19/11/2026 · Đà Nẵng – Bà Nà: Đón sân bay.');
    expect(mail.text).not.toContain('NGÀY 2');
    expect(mail.text).toContain('sale01@bbk.local');
  });

  it('E1-06: tổng phụ thu phòng đơn đã chốt hiện thành dòng riêng (HTML + text), ghi rõ đã gồm trong giá', () => {
    const included = { ...snapshot, singleRoomSupplement: 115, singleSupplementIncluded: true };
    const vi = renderQuotationEmail({ snapshot: included, language: 'vi' });
    expect(vi.html).toContain('Phụ thu phòng đơn (đã gồm trong giá)');
    expect(vi.html).toContain('115,00 USD');
    expect(vi.text).toContain('Phụ thu phòng đơn (đã gồm trong giá): 115,00 USD');
    // Tổng lấy từ snapshot (đã gồm phụ thu do recalculate_quotation), email không cộng thêm.
    expect(vi.text).toContain('Tổng đoàn: 4.833,60 USD');
    const en = renderQuotationEmail({ snapshot: included, language: 'en' });
    expect(en.text).toContain('Single room supplement (included in price): 115.00 USD');
    // Có bảng bậc: không thêm dòng "+ X" cộng thêm dưới bảng (phụ thu đã gồm trong giá).
    const paxTierPrices = {
      currency: 'USD',
      options: [{ code: 'A', name: '' }],
      rows: [{ min: 15, max: 19, foc: 1, cells: [{ code: 'A', price_per_person: 254.4 }] }],
    };
    const withTiers = renderQuotationEmail({ snapshot: { ...included, paxTierPrices }, language: 'vi' });
    expect(withTiers.html).not.toContain('+ 115,00');
    // Bản gửi trước E1-06 (không có cờ): giữ "+ X" dưới bảng bậc, không ghi "đã gồm trong giá".
    const legacy = renderQuotationEmail({
      snapshot: { ...snapshot, singleRoomSupplement: 44.8, paxTierPrices },
      language: 'vi',
    });
    expect(legacy.html).toContain('+ 44,80');
    expect(legacy.text).not.toContain('đã gồm trong giá');
    for (const value of [null, 0, undefined])
      expect(
        renderQuotationEmail({
          snapshot: { ...snapshot, singleRoomSupplement: value, singleSupplementIncluded: true },
          language: 'vi',
        }).text,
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

  it('#104: groups services per day, shows price tiers, inclusions/exclusions and a reply button', () => {
    const mail = renderQuotationEmail({
      snapshot: {
        ...snapshot,
        noShopping: true,
        singleRoomSupplement: 46,
        items: [
          { id: 1, day: 1, name: 'Khách sạn 4★ Đà Nẵng', quantity: 10, occurrences: 2, unit: 'ROOM' },
          { id: 2, day: 1, name: 'Ăn tối hải sản', quantity: 20, occurrences: 1, unit: 'MEAL' },
          { id: 3, day: 2, name: 'Xe 29 chỗ', quantity: 1, occurrences: 1, unit: 'TRIP' },
        ],
        terms: [
          { type: 'INCLUSION', content: 'Xe theo lịch trình\n- Vé tham quan', language: 'vi' },
          { type: 'EXCLUSION', content: 'Vé máy bay', language: 'vi' },
          { type: 'GENERAL', content: 'Giá chưa gồm VAT', language: 'vi' },
        ],
        paxTierPrices: {
          currency: 'USD',
          options: [{ code: 'A', name: '' }],
          rows: [
            { min: 10, max: 14, foc: 0, cells: [{ code: 'A', price_per_person: 300 }] },
            { min: 15, max: 19, foc: 1, cells: [{ code: 'A', price_per_person: 254.4 }] },
          ],
        },
      },
      language: 'vi',
      sellerEmail: 'sale01@bbk.local',
      itemCategories: new Map([
        [1, 'ACCOMMODATION'],
        [2, 'DINING'],
        [3, 'TRANSPORT'],
      ]),
    });
    expect(mail.html).toContain('Khách sạn 4★ Đà Nẵng · 10 phòng · 2 đêm');
    expect(mail.html).toContain('Bữa ăn');
    expect(mail.html).toContain('Vận chuyển');
    // Ngày 2 chỉ có dịch vụ (không tiêu đề) vẫn hiện.
    expect(mail.html).toContain('NGÀY 2');
    expect(mail.html).toContain('15 – 19 khách (đoàn này)');
    expect(mail.html).toContain('+ 46,00');
    expect(mail.html).toContain('Không có điểm mua sắm');
    expect(mail.html).toContain('• Xe theo lịch trình');
    expect(mail.html).toContain('• Vé tham quan');
    expect(mail.html).toContain('✕ Giá không bao gồm');
    expect(mail.html).toContain('mailto:sale01@bbk.local?subject=');
    expect(mail.text).toContain('Lưu trú: Khách sạn 4★ Đà Nẵng · 10 phòng · 2 đêm');
  });
});
