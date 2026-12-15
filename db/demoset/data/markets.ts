/* Thị trường, quốc gia, đại lý đối tác, độ gần giữa thị trường, tên khách theo thị trường. */
export type MarketKey = 'CN' | 'TW' | 'HKMO' | 'KR' | 'IN' | 'MY' | 'SG' | 'JP' | 'WEST';
export type Lang = 'zh' | 'zh-TW' | 'ko' | 'en' | 'ja';

export interface MarketDef { key: MarketKey; name: string; countries: string[]; markup: [number, number]; lang: Lang; nationality: string[]; source: 'GOOGLE_FORM' | 'WENJUANXING'; rating: number; desc: string }
export const MARKETS: MarketDef[] = [
  { key: 'CN', name: 'Trung Quốc đại lục', countries: ['CN'], markup: [12, 18], lang: 'zh', nationality: ['中国', '中国', 'China'], source: 'WENJUANXING', rating: 4.35, desc: 'Đoàn đông, thích hải sản, mua sắm, du thuyền.' },
  { key: 'TW', name: 'Đài Loan', countries: ['TW'], markup: [14, 20], lang: 'zh-TW', nationality: ['台灣', '台灣', 'Taiwan'], source: 'GOOGLE_FORM', rating: 4.3, desc: 'Nhiều khách lớn tuổi, chuộng nhịp chậm, ít leo trèo.' },
  { key: 'HKMO', name: 'Hồng Kông – Macau', countries: ['HK', 'MO'], markup: [15, 22], lang: 'zh-TW', nationality: ['香港', 'Hong Kong', 'Macau'], source: 'GOOGLE_FORM', rating: 4.2, desc: 'Ít dữ liệu riêng; gần thị trường Đài Loan.' },
  { key: 'KR', name: 'Hàn Quốc', countries: ['KR'], markup: [12, 18], lang: 'ko', nationality: ['Korea', '韩国', 'Korean'], source: 'GOOGLE_FORM', rating: 4.25, desc: 'Thích Đà Nẵng, đồ nướng, lịch trình gọn.' },
  { key: 'IN', name: 'Ấn Độ', countries: ['IN'], markup: [10, 15], lang: 'en', nationality: ['India', 'Indian', 'INDIA'], source: 'GOOGLE_FORM', rating: 4.05, desc: 'Nhiều khách ăn chay/Jain, nhạy cảm với leo dốc và điểm mua sắm.' },
  { key: 'MY', name: 'Malaysia', countries: ['MY'], markup: [12, 16], lang: 'en', nationality: ['Malaysia', 'Malaysian', 'MALAYSIA'], source: 'GOOGLE_FORM', rating: 4.15, desc: 'Khách Hồi giáo cần nhà hàng halal.' },
  { key: 'SG', name: 'Singapore', countries: ['SG'], markup: [14, 20], lang: 'en', nationality: ['Singapore', 'Singaporean'], source: 'GOOGLE_FORM', rating: 4.3, desc: 'Đoàn hay ghép nhiều quốc tịch.' },
  { key: 'JP', name: 'Nhật Bản', countries: ['JP'], markup: [15, 22], lang: 'ja', nationality: ['日本', 'Japan'], source: 'GOOGLE_FORM', rating: 4.1, desc: 'Thị trường mới, rất ít dữ liệu (độ tin cậy YẾU).' },
  { key: 'WEST', name: 'Âu – Mỹ – Úc', countries: ['US', 'GB', 'AU', 'FR', 'DE'], markup: [18, 25], lang: 'en', nationality: ['USA', 'Australia'], source: 'GOOGLE_FORM', rating: 4.3, desc: 'Chưa có lịch sử feedback (khởi đầu lạnh).' },
];
export const MARKET = Object.fromEntries(MARKETS.map((m) => [m.key, m])) as Record<MarketKey, MarketDef>;

/** Bảng country chỉ có VN: thêm các nước để map quốc tịch và lọc visa. Tên tiếng Anh để AI map theo tên. */
export const COUNTRIES: [string, string][] = [
  ['CN', 'China'], ['TW', 'Taiwan'], ['HK', 'Hong Kong'], ['MO', 'Macau'], ['KR', 'Korea'], ['IN', 'India'],
  ['MY', 'Malaysia'], ['SG', 'Singapore'], ['JP', 'Japan'], ['US', 'United States'], ['GB', 'United Kingdom'],
  ['AU', 'Australia'], ['FR', 'France'], ['DE', 'Germany'], ['TH', 'Thailand'],
];

/** Thị trường gần nhau (BE-AIT-12): dùng khi thị trường đích thiếu dữ liệu. */
export const AFFINITY: [MarketKey, MarketKey, number][] = [
  ['TW', 'HKMO', 0.7], ['CN', 'TW', 0.5], ['CN', 'HKMO', 0.5], ['SG', 'MY', 0.4], ['KR', 'JP', 0.5],
];

export interface PartnerDef { code: string; name: string; market: MarketKey; country: string; contact: string; email: string; phone: string }
const P = (code: string, name: string, market: MarketKey, country: string, contact: string, phone: string): PartnerDef =>
  ({ code, name, market, country, contact, email: `${code.toLowerCase()}@demo-partner.test`, phone });
