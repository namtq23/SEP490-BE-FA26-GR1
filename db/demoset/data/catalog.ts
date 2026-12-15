/*
 * Danh mục nhà cung cấp của demoset (dữ liệu hư cấu, chỉ địa danh là có thật).
 * Mỗi khoá (key) như 'QN-R1' được dùng lại ở tour mẫu, kịch bản feedback và hướng dẫn demo.
 */
export const AREAS = {
  HN: 'HA-NOI',
  QN: 'QUANG-NINH',
  NB: 'NINH-BINH',
  LC: 'LAO-CAI',
  HU: 'HUE',
  DN: 'DA-NANG',
  NT: 'KHANH-HOA',
  DL: 'LAM-DONG',
  SG: 'HO-CHI-MINH',
  CT: 'CAN-THO',
  PQ: 'AN-GIANG',
} as const;
export type AreaKey = keyof typeof AREAS;
/** Hệ số giá theo vùng. */
export const AREA_FACTOR: Record<AreaKey, number> = {
  HN: 1.1, QN: 1.05, NB: 0.9, LC: 0.95, HU: 0.9, DN: 1.05, NT: 1.0, DL: 0.95, SG: 1.1, CT: 0.85, PQ: 1.15,
};
export const AREA_ADDRESS: Record<AreaKey, string> = {
  HN: 'Hoàn Kiếm, Hà Nội', QN: 'Bãi Cháy, Hạ Long, Quảng Ninh', NB: 'Hoa Lư, Ninh Bình',
  LC: 'Sa Pa, Lào Cai', HU: 'TP. Huế', DN: 'Sơn Trà, Đà Nẵng', NT: 'Nha Trang, Khánh Hòa',
  DL: 'Đà Lạt, Lâm Đồng', SG: 'Quận 1, TP. Hồ Chí Minh', CT: 'Ninh Kiều, Cần Thơ', PQ: 'Phú Quốc, An Giang',
};

export type Tag =
  | 'VEGETARIAN_OK' | 'VEGAN_OK' | 'HALAL' | 'JAIN_OK' | 'NO_PORK' | 'NO_BEEF' | 'SEAFOOD_HEAVY' | 'SPICY'
  | 'INDIAN_CUISINE' | 'CHINESE_CUISINE' | 'WALKING_HEAVY' | 'ELDERLY_FRIENDLY' | 'KID_FRIENDLY' | 'SHOPPING'
  | 'NIGHT_ACTIVITY' | 'RELIGIOUS_SITE';
/** Thẻ dịch vụ: tên thẻ, hoặc 'TÊN?' = AI gợi ý (SUGGESTED) chờ người duyệt. */
type TagSpec = `${Tag}` | `${Tag}?`;

export interface HotelDef { key: string; area: AreaKey; name: string; en: string; zh: string; stars: 3 | 4 | 5; tier?: 'STANDARD' | 'INTERNATIONAL' | 'LOCAL' }
export interface RestaurantDef { key: string; area: AreaKey; name: string; en: string; zh: string; cuisine: string; style: Cuisine; price: number; tags: TagSpec[] }
export interface AttractionDef { key: string; area: AreaKey; name: string; en: string; zh: string; price: number; tags: TagSpec[]; note?: string }
export type Cuisine = 'VIET' | 'SEAFOOD' | 'VEG' | 'INDIAN' | 'HALAL' | 'CHINESE' | 'KOREAN' | 'ROYAL' | 'HOTPOT' | 'LOCAL';

const H = (key: string, name: string, en: string, zh: string, stars: 3 | 4 | 5, tier?: HotelDef['tier']): HotelDef =>
  ({ key, area: key.split('-')[0] as AreaKey, name, en, zh, stars, ...(tier ? { tier } : {}) });
const R = (key: string, name: string, en: string, zh: string, style: Cuisine, cuisine: string, price: number, tags: TagSpec[] = []): RestaurantDef =>
  ({ key, area: key.split('-')[0] as AreaKey, name, en, zh, style, cuisine, price, tags });
const A = (key: string, name: string, en: string, zh: string, price: number, tags: TagSpec[] = [], note?: string): AttractionDef =>
  ({ key, area: key.split('-')[0] as AreaKey, name, en, zh, price, tags, ...(note ? { note } : {}) });

