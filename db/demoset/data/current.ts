/*
 * Dữ liệu "đang chạy" tính đến 15/12/2026: yêu cầu tour cho từng tình huống AI, báo giá đang ở các trạng thái,
 * đoàn đang chạy / chờ feedback (để demo nhập CSV feedback và form web).
 */
import type { MarketKey } from './markets.js';
import type { AreaKey } from './catalog.js';

export interface ItineraryDay { dayNumber: number; title: string; province: string; places: string[]; hotel: string | null }
export interface RequestDef {
  code: string;
  partner: string;
  market: MarketKey;
  start: string;
  nights: number;
  adults: number;
  children?: number;
  guides?: number;
  areas: AreaKey[];
  star: '3_STD' | '4_STD' | '5_INTL' | '5_LOCAL';
  budget?: number;
  sourceText: string;
  requirements: string;
  language: string;
  dietary?: { type: string; count: number | null; note?: string | null }[];
  noShopping?: boolean;
  itinerary?: ItineraryDay[];
  otherRequests?: string[];
  /** Tình huống AI cần chứng minh (in vào hướng dẫn). */
  showcase?: string;
  seller?: 'SALE-01' | 'SALE-02';
}

export const REQUESTS: RequestDef[] = [
  {
    code: 'DM-YC-IN-VEG', partner: 'DM-IN-LP', market: 'IN', start: '2027-03-08', nights: 4, adults: 18, guides: 1,
    areas: ['HN', 'QN', 'NB'], star: '4_STD', budget: 780, language: 'en', seller: 'SALE-01',
    showcase: 'Gợi ý tour + rủi ro theo thị trường + đề xuất thay thế + nháp lịch trình FROM_TEMPLATE/COMPOSE (khách Ấn ăn chay, lớn tuổi)',
    sourceText: `Dear team,
Lotus Path Holidays would like a quotation for a group of 18 adults + 1 tour leader from New Delhi.
Travel: 08 Mar 2027 – 12 Mar 2027 (5 days 4 nights): Hanoi – Ha Long Bay – Ninh Binh.
Hotels 4 star. All 18 guests are strict vegetarian (6 of them follow Jain diet), please arrange vegetarian or Indian restaurants for every meal.
6 senior guests (above 65) - please avoid long climbing or too many stairs.
No shopping stops please. Budget around USD 780 per person.
Best regards, Arjun Mehta`,
    requirements: 'Toàn đoàn ăn chay (6 khách ăn Jain). 6 khách trên 65 tuổi: tránh leo bậc. Không ghé điểm mua sắm.',
    dietary: [{ type: 'VEGETARIAN', count: 18, note: 'Ăn chay toàn đoàn; 6 khách ăn Jain (không hành, tỏi, củ)' }],
    noShopping: true,
    otherRequests: ['6 khách trên 65 tuổi, hạn chế leo bậc và đi bộ nhiều'],
  },
  {
    code: 'DM-YC-CN-HL', partner: 'DM-CN-HH', market: 'CN', start: '2027-03-15', nights: 4, adults: 26, guides: 1,
    areas: ['HN', 'QN', 'NB'], star: '4_STD', budget: 620, language: 'zh', seller: 'SALE-01',
    showcase: 'Cùng tuyến với đoàn Ấn nhưng khách Trung Quốc: T01 lên đầu với điểm mạnh (hải sản, du thuyền)',
    sourceText: `您好！
华夏国际旅行社（广州）询价：2027年3月15日出发，河内—下龙湾—宁平 5天4晚，成人26位+领队1位。
酒店要求四星，下龙湾安排海鲜餐，想坐游船，可以安排珍珠店购物。
预算每人约620美元。请尽快报价，谢谢！李明`,
    requirements: 'Khách thích hải sản, du thuyền; chấp nhận điểm mua sắm.',
  },
  {
    code: 'DM-YC-MY-HALAL', partner: 'DM-MY-KL', market: 'MY', start: '2027-04-05', nights: 3, adults: 20,
    areas: ['DN'], star: '5_LOCAL', budget: 560, language: 'en', seller: 'SALE-02',
    showcase: 'Ràng buộc HALAL cứng: nháp lịch trình chỉ chọn nhà hàng có thẻ HALAL đã xác nhận; T16 xếp trên T11/T17',
    sourceText: `Hi, Seri Mutiara Travel here. Group of 20 Muslim travellers from Kuala Lumpur, Da Nang & Hoi An 4D3N, 5 Apr 2027.
All meals must be halal (no pork, no alcohol in cooking). Please include Ba Na Hills. Prayer time breaks needed. Budget USD 560/pax.`,
    requirements: 'Toàn bộ bữa ăn halal. Cần nghỉ để cầu nguyện. Có Bà Nà Hills.',
    dietary: [{ type: 'HALAL', count: 20, note: null }],
    otherRequests: ['Bố trí thời gian cầu nguyện trong ngày'],
  },
  {
    code: 'DM-YC-KR-DN', partner: 'DM-KR-HN', market: 'KR', start: '2027-04-12', nights: 3, adults: 22, guides: 1,
    areas: ['DN'], star: '4_STD', budget: 520, language: 'ko', seller: 'SALE-02',
    showcase: 'Khách Hàn: T17 (buffet Hoa Hạ) bị cảnh báo; Biển Xanh Mỹ Khê nay được khen (dữ liệu mới thắng dữ liệu cũ)',
    sourceText: `안녕하세요, 하누리투어입니다.
2027년 4월 12일 출발 다낭·호이안 3박 4일, 성인 22명 + 인솔자 1명 견적 부탁드립니다.
4성급 호텔, 바나힐, 호이안 야경 포함해 주세요. 쇼핑은 최소화 부탁드립니다. 1인 예산 약 520달러입니다.`,
    requirements: 'Có Bà Nà, phố cổ Hội An về đêm. Hạn chế mua sắm.',
    noShopping: true,
  },
  {
    code: 'DM-YC-HK-NTDL', partner: 'DM-HK-VC', market: 'HKMO', start: '2027-05-10', nights: 4, adults: 16,
    areas: ['NT', 'DL'], star: '4_STD', budget: 690, language: 'zh-TW', seller: 'SALE-01',
    showcase: 'Thị trường ít dữ liệu: điểm thị trường Hồng Kông mượn từ Đài Loan (độ gần 0,7)',
    sourceText: `你好，維多利亞港旅遊（香港）想詢價：2027年5月10日出發，芽莊—大叻 5天4晚，成人16位，四星酒店。
團員多數是退休長輩，行程請輕鬆一點，不要太多爬樓梯。預算每位約690美元。黃家明`,
    requirements: 'Đoàn hưu trí, nhịp nhẹ, ít leo bậc.',
    otherRequests: ['Khách lớn tuổi, lịch trình nhẹ nhàng'],
  },
  {
    code: 'DM-YC-TW-SAPA', partner: 'DM-TW-BD', market: 'TW', start: '2027-04-20', nights: 5, adults: 20, guides: 1,
    areas: ['HN', 'LC', 'QN'], star: '4_STD', budget: 880, language: 'zh-TW', seller: 'SALE-02',
    showcase: 'T06 bị cảnh báo PACE (bản Cát Cát, Fansipan) và chặng Hà Nội–Sa Pa; đề xuất thay Mường Hoa',
    sourceText: `您好，寶島旅遊（台北）詢價：2027/4/20 出發 河內—沙壩—下龍灣 6天5晚，成人20位+領隊1位，平均年齡62歲。
希望行程輕鬆，長輩走不了太多路。四星酒店。預算每位880美元。陳怡君`,
    requirements: 'Tuổi trung bình 62, lịch trình nhẹ nhàng, ít đi bộ.',
    otherRequests: ['Khách lớn tuổi, hạn chế đi bộ'],
  },
  {
    code: 'DM-YC-JP-HL', partner: 'DM-JP-SK', market: 'JP', start: '2027-03-22', nights: 3, adults: 12,
    areas: ['HN', 'QN'], star: '5_INTL', budget: 950, language: 'ja', seller: 'SALE-01',
    showcase: 'Thị trường mới (2 đoàn): độ tin cậy YẾU, AI nói rõ là thiếu dữ liệu, mượn Hàn Quốc (0,5)',
    sourceText: `さくらジャーニー（大阪）です。2027年3月22日出発、ハノイ・ハロン湾 4日間、大人12名、5つ星ホテル希望です。
ハロン湾クルーズと水上人形劇を入れてください。予算は1名約950ドルです。佐藤`,
    requirements: 'Có du thuyền Hạ Long, múa rối nước.',
  },
  {
    code: 'DM-YC-US-TREK', partner: 'DM-WE-AT', market: 'WEST', start: '2027-05-03', nights: 4, adults: 10,
    areas: ['HN', 'LC'], star: '3_STD', budget: 640, language: 'en', seller: 'SALE-02',
    showcase: 'Khởi đầu lạnh: thị trường Âu–Mỹ chưa có feedback → chỉ dùng điểm chung toàn thị trường × 0,5',
    sourceText: `Hello from Atlantic Explorer Tours (Boston). 10 active travelers, Hanoi + Sapa trekking, 5 days from May 3, 2027.
3-star boutique hotels are fine. We love hiking and village homestays. Budget USD 640 per person.`,
    requirements: 'Khách thích trekking, đi bộ bản làng.',
  },
  {
    code: 'DM-YC-CN-NT', partner: 'DM-CN-TL', market: 'CN', start: '2027-04-08', nights: 3, adults: 24,
    areas: ['NT'], star: '4_STD', budget: 480, language: 'zh', seller: 'SALE-01',
    showcase: 'T18 có khách sạn Sea Pearl bị chê ở mọi thị trường → đề xuất đổi sang Trần Phú Seaview, điểm sau khi sửa',
    sourceText: `天龙假期（昆明）询价：芽庄4天3晚，2027年4月8日，24人，四星酒店，含三岛游和泥浆浴。预算每人480美元。张伟`,
    requirements: 'Có tour 3 đảo và tắm bùn.',
  },
  {
    code: 'DM-YC-IN-CUS', partner: 'DM-IN-SG', market: 'IN', start: '2027-03-29', nights: 4, adults: 15,
    areas: ['HN', 'QN', 'NB'], star: '4_STD', budget: 820, language: 'en', seller: 'SALE-02',
    showcase: 'FROM_CUSTOMER: khách gửi sẵn lịch trình (có Mua Cave) → AI giữ khung, gắn dịch vụ có giá, cảnh báo Hang Múa và ăn chay',
    sourceText: `Saffron Global Tours - proposed itinerary for 15 pax (vegetarian), 29 Mar - 02 Apr 2027:
Day 1 Hanoi: Hoan Kiem Lake, Temple of Literature. Hotel 4*.
Day 2 Ha Long: Ha Long Bay Cruise, Sung Sot Cave.
Day 3 Ninh Binh: Trang An Boat Tour, Mua Cave.
Day 4 Hanoi: Ho Chi Minh Mausoleum, Old Quarter Cyclo Tour.
Day 5 Hanoi: departure.
Vegetarian meals for all. Budget USD 820.`,
    requirements: 'Theo lịch trình khách gửi; toàn đoàn ăn chay.',
    dietary: [{ type: 'VEGETARIAN', count: 15, note: null }],
    itinerary: [
      { dayNumber: 1, title: 'Hà Nội', province: 'Hà Nội', places: ['Hoan Kiem Lake', 'Temple of Literature'], hotel: null },
      { dayNumber: 2, title: 'Hạ Long', province: 'Quảng Ninh', places: ['Ha Long Bay Cruise', 'Sung Sot Cave'], hotel: null },
      { dayNumber: 3, title: 'Ninh Bình', province: 'Ninh Bình', places: ['Trang An Boat Tour', 'Mua Cave'], hotel: null },
      { dayNumber: 4, title: 'Hà Nội', province: 'Hà Nội', places: ['Ho Chi Minh Mausoleum', 'Old Quarter Cyclo Tour'], hotel: null },
      { dayNumber: 5, title: 'Tiễn sân bay', province: 'Hà Nội', places: [], hotel: null },
    ],
  },
  {
    code: 'DM-YC-SG-CMP', partner: 'DM-SG-ML', market: 'SG', start: '2027-05-17', nights: 6, adults: 14,
    areas: ['DN', 'NT', 'DL'], star: '4_STD', budget: 900, language: 'en', seller: 'SALE-01',
    showcase: 'COMPOSE: không tour mẫu nào đủ giống (điểm cao nhất < 0,55) nên FE hiện nút "Ghép lịch trình từ ngày mẫu"',
    sourceText: `Merlion Discovery Tours: 14 pax, 7D6N from 17 May 2027. Da Nang, Nha Trang beach and Da Lat flower city in one trip. 4-star hotels. Budget USD 900.`,
    requirements: 'Ghép Đà Nẵng – Nha Trang – Đà Lạt trong 7 ngày.',
  },
  {
    code: 'DM-YC-KR-BUDGET', partner: 'DM-KR-BS', market: 'KR', start: '2027-06-07', nights: 4, adults: 28,
    areas: ['HN', 'QN', 'NB'], star: '3_STD', budget: 360, language: 'ko', seller: 'SALE-02',
    showcase: 'Ngân sách thấp: so sánh giá ước tính của các tour gợi ý với ngân sách khách',
    sourceText: `부산블루트래블입니다. 2027년 6월 7일 하노이·하롱베이·닌빈 4박5일, 28명, 3성급. 1인 예산 360달러로 맞춰 주세요.`,
    requirements: 'Ngân sách thấp 360 USD/khách.',
  },
];

