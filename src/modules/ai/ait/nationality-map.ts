/** Match only known country aliases; unknown input stays null for extraction fallback. */
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .trim()
    .replace(/[\s._-]+/g, ' ');
const aliases: Record<string, string[]> = {
  IN: ['india', 'indian', 'ấn độ', '印度', '印度人'],
  CN: ['china', 'chinese', 'trung quốc', '中国', '中國', '中国人'],
  TW: ['taiwan', 'taiwanese', 'đài loan', '台湾', '台灣'],
  KR: ['korea', 'south korea', 'korean', 'hàn quốc', '韩国', '韓國'],
  VN: ['vietnam', 'viet nam', 'vietnamese', 'việt nam', '越南'],
  JP: ['japan', 'japanese', 'nhật bản', '日本'],
  HK: ['hong kong', 'hongkong', 'hồng kông', '香港'],
  SG: ['singapore', 'singaporean', '新加坡'],
  US: ['usa', 'united states', 'american', 'hoa kỳ', 'mỹ', '美国'],
  GB: ['uk', 'united kingdom', 'british', 'anh', '英国'],
  AU: ['australia', 'australian', 'úc', '澳大利亚'],
  FR: ['france', 'french', 'pháp', '法国'],
  DE: ['germany', 'german', 'đức', '德国'],
};
export function normalizeNationality(
  raw: string | null,
  countries: { code: string; name: string }[] = [],
): string | null {
  if (!raw?.trim()) return null;
  const value = normalize(raw);
  for (const country of countries)
    if (normalize(country.name) === value || normalize(country.code) === value)
      return country.code.toUpperCase();
  for (const [code, names] of Object.entries(aliases))
    if (normalize(code) === value || names.some((name) => normalize(name) === value)) return code;
  return null;
}
export function marketForCountry(
  countryCode: string | null,
  markets: { id: number; countries: string[] }[],
  fallback: number | null,
) {
  return markets.find((m) => countryCode && m.countries.includes(countryCode))?.id ?? fallback;
}