export const HOTELS: HotelDef[] = [
  H('HN-H1', 'Khách sạn Hồ Gươm Boutique', 'Ho Guom Boutique Hotel', '还剑精品酒店', 3),
  H('HN-H2', 'Khách sạn Phố Cổ Lotus', 'Old Quarter Lotus Hotel', '古街莲花酒店', 4),
  H('HN-H3', 'Khách sạn Tràng Tiền Plaza Stay', 'Trang Tien Plaza Stay', '长钱广场酒店', 4),
  H('HN-H4', 'Khách sạn Hồ Tây Grand', 'West Lake Grand Hotel', '西湖大酒店', 5, 'INTERNATIONAL'),
  H('HN-H5', 'Khách sạn Ba Đình Heritage', 'Ba Dinh Heritage Hotel', '巴亭传承酒店', 5, 'LOCAL'),
  H('QN-H1', 'Khách sạn Bãi Cháy Sunrise', 'Bai Chay Sunrise Hotel', '白斋日出酒店', 3),
  H('QN-H2', 'Khách sạn Vịnh Xanh Hạ Long', 'Blue Bay Ha Long Hotel', '下龙蓝湾酒店', 4),
  H('QN-H3', 'Khách sạn Hạ Long Pearl Bay', 'Ha Long Pearl Bay Hotel', '下龙珍珠湾酒店', 4),
  H('QN-H4', 'Khách sạn Hạ Long Royal Marina', 'Ha Long Royal Marina', '下龙皇家码头酒店', 5, 'INTERNATIONAL'),
  H('NB-H1', 'Khách sạn Tam Cốc Garden', 'Tam Coc Garden Hotel', '三谷花园酒店', 3),
  H('NB-H2', 'Khách sạn Tràng An Riverside', 'Trang An Riverside Hotel', '长安河畔酒店', 4),
  H('NB-H3', 'Khu nghỉ dưỡng Hoa Lư Valley', 'Hoa Lu Valley Resort', '华闾山谷度假村', 5, 'LOCAL'),
  H('LC-H1', 'Khách sạn Sa Pa Mây Trắng', 'Sapa White Cloud Hotel', '沙坝白云酒店', 3),
  H('LC-H2', 'Khách sạn Sa Pa Valley View', 'Sapa Valley View Hotel', '沙坝谷景酒店', 4),
  H('LC-H3', 'Khu nghỉ dưỡng Hoàng Liên Retreat', 'Hoang Lien Retreat', '黄连山度假村', 5, 'INTERNATIONAL'),
  H('HU-H1', 'Khách sạn Hương Giang Xanh', 'Green Perfume River Hotel', '香江绿色酒店', 3),
  H('HU-H2', 'Khách sạn Kinh Thành Huế Palace', 'Hue Citadel Palace Hotel', '顺化皇城酒店', 4),
  H('HU-H3', 'Khu nghỉ dưỡng Vỹ Dạ Heritage', 'Vy Da Heritage Resort', '维夜传承度假村', 5, 'LOCAL'),
  H('DN-H1', 'Khách sạn Biển Mỹ Khê Blue', 'My Khe Blue Hotel', '美溪蓝海酒店', 3),
  H('DN-H2', 'Khách sạn Sông Hàn Riverside', 'Han River Riverside Hotel', '韩江河畔酒店', 4),
  H('DN-H3', 'Khách sạn Hội An Ancient House', 'Hoi An Ancient House Hotel', '会安古宅酒店', 4),
  H('DN-H4', 'Khu nghỉ dưỡng Non Nước Pearl', 'Non Nuoc Pearl Resort', '五行山珍珠度假村', 5, 'INTERNATIONAL'),
  H('DN-H5', 'Khách sạn Đà Nẵng Golden Bay', 'Da Nang Golden Bay Hotel', '岘港金湾酒店', 5, 'LOCAL'),
  H('NT-H1', 'Khách sạn Nha Trang Ocean Breeze', 'Nha Trang Ocean Breeze Hotel', '芽庄海风酒店', 3),
  H('NT-H2', 'Khách sạn Sea Pearl Nha Trang', 'Sea Pearl Nha Trang Hotel', '芽庄海珍珠酒店', 4),
  H('NT-H3', 'Khách sạn Trần Phú Seaview', 'Tran Phu Seaview Hotel', '陈富海景酒店', 4),
  H('NT-H4', 'Khu nghỉ dưỡng Vịnh Cam Ranh Azure', 'Cam Ranh Azure Resort', '金兰湾蔚蓝度假村', 5, 'INTERNATIONAL'),
  H('DL-H1', 'Khách sạn Đà Lạt Hoa Hồng', 'Da Lat Rose Hotel', '大叻玫瑰酒店', 3),
  H('DL-H2', 'Khách sạn Đồi Thông Đà Lạt', 'Da Lat Pine Hill Hotel', '大叻松林酒店', 4),
  H('DL-H3', 'Khu nghỉ dưỡng Hồ Tuyền Lâm Pine', 'Tuyen Lam Lake Pine Resort', '泉林湖松度假村', 5, 'LOCAL'),
  H('SG-H1', 'Khách sạn Sài Gòn Bến Nghé', 'Saigon Ben Nghe Hotel', '西贡边义酒店', 3),
  H('SG-H2', 'Khách sạn Nguyễn Huệ Central', 'Nguyen Hue Central Hotel', '阮惠中心酒店', 4),
  H('SG-H3', 'Khách sạn Sài Gòn Riverside Grand', 'Saigon Riverside Grand', '西贡河畔大酒店', 5, 'INTERNATIONAL'),
  H('CT-H1', 'Khách sạn Ninh Kiều Xanh', 'Ninh Kieu Green Hotel', '宁桥绿色酒店', 3),
  H('CT-H2', 'Khách sạn Cần Thơ Riverside Lodge', 'Can Tho Riverside Lodge', '芹苴河畔酒店', 4),
  H('PQ-H1', 'Khách sạn Dương Đông Sunset', 'Duong Dong Sunset Hotel', '阳东日落酒店', 3),
  H('PQ-H2', 'Khu nghỉ dưỡng Bãi Trường Palm', 'Long Beach Palm Resort', '长滩棕榈度假村', 4),
  H('PQ-H3', 'Khu nghỉ dưỡng Bãi Sao Ocean', 'Sao Beach Ocean Resort', '星滩海洋度假村', 5, 'INTERNATIONAL'),
];