/** Yêu cầu thường (lấp danh sách): sinh theo mẫu. [mã, đối tác, thị trường, ngày đi, đêm, khách, vùng, tour mẫu dùng để báo giá, trạng thái báo giá] */
export type QuoteState = 'DRAFT' | 'SENT' | 'UNDER_REVIEW' | 'CONFIRMED' | 'CANCELLED' | 'PENDING_APPROVAL' | 'NONE';
export const FILLER: [string, string, MarketKey, string, number, number, AreaKey[], string, QuoteState][] = [
  ['DM-YC-2701', 'DM-CN-HN', 'CN', '2027-01-18', 4, 24, ['HN', 'QN', 'NB'], 'T01', 'CONFIRMED'],
  ['DM-YC-2702', 'DM-TW-NH', 'TW', '2027-01-25', 3, 18, ['DN'], 'T11', 'CONFIRMED'],
  ['DM-YC-2703', 'DM-KR-JJ', 'KR', '2027-02-03', 4, 20, ['DN'], 'T14', 'SENT'],
  ['DM-YC-2704', 'DM-CN-HH', 'CN', '2027-02-10', 5, 30, ['HN', 'QN', 'NB'], 'T10', 'SENT'],
  ['DM-YC-2705', 'DM-SG-OR', 'SG', '2027-02-14', 3, 12, ['SG', 'CT'], 'T23', 'UNDER_REVIEW'],
  ['DM-YC-2706', 'DM-IN-GJ', 'IN', '2027-02-22', 3, 22, ['DN'], 'T15', 'DRAFT'],
  ['DM-YC-2707', 'DM-MY-PG', 'MY', '2027-03-01', 4, 18, ['SG', 'CT'], 'T25', 'PENDING_APPROVAL'],
  ['DM-YC-2708', 'DM-TW-BD', 'TW', '2027-03-04', 4, 16, ['NT', 'DL'], 'T20', 'SENT'],
  ['DM-YC-2709', 'DM-KR-HN', 'KR', '2027-03-11', 3, 26, ['PQ'], 'T26', 'CONFIRMED'],
  ['DM-YC-2710', 'DM-CN-TL', 'CN', '2027-03-18', 3, 28, ['NT'], 'T18', 'CANCELLED'],
  ['DM-YC-2711', 'DM-HK-LO', 'HKMO', '2027-03-25', 5, 14, ['DN', 'HU'], 'T31', 'DRAFT'],
  ['DM-YC-2712', 'DM-SG-ML', 'SG', '2027-04-01', 3, 10, ['SG'], 'T36', 'SENT'],
  ['DM-YC-2713', 'DM-KR-BS', 'KR', '2027-04-15', 3, 24, ['HN', 'QN'], 'T03', 'UNDER_REVIEW'],
  ['DM-YC-2714', 'DM-CN-HN', 'CN', '2027-04-26', 4, 32, ['PQ'], 'T35', 'DRAFT'],
  ['DM-YC-2715', 'DM-TW-NH', 'TW', '2027-05-06', 4, 20, ['HU', 'DN'], 'T13', 'NONE'],
  ['DM-YC-2716', 'DM-IN-LP', 'IN', '2027-05-12', 3, 16, ['SG', 'CT'], 'T28', 'NONE'],
  ['DM-YC-2717', 'DM-WE-GL', 'WEST', '2027-05-20', 7, 8, ['HN', 'QN', 'DN'], 'T29', 'NONE'],
  ['DM-YC-2718', 'DM-CN-HH', 'CN', '2027-06-02', 6, 30, ['HN', 'QN', 'NB', 'LC'], 'T08', 'NONE'],
];

/** Đoàn tháng 12/2026: đã chạy xong chờ feedback (demo nhập CSV / form web) và đang chạy. [mã, đối tác, thị trường, tour, ngày đi, khách, trạng thái đoàn] */
export const LIVE_GROUPS: [string, string, MarketKey, string, string, number, 'AWAITING_FEEDBACK' | 'RUNNING' | 'PREPARING'][] = [
  ['DM-YC-2611', 'DM-IN-SG', 'IN', 'T01', '2026-11-30', 16, 'AWAITING_FEEDBACK'],
  ['DM-YC-2612', 'DM-CN-HH', 'CN', 'T01', '2026-12-02', 25, 'AWAITING_FEEDBACK'],
  ['DM-YC-2613', 'DM-KR-HN', 'KR', 'T11', '2026-12-07', 20, 'AWAITING_FEEDBACK'],
  ['DM-YC-2614', 'DM-TW-NH', 'TW', 'T20', '2026-12-12', 18, 'RUNNING'],
  ['DM-YC-2615', 'DM-SG-OR', 'SG', 'T04', '2026-12-20', 12, 'PREPARING'],
];