export const PARTNERS: PartnerDef[] = [
  P('DM-CN-HH', 'Hoa Hạ International Travel (Quảng Châu)', 'CN', 'China', 'Lý Minh / 李明', '+86 20 5550 1101'),
  P('DM-CN-HN', 'Hồng Nhật Lữ Hành (Thượng Hải)', 'CN', 'China', 'Vương Tịnh / 王静', '+86 21 5550 1102'),
  P('DM-CN-TL', 'Thiên Long Holidays (Côn Minh)', 'CN', 'China', 'Trương Vĩ / 张伟', '+86 871 5550 1103'),
  P('DM-TW-BD', 'Bảo Đảo Tours (Đài Bắc)', 'TW', 'Taiwan', 'Trần Di Quân / 陳怡君', '+886 2 5550 2101'),
  P('DM-TW-NH', 'Nam Hải Travel Service (Cao Hùng)', 'TW', 'Taiwan', 'Lâm Chí Hào / 林志豪', '+886 7 5550 2102'),
  P('DM-HK-VC', 'Victoria Harbour Travel (Hồng Kông)', 'HKMO', 'Hong Kong', 'Hoàng Gia Minh / 黃家明', '+852 5550 3101'),
  P('DM-HK-LO', 'Lotus Macau Tours', 'HKMO', 'Macau', 'Hà Tuệ Linh / 何慧玲', '+853 5550 3102'),
  P('DM-KR-HN', 'Hanuri Tour (Seoul)', 'KR', 'Korea', 'Kim Min-jun / 김민준', '+82 2 5550 4101'),
  P('DM-KR-BS', 'Busan Blue Travel', 'KR', 'Korea', 'Park Ji-woo / 박지우', '+82 51 5550 4102'),
  P('DM-KR-JJ', 'Jeju Star Holidays', 'KR', 'Korea', 'Lee Seo-yeon / 이서연', '+82 64 5550 4103'),
  P('DM-IN-LP', 'Lotus Path Holidays (New Delhi)', 'IN', 'India', 'Arjun Mehta', '+91 11 5550 5101'),
  P('DM-IN-SG', 'Saffron Global Tours (Mumbai)', 'IN', 'India', 'Priya Nair', '+91 22 5550 5102'),
  P('DM-IN-GJ', 'Gujarat Pilgrim Travels (Ahmedabad)', 'IN', 'India', 'Rakesh Shah', '+91 79 5550 5103'),
  P('DM-MY-KL', 'Seri Mutiara Travel (Kuala Lumpur)', 'MY', 'Malaysia', 'Ahmad Faizal', '+60 3 5550 6101'),
  P('DM-MY-PG', 'Penang Halal Holidays', 'MY', 'Malaysia', 'Nur Aisyah', '+60 4 5550 6102'),
  P('DM-SG-ML', 'Merlion Discovery Tours', 'SG', 'Singapore', 'Tan Wei Ming', '+65 5550 7101'),
  P('DM-SG-OR', 'Orchard Travel Club', 'SG', 'Singapore', 'Rachel Lim', '+65 5550 7102'),
  P('DM-JP-SK', 'Sakura Journeys (Osaka)', 'JP', 'Japan', 'Sato Ken / 佐藤健', '+81 6 5550 8101'),
  P('DM-WE-GL', 'Globetrail Adventures (Sydney)', 'WEST', 'Australia', 'Emma Wilson', '+61 2 5550 9101'),
  P('DM-WE-AT', 'Atlantic Explorer Tours (Boston)', 'WEST', 'United States', 'Michael Brown', '+1 617 555 9102'),
];

export const NAMES: Record<MarketKey, { first: string[]; last: string[]; order: 'east' | 'west' }> = {
  CN: { last: ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙'], first: ['伟', '芳', '娜', '敏', '静', '强', '磊', '洋', '艳', '勇', '军', '杰', '丽', '涛'], order: 'east' },
  TW: { last: ['陳', '林', '黃', '張', '李', '王', '吳', '劉', '蔡', '楊'], first: ['怡君', '志豪', '雅婷', '俊傑', '淑芬', '家豪', '美玲', '建宏', '麗華', '文雄'], order: 'east' },
  HKMO: { last: ['黃', '陳', '李', '何', '梁', '吳'], first: ['家明', '慧玲', '嘉欣', '志偉', '詠詩', '浩然'], order: 'east' },
  KR: { last: ['김', '이', '박', '최', '정', '강', '조', '윤'], first: ['민준', '서연', '지우', '하은', '도윤', '수아', '예준', '지민'], order: 'east' },
  IN: { last: ['Sharma', 'Patel', 'Mehta', 'Iyer', 'Nair', 'Gupta', 'Shah', 'Reddy', 'Joshi', 'Agarwal'], first: ['Arjun', 'Priya', 'Rahul', 'Anita', 'Vikram', 'Sunita', 'Rakesh', 'Kavita', 'Amit', 'Meera'], order: 'west' },
  MY: { last: ['bin Ismail', 'binti Hassan', 'bin Abdullah', 'binti Omar', 'bin Yusof', 'binti Rahman'], first: ['Ahmad', 'Nur Aisyah', 'Muhammad', 'Siti', 'Faizal', 'Aminah'], order: 'west' },
  SG: { last: ['Tan', 'Lim', 'Lee', 'Ng', 'Wong', 'Goh'], first: ['Wei Ming', 'Rachel', 'Jun Jie', 'Hui Min', 'Daniel', 'Shu Fen'], order: 'west' },
  JP: { last: ['佐藤', '鈴木', '高橋', '田中', '伊藤'], first: ['健', '陽子', '大輔', '美咲', '翔太'], order: 'east' },
  WEST: { last: ['Smith', 'Wilson', 'Brown', 'Taylor', 'Martin'], first: ['John', 'Emma', 'Oliver', 'Sophie', 'Lucas'], order: 'west' },
};