export const RESTAURANTS: RestaurantDef[] = [
  R('HN-R1', 'Nhà hàng Phố Cổ Hương Việt', 'Huong Viet Old Quarter Restaurant', '香越古街餐厅', 'VIET', 'Món Việt truyền thống', 260000),
  R('HN-R2', 'Nhà hàng Hải Sản Hồ Tây', 'West Lake Seafood Restaurant', '西湖海鲜餐厅', 'SEAFOOD', 'Hải sản', 380000, ['SEAFOOD_HEAVY']),
  R('HN-R3', 'Nhà hàng Chay Tâm An', 'Tam An Vegetarian Restaurant', '心安素食餐厅', 'VEG', 'Chay thuần', 220000, ['VEGETARIAN_OK', 'VEGAN_OK', 'NO_PORK', 'NO_BEEF']),
  R('HN-R4', 'Nhà hàng Ấn Độ Spice Route Hà Nội', 'Spice Route Indian Restaurant Hanoi', '河内香料之路印度餐厅', 'INDIAN', 'Ấn Độ (Bắc Ấn, có thực đơn Jain)', 300000, ['INDIAN_CUISINE', 'VEGETARIAN_OK', 'NO_BEEF', 'JAIN_OK?']),
  R('HN-R5', 'Nhà hàng Halal Al-Noor Hà Nội', 'Al-Noor Halal Restaurant Hanoi', '河内光明清真餐厅', 'HALAL', 'Halal Malaysia – Indonesia', 290000, ['HALAL', 'NO_PORK']),
  R('HN-R6', 'Nhà hàng Hoa Viên Quảng Đông', 'Hoa Vien Cantonese Restaurant', '华园粤菜馆', 'CHINESE', 'Trung Hoa (Quảng Đông)', 320000, ['CHINESE_CUISINE']),
  R('HN-R7', 'Nhà hàng Buffet Sen Vàng', 'Golden Lotus Buffet', '金莲自助餐厅', 'VIET', 'Buffet Á – Âu (có quầy chay riêng)', 340000),
  R('QN-R1', 'Nhà hàng Hải Sản Vịnh Ngọc', 'Vinh Ngoc Seafood Restaurant', '玉湾海鲜餐厅', 'SEAFOOD', 'Hải sản tươi sống', 420000, ['SEAFOOD_HEAVY']),
  R('QN-R2', 'Nhà hàng Chay Bồ Đề Hạ Long', 'Bodhi Vegetarian Restaurant Ha Long', '下龙菩提素食餐厅', 'VEG', 'Chay thuần', 240000, ['VEGETARIAN_OK', 'VEGAN_OK', 'NO_PORK', 'NO_BEEF']),
  R('QN-R3', 'Nhà hàng Ấn Độ Masala Hạ Long', 'Masala Indian Restaurant Ha Long', '下龙玛萨拉印度餐厅', 'INDIAN', 'Ấn Độ (có món Jain)', 310000, ['INDIAN_CUISINE', 'VEGETARIAN_OK', 'JAIN_OK', 'NO_BEEF']),
  R('QN-R4', 'Nhà hàng Hồng Ngọc Hạ Long', 'Hong Ngoc Restaurant Ha Long', '下龙红玉餐厅', 'CHINESE', 'Việt – Hoa', 300000, ['CHINESE_CUISINE']),
  R('QN-R5', 'Nhà hàng Du thuyền Bích Hải', 'Bich Hai Cruise Dining', '碧海游船餐厅', 'SEAFOOD', 'Hải sản trên du thuyền', 360000, ['SEAFOOD_HEAVY']),
  R('NB-R1', 'Nhà hàng Dê Núi Hoa Lư', 'Hoa Lu Mountain Goat Restaurant', '华闾山羊餐厅', 'LOCAL', 'Đặc sản dê núi, cơm cháy', 280000, ['SPICY']),
  R('NB-R2', 'Nhà hàng Chay Bái Đính Viên', 'Bai Dinh Vegetarian Garden', '拜顶素食园', 'VEG', 'Chay', 210000, ['VEGETARIAN_OK', 'VEGAN_OK', 'NO_PORK', 'NO_BEEF']),
  R('NB-R3', 'Nhà hàng Tràng An Quán', 'Trang An Kitchen', '长安小馆', 'VIET', 'Món Việt', 240000),
  R('LC-R1', 'Nhà hàng Lẩu Cá Hồi Sa Pa', 'Sapa Salmon Hotpot Restaurant', '沙坝三文鱼火锅', 'HOTPOT', 'Lẩu cá hồi, cá tầm', 330000, ['SPICY']),
  R('LC-R2', 'Nhà hàng Thắng Cố Bản Mây', 'Ban May Highland Kitchen', '云寨高原餐厅', 'LOCAL', 'Đặc sản Tây Bắc', 260000),
  R('LC-R3', 'Nhà hàng Chay Hoa Đào Sa Pa', 'Peach Blossom Vegetarian Sapa', '沙坝桃花素食', 'VEG', 'Chay', 220000, ['VEGETARIAN_OK', 'VEGAN_OK']),
  R('HU-R1', 'Nhà hàng Cung Đình Huế', 'Hue Royal Cuisine Restaurant', '顺化宫廷菜餐厅', 'ROYAL', 'Ẩm thực cung đình', 360000),
  R('HU-R2', 'Nhà hàng Chay Liên Hoa', 'Lien Hoa Vegetarian Restaurant', '莲花素食餐厅', 'VEG', 'Chay Huế', 200000, ['VEGETARIAN_OK', 'VEGAN_OK', 'NO_PORK', 'NO_BEEF']),
  R('HU-R3', 'Nhà hàng Bún Bò Gia Hội', 'Gia Hoi Hue Noodle House', '嘉会顺化牛肉粉', 'LOCAL', 'Bún bò, món Huế', 220000, ['SPICY']),
  R('DN-R1', 'Nhà hàng Hải Sản Biển Xanh Mỹ Khê', 'Bien Xanh My Khe Seafood', '美溪碧海海鲜餐厅', 'SEAFOOD', 'Hải sản', 400000, ['SEAFOOD_HEAVY']),
  R('DN-R2', 'Nhà hàng Buffet Hoa Hạ Đà Nẵng', 'Hoa Ha Chinese Buffet Da Nang', '岘港华夏自助餐厅', 'CHINESE', 'Buffet Trung Hoa', 330000, ['CHINESE_CUISINE']),
  R('DN-R3', 'Nhà hàng Halal Bismillah Đà Nẵng', 'Bismillah Halal Restaurant Da Nang', '岘港清真餐厅', 'HALAL', 'Halal Malaysia', 300000, ['HALAL', 'NO_PORK']),
  R('DN-R4', 'Nhà hàng Ấn Độ Taj Đà Nẵng', 'Taj Indian Restaurant Da Nang', '岘港泰姬印度餐厅', 'INDIAN', 'Ấn Độ', 310000, ['INDIAN_CUISINE', 'VEGETARIAN_OK', 'NO_BEEF']),
  R('DN-R5', 'Nhà hàng Phố Hội Cao Lầu', 'Pho Hoi Cao Lau Restaurant', '会安高楼面馆', 'LOCAL', 'Đặc sản Hội An', 250000),
  R('DN-R6', 'Nhà hàng Chay Ân Nam', 'An Nam Vegetarian Restaurant', '安南素食餐厅', 'VEG', 'Chay', 210000, ['VEGETARIAN_OK', 'VEGAN_OK', 'NO_PORK', 'NO_BEEF']),
  R('DN-R7', 'Nhà hàng BBQ Seoul Garden Đà Nẵng', 'Seoul Garden BBQ Da Nang', '岘港首尔花园烤肉', 'KOREAN', 'Nướng Hàn Quốc', 350000),
  R('NT-R1', 'Nhà hàng Hải Sản Hòn Chồng', 'Hon Chong Seafood Restaurant', '芽庄石叠海鲜餐厅', 'SEAFOOD', 'Hải sản', 390000, ['SEAFOOD_HEAVY']),
  R('NT-R2', 'Nhà hàng Hoa Hạ Nha Trang', 'Hoa Ha Chinese Restaurant Nha Trang', '芽庄华夏餐厅', 'CHINESE', 'Trung Hoa', 310000, ['CHINESE_CUISINE']),
  R('NT-R3', 'Nhà hàng Chay Hải Đức', 'Hai Duc Vegetarian Restaurant', '海德素食餐厅', 'VEG', 'Chay', 200000, ['VEGETARIAN_OK', 'VEGAN_OK']),
  R('NT-R4', 'Nhà hàng Nem Nướng Ninh Hòa', 'Ninh Hoa Grilled Spring Roll House', '宁和烤肉卷餐厅', 'LOCAL', 'Đặc sản Khánh Hòa', 230000),
  R('DL-R1', 'Nhà hàng Lẩu Gà Lá É Đà Lạt', 'Da Lat Herb Chicken Hotpot', '大叻香草鸡火锅', 'HOTPOT', 'Lẩu gà lá é', 260000),
  R('DL-R2', 'Nhà hàng Chay Phương Mai Đà Lạt', 'Phuong Mai Vegetarian Da Lat', '大叻芳梅素食', 'VEG', 'Chay', 200000, ['VEGETARIAN_OK', 'VEGAN_OK']),
  R('DL-R3', 'Nhà hàng Đồi Chè Cầu Đất', 'Cau Dat Tea Hill Restaurant', '桥地茶山餐厅', 'VIET', 'Món Việt', 240000),
  R('SG-R1', 'Nhà hàng Cơm Niêu Sài Gòn Xưa', 'Old Saigon Clay Pot Rice', '西贡旧时砂锅饭', 'VIET', 'Cơm niêu, món Nam Bộ', 270000),
  R('SG-R2', 'Nhà hàng Halal Rahmah Sài Gòn', 'Rahmah Halal Restaurant Saigon', '西贡清真餐厅', 'HALAL', 'Halal Malaysia – Chăm', 290000, ['HALAL', 'NO_PORK']),
  R('SG-R3', 'Nhà hàng Ấn Độ Saffron Sài Gòn', 'Saffron Indian Restaurant Saigon', '西贡藏红花印度餐厅', 'INDIAN', 'Ấn Độ (Nam Ấn)', 300000, ['INDIAN_CUISINE', 'VEGETARIAN_OK', 'JAIN_OK', 'NO_BEEF']),
  R('SG-R4', 'Nhà hàng Hoa Hạ Chợ Lớn', 'Cho Lon Chinese Restaurant', '堤岸华夏酒家', 'CHINESE', 'Trung Hoa (Triều Châu)', 320000, ['CHINESE_CUISINE']),
  R('SG-R5', 'Nhà hàng Chay Hoa Sen Sài Gòn', 'Lotus Vegetarian Saigon', '西贡莲花素食', 'VEG', 'Chay', 220000, ['VEGETARIAN_OK', 'VEGAN_OK?']),
  R('CT-R1', 'Nhà hàng Miệt Vườn Cái Răng', 'Cai Rang Orchard Restaurant', '丐冷果园餐厅', 'LOCAL', 'Món miền Tây', 230000),
  R('CT-R2', 'Nhà hàng Chay Thiện Duyên Cần Thơ', 'Thien Duyen Vegetarian Can Tho', '芹苴善缘素食', 'VEG', 'Chay', 190000, ['VEGETARIAN_OK?']),
  R('PQ-R1', 'Nhà hàng Hải Sản Hàm Ninh', 'Ham Ninh Seafood Restaurant', '咸宁海鲜餐厅', 'SEAFOOD', 'Hải sản', 420000, ['SEAFOOD_HEAVY']),
  R('PQ-R2', 'Nhà hàng Chay Sư Muôn Phú Quốc', 'Su Muon Vegetarian Phu Quoc', '富国素食餐厅', 'VEG', 'Chay', 210000, ['VEGETARIAN_OK', 'VEGAN_OK']),
  R('PQ-R3', 'Nhà hàng Hoa Hạ Phú Quốc', 'Hoa Ha Chinese Restaurant Phu Quoc', '富国华夏餐厅', 'CHINESE', 'Trung Hoa', 320000, ['CHINESE_CUISINE']),
];

