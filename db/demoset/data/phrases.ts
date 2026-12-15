/*
 * Ngân hàng câu nhận xét theo (khía cạnh, chiều) và ngôn ngữ. {n} = tên dịch vụ theo ngôn ngữ của khách.
 * Mỗi câu có bản dịch tiếng Việt: dùng làm quote_vi của đáp án.
 */
import type { Lang } from './markets.js';

export type Aspect =
  | 'PACE' | 'ROUTE' | 'ATTRACTION' | 'FOOD_TASTE' | 'FOOD_DIETARY' | 'FOOD_QUALITY' | 'HOTEL_QUALITY'
  | 'HOTEL_LOCATION' | 'TRANSPORT' | 'SHOPPING' | 'GUIDE' | 'VALUE' | 'SAFETY' | 'OVERALL';
export type Phrase = [text: string, vi: string];
type Bank = Partial<Record<Lang, Phrase[]>>;

export const PHRASES: Record<string, Bank> = {
  'ATTRACTION:1': {
    en: [['{n} was the highlight of our trip', '{n} là điểm nhấn của chuyến đi'], ['We really enjoyed {n}', 'Chúng tôi rất thích {n}']],
    zh: [['{n}非常漂亮，值得一去', '{n} rất đẹp, đáng để đi'], ['最喜欢{n}', 'Thích nhất là {n}']],
    'zh-TW': [['{n}風景很美', '{n} phong cảnh rất đẹp'], ['{n}很值得一去', '{n} rất đáng đi']],
    ko: [['{n} 정말 좋았어요', '{n} thật sự rất tuyệt'], ['{n} 최고였어요', '{n} là tuyệt nhất']],
    ja: [['{n}がとても良かったです', '{n} rất tuyệt']],
  },
  'ATTRACTION:-1': {
    en: [['{n} was overcrowded and not worth the time', '{n} quá đông, không đáng thời gian']],
    zh: [['{n}人太多，没什么意思', '{n} quá đông, chẳng có gì thú vị']],
    'zh-TW': [['{n}人太多了', '{n} đông người quá']],
    ko: [['{n} 사람이 너무 많았어요', '{n} quá đông người']],
    ja: [['{n}は混みすぎていました', '{n} quá đông']],
  },
  'PACE:-1': {
    en: [['Climbing at {n} was too hard for the elderly in our group', 'Leo ở {n} quá sức với người lớn tuổi trong đoàn'], ['Too many steps at {n}, several of us had to stay down', 'Quá nhiều bậc ở {n}, vài người phải ở lại dưới']],
    zh: [['{n}台阶太多，老人爬不动', '{n} quá nhiều bậc, người già leo không nổi']],
    'zh-TW': [['{n}要走很多路，長輩很累', '{n} phải đi bộ nhiều, người lớn tuổi rất mệt'], ['{n}的階梯太多了', '{n} quá nhiều bậc thang']],
    ko: [['{n}에서 걷는 게 너무 힘들었어요', 'Đi bộ ở {n} quá mệt']],
    ja: [['{n}は階段が多くて大変でした', '{n} nhiều bậc thang, rất vất vả']],
  },
  'PACE:1': {
    en: [['{n} was easy and comfortable for our seniors', '{n} nhẹ nhàng, thoải mái cho người lớn tuổi'], ['The electric car at {n} was perfect for our parents', 'Xe điện ở {n} rất hợp với bố mẹ chúng tôi']],
    zh: [['{n}很轻松，老人也能玩', '{n} rất nhẹ nhàng, người già cũng đi được']],
    'zh-TW': [['{n}很輕鬆，長輩也很喜歡', '{n} rất nhẹ nhàng, người lớn tuổi cũng rất thích']],
    ko: [['{n}은 편하게 다닐 수 있었어요', '{n} đi lại rất thoải mái']],
    ja: [['{n}は楽に回れました', '{n} tham quan rất nhẹ nhàng']],
  },
  'FOOD_DIETARY:-1': {
    en: [['There were almost no vegetarian dishes at {n}', 'Ở {n} gần như không có món chay'], ['{n} could not serve proper vegetarian food, we went hungry', '{n} không phục vụ được món chay tử tế, chúng tôi bị đói']],
    'zh-TW': [['{n}沒有素食可以吃', '{n} không có đồ chay để ăn']],
  },
  'FOOD_DIETARY:-1:halal': {
    en: [['{n} was not halal, we could not eat there', '{n} không phải halal, chúng tôi không ăn được'], ['We were worried about pork at {n}', 'Chúng tôi lo có thịt heo ở {n}']],
  },
  'FOOD_DIETARY:1': {
    en: [['{n} had excellent vegetarian food', '{n} có món chay rất ngon'], ['Pure veg meals at {n} were a relief for our group', 'Bữa thuần chay ở {n} khiến cả đoàn yên tâm']],
    'zh-TW': [['{n}的素食很好吃', 'Đồ chay ở {n} rất ngon']],
  },
  'FOOD_DIETARY:1:halal': {
    en: [['{n} was fully halal, very comfortable for us', '{n} hoàn toàn halal, chúng tôi rất yên tâm']],
  },
  'FOOD_DIETARY:1:jain': {
    en: [['They even prepared Jain food at {n}', '{n} còn chuẩn bị cả món Jain']],
  },
  'FOOD_TASTE:1': {
    en: [['The food at {n} was delicious', 'Đồ ăn ở {n} rất ngon']],
    zh: [['{n}的菜很好吃', 'Món ở {n} rất ngon']],
    'zh-TW': [['{n}的菜很好吃', 'Món ở {n} rất ngon']],
    ko: [['{n} 음식이 맛있었어요', 'Đồ ăn ở {n} ngon']],
    ja: [['{n}の料理が美味しかったです', 'Món ăn ở {n} ngon']],
  },
  'FOOD_TASTE:1:seafood': {
    en: [['Fresh seafood at {n}, loved it', 'Hải sản ở {n} tươi, rất thích']],
    zh: [['{n}的海鲜很新鲜，很好吃', 'Hải sản ở {n} rất tươi, rất ngon'], ['{n}海鲜大餐太棒了', 'Bữa hải sản ở {n} tuyệt vời']],
    'zh-TW': [['{n}的海鮮很新鮮', 'Hải sản ở {n} rất tươi']],
    ko: [['{n} 해산물이 신선했어요', 'Hải sản ở {n} tươi']],
  },
  'FOOD_TASTE:-1': {
    en: [['The food at {n} was bland', 'Đồ ăn ở {n} nhạt nhẽo']],
    zh: [['{n}的菜太清淡，不合口味', 'Món ở {n} quá nhạt, không hợp khẩu vị']],
    'zh-TW': [['{n}的菜不太好吃', 'Món ở {n} không ngon lắm']],
    ko: [['{n} 음식이 입에 안 맞았어요', 'Đồ ăn ở {n} không hợp khẩu vị']],
    ja: [['{n}の料理は口に合いませんでした', 'Món ở {n} không hợp khẩu vị']],
  },
  'FOOD_QUALITY:-1': {
    en: [['The seafood at {n} was not fresh', 'Hải sản ở {n} không tươi']],
    zh: [['{n}卫生不好，海鲜不新鲜', '{n} vệ sinh kém, hải sản không tươi']],
    'zh-TW': [['{n}的海鮮不新鮮', 'Hải sản ở {n} không tươi']],
    ko: [['{n} 위생이 좋지 않았어요', '{n} vệ sinh không tốt']],
  },
  'FOOD_QUALITY:1': {
    en: [['{n} has clearly improved, very fresh and clean', '{n} đã cải thiện rõ, rất tươi và sạch']],
    zh: [['{n}装修后很干净，海鲜很新鲜', '{n} sau khi sửa sang rất sạch, hải sản rất tươi']],
    'zh-TW': [['{n}很乾淨，海鮮很新鮮', '{n} rất sạch, hải sản rất tươi']],
    ko: [['{n} 깨끗하고 신선했어요', '{n} sạch sẽ và tươi ngon']],
  },
  'HOTEL_QUALITY:-1': {
    en: [['Rooms at {n} were old and the air conditioning was noisy', 'Phòng ở {n} cũ và điều hòa ồn']],
    zh: [['{n}房间很旧，空调很吵', '{n} phòng cũ, điều hòa ồn']],
    'zh-TW': [['{n}房間老舊，隔音很差', '{n} phòng cũ, cách âm kém']],
    ko: [['{n} 방이 낡고 시끄러웠어요', '{n} phòng cũ và ồn']],
    ja: [['{n}の部屋は古かったです', 'Phòng ở {n} cũ']],
  },
  'HOTEL_QUALITY:1': {
    en: [['{n} was clean and comfortable', '{n} sạch sẽ, thoải mái']],
    zh: [['{n}房间干净舒适', '{n} phòng sạch sẽ, thoải mái']],
    'zh-TW': [['{n}房間乾淨舒適', '{n} phòng sạch sẽ, thoải mái']],
    ko: [['{n} 방이 깨끗하고 좋았어요', '{n} phòng sạch và tốt']],
    ja: [['{n}はきれいで快適でした', '{n} sạch sẽ và thoải mái']],
  },
  'SHOPPING:-1': {
    en: [['We did not want to stop at {n}, it felt like forced shopping', 'Chúng tôi không muốn dừng ở {n}, cảm giác bị ép mua sắm']],
    'zh-TW': [['{n}購物站停太久了', 'Điểm mua sắm {n} dừng quá lâu']],
    ko: [['{n} 쇼핑 일정은 빼 주세요', 'Xin bỏ điểm mua sắm {n}']],
  },
  'SHOPPING:1': {
    zh: [['{n}可以买到很多东西，很满意', 'Ở {n} mua được nhiều thứ, rất hài lòng']],
    en: [['Good shopping at {n}', 'Mua sắm ở {n} rất ổn']],
  },
  'TRANSPORT:-1': {
    en: [['The drive {n} was far too long', 'Chặng xe {n} quá dài']],
    'zh-TW': [['{n}坐車太久，長輩受不了', 'Chặng {n} ngồi xe quá lâu, người lớn tuổi chịu không nổi']],
    ko: [['{n} 이동 시간이 너무 길었어요', 'Thời gian di chuyển {n} quá dài']],
    zh: [['{n}坐车太久了', 'Chặng {n} ngồi xe quá lâu']],
  },
  'GUIDE:1': {
    en: [['Our guide was very professional and caring', 'Hướng dẫn viên rất chuyên nghiệp và chu đáo']],
    zh: [['导游很专业，很热情', 'Hướng dẫn viên rất chuyên nghiệp, nhiệt tình']],
    'zh-TW': [['導遊很專業很貼心', 'Hướng dẫn viên rất chuyên nghiệp và chu đáo']],
    ko: [['가이드님이 정말 친절했어요', 'Hướng dẫn viên rất thân thiện']],
    ja: [['ガイドさんがとても親切でした', 'Hướng dẫn viên rất tử tế']],
  },
  'OVERALL:1': {
    en: [['Overall a wonderful trip', 'Nhìn chung chuyến đi tuyệt vời']],
    zh: [['整体行程很满意', 'Hài lòng với toàn bộ hành trình']],
    'zh-TW': [['整體行程很滿意', 'Hài lòng với toàn bộ hành trình']],
    ko: [['전체적으로 아주 만족스러운 여행이었어요', 'Nhìn chung là chuyến đi rất hài lòng']],
    ja: [['全体的にとても満足しました', 'Nhìn chung rất hài lòng']],
  },
  'PACE:-1:tour': {
    en: [['The itinerary was too packed, we had no rest', 'Lịch trình quá dày, không có thời gian nghỉ']],
    'zh-TW': [['行程太趕了', 'Lịch trình quá gấp']],
    ko: [['일정이 너무 빡빡했어요', 'Lịch trình quá dày']],
    zh: [['行程有点赶', 'Lịch trình hơi gấp']],
  },
  'VALUE:1': {
    en: [['Good value for money', 'Đáng đồng tiền']],
    zh: [['性价比很高', 'Rất đáng tiền']],
    'zh-TW': [['物超所值', 'Đáng giá hơn số tiền bỏ ra']],
    ko: [['가성비가 좋았어요', 'Rất đáng tiền']],
  },
  'VALUE:-1': {
    en: [['A bit expensive for what we got', 'Hơi đắt so với những gì nhận được']],
    zh: [['价格有点贵', 'Giá hơi đắt']],
    ko: [['가격이 좀 비쌌어요', 'Giá hơi đắt']],
  },
};

/** Câu điền {n}: chọn tên theo ngôn ngữ (zh/zh-TW dùng tên Hoa, còn lại tên tiếng Anh). */
export function nameFor(lang: Lang, names: { vi: string; en: string; zh: string | null }) {
  return lang === 'zh' || lang === 'zh-TW' ? (names.zh ?? names.en) : names.en;
}
