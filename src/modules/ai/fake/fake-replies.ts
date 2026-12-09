/** Câu trả lời giả theo từng schema — heuristic từ khoá, chỉ để chạy thử luồng khi chưa có khoá OpenAI. */
const TAG = '[AI giả lập]';

const has = (text: string, words: string[]) => words.some((w) => text.includes(w));

export function guessLanguage(text: string) {
  if (/[一-鿿]/.test(text)) return 'zh';
  if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text)) return 'vi';
  return 'en';
}

const ASPECT_WORDS: [string, string[]][] = [
  ['FOOD_DIETARY', ['chay', 'vegetarian', 'vegan', 'halal', '素', '清真']],
  ['PACE', ['vội', 'gấp', 'mệt', 'rush', 'tired', 'hurry', 'tight', '赶', '累', '太紧']],
  ['FOOD_TASTE', ['món', 'ăn', 'food', 'dish', 'meal', 'taste', '菜', '吃', '餐', '味']],
  ['HOTEL_QUALITY', ['khách sạn', 'hotel', 'phòng', 'room', '酒店', '房间']],
  ['TRANSPORT', ['xe', 'bus', 'driver', 'tài xế', '车', '司机']],
  ['GUIDE', ['hướng dẫn viên', 'hdv', 'guide', '导游']],
  ['SHOPPING', ['mua sắm', 'shopping', '购物']],
  ['VALUE', ['giá', 'price', 'expensive', 'đắt', '贵', '价格']],
  ['ATTRACTION', ['cảnh', 'tham quan', 'vịnh', 'bay', 'view', '景', '风景']],
];
const NEG = [
  'không',
  'chưa',
  'tệ',
  'mệt',
  'chậm',
  'dở',
  'bad',
  'poor',
  'not ',
  'too ',
  'slow',
  'tired',
  'dirty',
  '不',
  '差',
  '太',
  '累',
  '慢',
];
const POS = [
  'tốt',
  'ngon',
  'đẹp',
  'tuyệt',
  'thích',
  'hài lòng',
  'good',
  'great',
  'nice',
  'love',
  'excellent',
  'delicious',
  '好',
  '棒',
  '美',
  '喜欢',
];

export function opinionsReply(user: string) {
  const blocks = [...user.matchAll(/<<<FEEDBACK id=(\d+)[^>]*>>>\n([\s\S]*?)\n<<<END_FEEDBACK>>>/g)];
  return {
    responses: blocks.map(([, id, body]) => {
      const sentences = body!
        .split(/[\n.!?。！？]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 1)
        .slice(0, 3);
      return {
        feedbackId: Number(id),
        countryCode: null,
        language: guessLanguage(body!),
        opinions: sentences.map((s) => {
          const lower = s.toLowerCase();
          const neg = has(lower, NEG);
          const pos = has(lower, POS);
          const aspect = ASPECT_WORDS.find(([, words]) => has(lower, words))?.[0] ?? 'OVERALL';
          return {
            aspect,
            polarity: neg && pos ? 'MIXED' : neg ? 'NEG' : pos ? 'POS' : 'NEUTRAL',
            intensity: 2,
            targetRef: null,
            dayRef: null,
            quote: s.slice(0, 200),
            quoteVi: `${TAG} ${s}`.slice(0, 300),
            controllable: aspect !== 'OVERALL',
            confidence: 0.6,
          };
        }),
      };
    }),
  };
}

const TAG_RULES: [string, RegExp][] = [
  ['VEGAN_OK', /thuần chay|vegan/],
  ['VEGETARIAN_OK', /\bchay\b|vegetarian|素/],
  ['HALAL', /halal|清真/],
  ['SEAFOOD_HEAVY', /hải sản|seafood|海鲜/],
  ['SPICY', /\bcay\b|spicy|辣/],
  ['CHINESE_CUISINE', /trung hoa|trung quốc|chinese|中餐|中国/],
  ['INDIAN_CUISINE', /ấn độ|indian/],
];

export function tagsReply(user: string) {
  const text = user.toLowerCase();
  const tags = [];
  for (const [tag, re] of TAG_RULES) {
    const m = re.exec(text);
    if (!m) continue;
    const at = Math.max(0, m.index - 40);
    tags.push({ tag, evidence: `${TAG} …${user.slice(at, m.index + 60)}…`.slice(0, 500) });
  }
  return { tags };
}

export function reasonsReply(user: string) {
  const parts = user.split(/^### tourId /m).slice(1);
  return {
    candidates: parts.map((p) => {
      const tourId = Number(p.match(/^(\d+)/)?.[1]);
      const fact = p.match(/Dữ kiện đã so \(luôn đúng\):\n(.*)/)?.[1]?.trim();
      return {
        tourId,
        reason: `${TAG} ${fact || 'Tour mẫu gần với yêu cầu về khu vực và số ngày.'}`.slice(0, 400),
        differences: [],
        marketNote: null,
        citations: [],
      };
    }),
  };
}

export function askRewriteReply(user: string) {
  const question = user.split('\n\n').slice(1).join('\n\n').trim() || user;
  const q = question.toLowerCase();
  const intent = /visa|thị thực|签证/.test(q)
    ? 'VISA'
    : /giá|price|bao nhiêu|foc|phụ thu|markup/.test(q)
      ? 'PRICE_FACT'
      : /đánh giá|phàn nàn|chất lượng|feedback|khảo sát/.test(q)
        ? 'QUALITY'
        : 'POLICY';
  return { question, intent, supplierNames: [], date: null, language: guessLanguage(question) };
}

export function askAnswerReply(user: string) {
  const first = user.match(/\[1\][^\n]*\n([\s\S]*?)(?:\n\n---\n\n|\n\n---\nNgày sử dụng)/)?.[1]?.trim();
  if (!first)
    return {
      answer: `${TAG} Tài liệu đã lưu chưa có thông tin này.`,
      citations: [],
      notFound: true,
      confidence: 0.3,
      followUps: [],
    };
  const quote = first.slice(0, 200);
  return {
    answer: `${TAG} Theo nguồn [1]: ${quote}`,
    citations: [{ n: 1, quote }],
    notFound: false,
    confidence: 0.5,
    followUps: [],
  };
}