export const ATTRACTIONS: AttractionDef[] = [
  A('HN-A1', 'Hồ Hoàn Kiếm – Đền Ngọc Sơn', 'Hoan Kiem Lake', '还剑湖', 30000, ['ELDERLY_FRIENDLY']),
  A('HN-A2', 'Văn Miếu – Quốc Tử Giám', 'Temple of Literature', '文庙国子监', 70000),
  A('HN-A3', 'Lăng Chủ tịch Hồ Chí Minh', 'Ho Chi Minh Mausoleum', '胡志明陵', 25000),
  A('HN-A4', 'Múa rối nước Thăng Long', 'Thang Long Water Puppet Theatre', '升龙水上木偶戏', 150000, ['NIGHT_ACTIVITY', 'KID_FRIENDLY']),
  A('HN-A5', 'Phố cổ Hà Nội bằng xích lô', 'Old Quarter Cyclo Tour', '河内古街三轮车', 120000, ['ELDERLY_FRIENDLY']),
  A('HN-A6', 'Làng gốm Bát Tràng', 'Bat Trang Pottery Village', '钵场陶瓷村', 50000, ['SHOPPING']),
  A('QN-A1', 'Du thuyền vịnh Hạ Long 4 giờ', 'Ha Long Bay Cruise', '下龙湾游船', 450000, ['ELDERLY_FRIENDLY']),
  A('QN-A2', 'Hang Sửng Sốt', 'Sung Sot Cave', '惊讶洞', 0, ['WALKING_HEAVY'], 'Đã gồm trong vé du thuyền: chỉ thu phí bảo tồn'),
  A('QN-A3', 'Đảo Ti Tốp', 'Ti Top Island', '天堂岛', 50000, ['WALKING_HEAVY']),
  A('QN-A4', 'Trung tâm ngọc trai Hạ Long', 'Ha Long Pearl Center', '下龙珍珠中心', 0, ['SHOPPING'], 'Điểm mua sắm: không thu vé'),
  A('QN-A5', 'Công viên Sun World Hạ Long', 'Sun World Ha Long', '下龙太阳世界', 350000, ['KID_FRIENDLY']),
  A('NB-A1', 'Khu du lịch Tràng An – đi thuyền', 'Trang An Boat Tour', '长安乘船游', 250000, ['ELDERLY_FRIENDLY']),
  A('NB-A2', 'Hang Múa', 'Mua Cave', '舞洞', 100000, ['WALKING_HEAVY'], 'Leo khoảng 500 bậc đá lên đỉnh'),
  A('NB-A3', 'Chùa Bái Đính', 'Bai Dinh Pagoda', '拜顶寺', 0, ['RELIGIOUS_SITE', 'ELDERLY_FRIENDLY'], 'Có xe điện trong khu chùa'),
  A('NB-A4', 'Tam Cốc – Bích Động', 'Tam Coc', '三谷碧洞', 180000),
  A('NB-A5', 'Cố đô Hoa Lư', 'Hoa Lu Ancient Capital', '华闾古都', 30000, ['RELIGIOUS_SITE']),
  A('LC-A1', 'Cáp treo Fansipan', 'Fansipan Cable Car', '番西邦索道', 800000, ['WALKING_HEAVY'], 'Từ ga cáp treo lên đỉnh còn khoảng 600 bậc'),
  A('LC-A2', 'Bản Cát Cát', 'Cat Cat Village', '猫猫村', 150000, ['WALKING_HEAVY']),
  A('LC-A3', 'Chợ đêm Sa Pa', 'Sapa Night Market', '沙坝夜市', 0, ['NIGHT_ACTIVITY', 'SHOPPING']),
  A('LC-A4', 'Thung lũng Mường Hoa', 'Muong Hoa Valley', '蒙花山谷', 75000, ['ELDERLY_FRIENDLY']),
  A('HU-A1', 'Đại Nội Huế', 'Hue Imperial City', '顺化皇城', 200000, ['WALKING_HEAVY']),
  A('HU-A2', 'Chùa Thiên Mụ', 'Thien Mu Pagoda', '天姥寺', 0, ['RELIGIOUS_SITE']),
  A('HU-A3', 'Lăng Khải Định', 'Khai Dinh Tomb', '启定陵', 150000, ['WALKING_HEAVY']),
  A('HU-A4', 'Thuyền rồng sông Hương nghe ca Huế', 'Perfume River Dragon Boat', '香江龙舟', 120000, ['NIGHT_ACTIVITY', 'ELDERLY_FRIENDLY']),
  A('DN-A1', 'Bà Nà Hills – Cầu Vàng', 'Ba Na Hills Golden Bridge', '巴拿山金桥', 900000, ['KID_FRIENDLY']),
  A('DN-A2', 'Phố cổ Hội An', 'Hoi An Ancient Town', '会安古镇', 120000, ['NIGHT_ACTIVITY']),
  A('DN-A3', 'Ngũ Hành Sơn', 'Marble Mountains', '五行山', 40000, ['WALKING_HEAVY']),
  A('DN-A4', 'Bán đảo Sơn Trà – Chùa Linh Ứng', 'Son Tra Peninsula Linh Ung Pagoda', '山茶半岛灵应寺', 0, ['RELIGIOUS_SITE', 'ELDERLY_FRIENDLY']),
  A('DN-A5', 'Làng đá mỹ nghệ Non Nước', 'Non Nuoc Stone Village', '五行山石雕村', 0, ['SHOPPING']),
  A('DN-A6', 'Rừng dừa Bảy Mẫu – thuyền thúng', 'Bay Mau Coconut Forest Basket Boat', '七亩椰林簸箕船', 150000, ['KID_FRIENDLY']),
  A('NT-A1', 'Công viên giải trí Hòn Tre', 'Hon Tre Amusement Park', '竹岛游乐园', 880000, ['KID_FRIENDLY']),
  A('NT-A2', 'Tour 3 đảo bằng ca nô', 'Three Islands Speedboat Tour', '三岛快艇游', 550000),
  A('NT-A3', 'Tháp Bà Ponagar', 'Po Nagar Cham Towers', '婆那加占婆塔', 30000, ['RELIGIOUS_SITE']),
  A('NT-A4', 'Tắm bùn khoáng Tháp Bà', 'Thap Ba Mud Bath', '塔婆泥浆浴', 350000, ['ELDERLY_FRIENDLY']),
  A('NT-A5', 'Trung tâm yến sào Khánh Hòa', 'Khanh Hoa Bird Nest Center', '庆和燕窝中心', 0, ['SHOPPING']),
  A('DL-A1', 'Vườn hoa thành phố Đà Lạt', 'Da Lat Flower Garden', '大叻花园', 100000, ['ELDERLY_FRIENDLY']),
  A('DL-A2', 'Thiền viện Trúc Lâm – cáp treo', 'Truc Lam Monastery Cable Car', '竹林禅院索道', 150000, ['RELIGIOUS_SITE']),
  A('DL-A3', 'Thác Datanla – máng trượt', 'Datanla Waterfall', '达坦拉瀑布', 250000, ['WALKING_HEAVY']),
  A('DL-A4', 'Đồi chè Cầu Đất', 'Cau Dat Tea Hill', '桥地茶山', 0, ['ELDERLY_FRIENDLY']),
  A('DL-A5', 'Chợ đêm Đà Lạt', 'Da Lat Night Market', '大叻夜市', 0, ['NIGHT_ACTIVITY', 'SHOPPING']),
  A('SG-A1', 'Địa đạo Củ Chi', 'Cu Chi Tunnels', '古芝地道', 125000, ['WALKING_HEAVY']),
  A('SG-A2', 'Dinh Độc Lập', 'Independence Palace', '独立宫', 65000),
  A('SG-A3', 'Nhà thờ Đức Bà – Bưu điện Thành phố', 'Notre Dame Cathedral and Central Post Office', '红教堂与中央邮局', 0, ['ELDERLY_FRIENDLY']),
  A('SG-A4', 'Chợ Bến Thành', 'Ben Thanh Market', '滨城市场', 0, ['SHOPPING']),
  A('SG-A5', 'Du thuyền sông Sài Gòn ăn tối', 'Saigon River Dinner Cruise', '西贡河晚餐游船', 650000, ['NIGHT_ACTIVITY', 'ELDERLY_FRIENDLY']),
  A('CT-A1', 'Chợ nổi Cái Răng', 'Cai Rang Floating Market', '丐冷水上市场', 200000),
  A('CT-A2', 'Vườn trái cây Mỹ Khánh', 'My Khanh Fruit Garden', '美庆果园', 60000, ['KID_FRIENDLY', 'ELDERLY_FRIENDLY']),
  A('CT-A3', 'Bến Ninh Kiều', 'Ninh Kieu Wharf', '宁桥码头', 0, ['NIGHT_ACTIVITY']),
  A('PQ-A1', 'Cáp treo Hòn Thơm', 'Hon Thom Cable Car', '香岛索道', 600000, ['KID_FRIENDLY']),
  A('PQ-A2', 'Tour câu cá – lặn ngắm san hô', 'Fishing and Snorkeling Tour', '钓鱼浮潜游', 450000),
  A('PQ-A3', 'Chợ đêm Phú Quốc', 'Phu Quoc Night Market', '富国夜市', 0, ['NIGHT_ACTIVITY', 'SHOPPING']),
  A('PQ-A4', 'Nhà thùng nước mắm & trại ngọc trai', 'Fish Sauce Factory and Pearl Farm', '鱼露厂与珍珠养殖场', 0, ['SHOPPING']),
];

/** Tuyến xe. origin/destination chứa đúng tên tỉnh trong DB (AI lập lịch dò theo tên này). */
export interface RouteDef { key: string; region: 'N' | 'C' | 'S'; name: string; en: string; origin: string; destination: string; km: number; hours: number }
const V = (key: string, region: RouteDef['region'], name: string, en: string, origin: string, destination: string, km: number, hours: number): RouteDef =>
  ({ key, region, name, en, origin, destination, km, hours });
export const ROUTES: RouteDef[] = [
  V('V-HN-AIR', 'N', 'Đón/tiễn sân bay Nội Bài – Hà Nội', 'Noi Bai Airport transfer', 'Sân bay Nội Bài (Hà Nội)', 'Hà Nội (trung tâm)', 35, 1),
  V('V-HN-CITY', 'N', 'Xe tham quan nội thành Hà Nội', 'Hanoi city sightseeing', 'Hà Nội', 'Hà Nội', 40, 8),
  V('V-HN-QN', 'N', 'Hà Nội – Hạ Long', 'Hanoi – Ha Long', 'Hà Nội', 'Quảng Ninh (Hạ Long)', 170, 3),
  V('V-QN-HN', 'N', 'Hạ Long – Hà Nội', 'Ha Long – Hanoi', 'Quảng Ninh (Hạ Long)', 'Hà Nội', 170, 3),
  V('V-QN-CITY', 'N', 'Xe tham quan Hạ Long', 'Ha Long local transfer', 'Quảng Ninh (Hạ Long)', 'Quảng Ninh (Hạ Long)', 30, 4),
  V('V-QN-NB', 'N', 'Hạ Long – Ninh Bình', 'Ha Long – Ninh Binh', 'Quảng Ninh (Hạ Long)', 'Ninh Bình', 180, 3.5),
  V('V-NB-QN', 'N', 'Ninh Bình – Hạ Long', 'Ninh Binh – Ha Long', 'Ninh Bình', 'Quảng Ninh (Hạ Long)', 180, 3.5),
  V('V-HN-NB', 'N', 'Hà Nội – Ninh Bình', 'Hanoi – Ninh Binh', 'Hà Nội', 'Ninh Bình', 95, 2),
  V('V-NB-HN', 'N', 'Ninh Bình – Hà Nội', 'Ninh Binh – Hanoi', 'Ninh Bình', 'Hà Nội', 95, 2),
  V('V-NB-CITY', 'N', 'Xe tham quan Ninh Bình', 'Ninh Binh local transfer', 'Ninh Bình', 'Ninh Bình', 30, 4),
  V('V-HN-LC', 'N', 'Hà Nội – Sa Pa', 'Hanoi – Sapa', 'Hà Nội', 'Lào Cai (Sa Pa)', 320, 5.5),
  V('V-LC-HN', 'N', 'Sa Pa – Hà Nội', 'Sapa – Hanoi', 'Lào Cai (Sa Pa)', 'Hà Nội', 320, 5.5),
  V('V-LC-CITY', 'N', 'Xe tham quan Sa Pa', 'Sapa local transfer', 'Lào Cai (Sa Pa)', 'Lào Cai (Sa Pa)', 25, 4),
  V('V-QN-LC', 'N', 'Hạ Long – Sa Pa (đường dài)', 'Ha Long – Sapa (long haul)', 'Quảng Ninh (Hạ Long)', 'Lào Cai (Sa Pa)', 430, 7),
  V('V-LC-QN', 'N', 'Sa Pa – Hạ Long (đường dài)', 'Sapa – Ha Long (long haul)', 'Lào Cai (Sa Pa)', 'Quảng Ninh (Hạ Long)', 430, 7),
  V('V-HU-AIR', 'C', 'Đón/tiễn sân bay Phú Bài – Huế', 'Phu Bai Airport transfer', 'Sân bay Phú Bài (Huế)', 'Huế (trung tâm)', 15, 0.5),
  V('V-HU-CITY', 'C', 'Xe tham quan Huế', 'Hue city sightseeing', 'Huế', 'Huế', 40, 8),
  V('V-HU-DN', 'C', 'Huế – Đà Nẵng qua đèo Hải Vân', 'Hue – Da Nang via Hai Van Pass', 'Huế', 'Đà Nẵng', 100, 2.5),
  V('V-DN-HU', 'C', 'Đà Nẵng – Huế qua đèo Hải Vân', 'Da Nang – Hue via Hai Van Pass', 'Đà Nẵng', 'Huế', 100, 2.5),
  V('V-DN-AIR', 'C', 'Đón/tiễn sân bay Đà Nẵng', 'Da Nang Airport transfer', 'Sân bay Đà Nẵng', 'Đà Nẵng (trung tâm)', 8, 0.5),
  V('V-DN-CITY', 'C', 'Xe tham quan Đà Nẵng – Hội An', 'Da Nang – Hoi An sightseeing', 'Đà Nẵng', 'Đà Nẵng (Hội An)', 60, 8),
  V('V-NT-AIR', 'C', 'Đón/tiễn sân bay Cam Ranh', 'Cam Ranh Airport transfer', 'Sân bay Cam Ranh (Khánh Hòa)', 'Khánh Hòa (Nha Trang)', 35, 1),
  V('V-NT-CITY', 'C', 'Xe tham quan Nha Trang', 'Nha Trang sightseeing', 'Khánh Hòa (Nha Trang)', 'Khánh Hòa (Nha Trang)', 40, 8),
  V('V-NT-DL', 'C', 'Nha Trang – Đà Lạt', 'Nha Trang – Da Lat', 'Khánh Hòa (Nha Trang)', 'Lâm Đồng (Đà Lạt)', 135, 3.5),
  V('V-DL-NT', 'C', 'Đà Lạt – Nha Trang', 'Da Lat – Nha Trang', 'Lâm Đồng (Đà Lạt)', 'Khánh Hòa (Nha Trang)', 135, 3.5),
  V('V-DL-CITY', 'C', 'Xe tham quan Đà Lạt', 'Da Lat sightseeing', 'Lâm Đồng (Đà Lạt)', 'Lâm Đồng (Đà Lạt)', 40, 8),
  V('V-DL-AIR', 'C', 'Đón/tiễn sân bay Liên Khương', 'Lien Khuong Airport transfer', 'Sân bay Liên Khương (Lâm Đồng)', 'Lâm Đồng (Đà Lạt)', 30, 1),
  V('V-SG-AIR', 'S', 'Đón/tiễn sân bay Tân Sơn Nhất', 'Tan Son Nhat Airport transfer', 'Sân bay Tân Sơn Nhất (TP. Hồ Chí Minh)', 'TP. Hồ Chí Minh (Quận 1)', 8, 0.5),
  V('V-SG-CITY', 'S', 'Xe tham quan TP. Hồ Chí Minh', 'Ho Chi Minh City sightseeing', 'TP. Hồ Chí Minh', 'TP. Hồ Chí Minh', 70, 8),
  V('V-SG-CT', 'S', 'TP. Hồ Chí Minh – Cần Thơ', 'HCMC – Can Tho', 'TP. Hồ Chí Minh', 'Cần Thơ', 170, 3.5),
  V('V-CT-SG', 'S', 'Cần Thơ – TP. Hồ Chí Minh', 'Can Tho – HCMC', 'Cần Thơ', 'TP. Hồ Chí Minh', 170, 3.5),
  V('V-CT-CITY', 'S', 'Xe tham quan Cần Thơ', 'Can Tho sightseeing', 'Cần Thơ', 'Cần Thơ', 30, 6),
  V('V-PQ-AIR', 'S', 'Đón/tiễn sân bay Phú Quốc', 'Phu Quoc Airport transfer', 'Sân bay Phú Quốc (An Giang)', 'An Giang (Phú Quốc)', 15, 0.5),
  V('V-PQ-CITY', 'S', 'Xe tham quan Phú Quốc', 'Phu Quoc sightseeing', 'An Giang (Phú Quốc)', 'An Giang (Phú Quốc)', 60, 8),
];
export const VEHICLE_SEATS = [16, 29, 45] as const;

/** Món theo phong cách bếp, dùng sinh menu_items / menu_content (AI gợi ý thẻ đọc phần này). */
export const DISHES: Record<Cuisine, { lunch: string[]; dinner: string[] }> = {
  VIET: { lunch: ['Nem rán Hà Nội', 'Gà luộc lá chanh', 'Rau muống xào tỏi', 'Canh chua cá', 'Cơm trắng', 'Trái cây'], dinner: ['Chả cá Lã Vọng', 'Bò lúc lắc', 'Đậu phụ sốt cà chua', 'Canh rau ngót', 'Cơm trắng', 'Chè sen'] },
  SEAFOOD: { lunch: ['Tôm hấp bia', 'Mực xào cần tỏi', 'Sò điệp nướng mỡ hành', 'Cá song hấp xì dầu', 'Canh ngao chua', 'Cơm trắng'], dinner: ['Ghẹ hấp', 'Tu hài nướng', 'Cá mú hấp Hồng Kông', 'Lẩu hải sản', 'Cơm chiên hải sản', 'Trái cây'] },
  VEG: { lunch: ['Đậu hũ non sốt nấm', 'Rau củ xào thập cẩm (chay)', 'Canh nấm hạt sen', 'Nem chay', 'Cơm gạo lứt', 'Trái cây'], dinner: ['Lẩu nấm chay', 'Đậu hũ chiên sả', 'Bông bí xào tỏi', 'Gỏi ngó sen chay', 'Cơm trắng', 'Chè đậu xanh'] },
  INDIAN: { lunch: ['Paneer butter masala', 'Dal tadka', 'Aloo gobi', 'Jeera rice', 'Butter naan', 'Raita'], dinner: ['Chana masala', 'Palak paneer', 'Vegetable biryani', 'Tandoori roti', 'Gulab jamun', 'Masala tea'] },
  HALAL: { lunch: ['Gà nướng sa tế (halal)', 'Cà ri bò halal', 'Rau xào tỏi', 'Cơm nghệ', 'Súp đậu lăng', 'Trái cây'], dinner: ['Nasi lemak', 'Cá nướng lá chuối', 'Gà rendang', 'Rau củ luộc', 'Cơm trắng', 'Chè dừa'] },
  CHINESE: { lunch: ['Vịt quay Bắc Kinh', 'Đậu phụ Tứ Xuyên', 'Cải làn xào dầu hào', 'Súp bắp cua', 'Cơm chiên Dương Châu', 'Trái cây'], dinner: ['Gà hấp Hải Nam', 'Cá hấp xì dầu', 'Thịt kho Đông Pha', 'Rau cải xào tỏi', 'Mì xào giòn', 'Chè mè đen'] },
  KOREAN: { lunch: ['Bulgogi bò', 'Kimchi', 'Japchae', 'Canh rong biển', 'Cơm trắng', 'Trái cây'], dinner: ['Ba chỉ nướng', 'Sườn bò nướng galbi', 'Canh kim chi', 'Bánh xèo hải sản Hàn', 'Cơm trắng', 'Trà gạo'] },
  ROYAL: { lunch: ['Gỏi cung đình', 'Nem công chả phượng', 'Tôm chua Huế', 'Bánh bèo', 'Cơm sen', 'Chè hạt sen'], dinner: ['Súp cua cung đình', 'Gà tiềm thuốc bắc', 'Cá kho tộ', 'Rau muống xào', 'Cơm trắng', 'Chè Huế'] },
  HOTPOT: { lunch: ['Lẩu đặc sản (nồi lớn)', 'Rau rừng', 'Nấm tươi', 'Đậu phụ', 'Bún tươi', 'Trái cây'], dinner: ['Lẩu đặc sản (nồi lớn)', 'Thịt nướng than hoa', 'Rau rừng xào tỏi', 'Mèn mén', 'Cơm lam', 'Trái cây'] },
  LOCAL: { lunch: ['Đặc sản địa phương (món chính)', 'Rau rừng xào tỏi', 'Canh chua', 'Cơm cháy', 'Cơm trắng', 'Trái cây'], dinner: ['Đặc sản nướng', 'Gỏi cuốn', 'Canh rau', 'Món xào theo mùa', 'Cơm trắng', 'Chè'] },
};
