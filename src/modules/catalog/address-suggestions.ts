import type { Env } from '../../config/env.js';
import { AppError } from '../../shared/errors/index.js';

/** Một gợi ý địa chỉ trả cho FE. `countryCode` dùng để tự điền khu vực khi chưa chọn. */
export interface AddressSuggestion {
  label: string;
  description: string | null;
  countryCode: string;
  placeId: string;
  source: 'goong' | 'osm';
}

type GeoEnv = Pick<Env, 'GOONG_API_KEY' | 'NOMINATIM_URL' | 'GEO_USER_AGENT' | 'NOMINATIM_EMAIL'>;
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 5000;
const CACHE_MS = 10 * 60 * 1000;
const LIMIT = 8;
/** Nominatim cho tối đa 1 request/giây (usage policy) → xếp hàng các lần gọi. */
const NOMINATIM_GAP_MS = 1000;

interface GoongResponse {
  status?: string;
  predictions?: {
    place_id: string;
    description: string;
    structured_formatting?: { main_text?: string; secondary_text?: string };
  }[];
}
interface NominatimItem {
  place_id: number;
  display_name: string;
  name?: string;
  address?: { country_code?: string };
}

const unavailable = () =>
  new AppError(502, 'INTERNAL_ERROR', 'Chưa lấy được gợi ý địa chỉ — có thể nhập tay rồi lưu');

/**
 * Gợi ý địa chỉ chỉ trong các quốc gia cho phép (khu vực đã chọn, hoặc mọi khu vực trong danh mục):
 * VN → Goong (khi có GOONG_API_KEY), còn lại → OpenStreetMap Nominatim lọc `countrycodes`.
 */
export function createAddressSuggester(env: GeoEnv, fetchFn: FetchFn = fetch) {
  const cache = new Map<string, { at: number; rows: AddressSuggestion[] }>();
  let nominatimQueue = Promise.resolve();
  let lastNominatimAt = 0;

  async function getJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => {
      throw unavailable();
    });
    if (!res.ok) throw unavailable();
    return (await res.json()) as T;
  }

  async function goong(q: string): Promise<AddressSuggestion[]> {
    const url = new URL('https://rsapi.goong.io/Place/AutoComplete');
    url.search = new URLSearchParams({
      api_key: env.GOONG_API_KEY ?? '',
      input: q,
      limit: String(LIMIT),
    }).toString();
    const body = await getJson<GoongResponse>(url.toString());
    return (body.predictions ?? []).map((p) => ({
      label: p.structured_formatting?.main_text ?? p.description,
      description: p.structured_formatting?.secondary_text ?? p.description,
      countryCode: 'VN',
      placeId: `goong:${p.place_id}`,
      source: 'goong',
    }));
  }

  function nominatim(q: string, codes: string[]): Promise<AddressSuggestion[]> {
    const run = async () => {
      const wait = lastNominatimAt + NOMINATIM_GAP_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastNominatimAt = Date.now();
      const params = new URLSearchParams({
        q,
        format: 'jsonv2',
        addressdetails: '1',
        limit: String(LIMIT),
        countrycodes: codes.map((c) => c.toLowerCase()).join(','),
        'accept-language': 'vi',
      });
      if (env.NOMINATIM_EMAIL) params.set('email', env.NOMINATIM_EMAIL);
      const rows = await getJson<NominatimItem[]>(`${env.NOMINATIM_URL}/search?${params}`, {
        'User-Agent': env.GEO_USER_AGENT,
      });
      return rows
        .filter((r) => r.address?.country_code)
        .map((r) => ({
          label: r.name || r.display_name.split(',')[0]!.trim(),
          description: r.display_name,
          countryCode: r.address!.country_code!.toUpperCase(),
          placeId: `osm:${r.place_id}`,
          source: 'osm' as const,
        }))
        .filter((r) => codes.includes(r.countryCode));
    };
    const next = nominatimQueue.then(run, run);
    nominatimQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /** `codes` = quốc gia cho phép (mã ISO viết hoa); rỗng → không gọi provider. */
  return async function suggest(q: string, codes: string[]): Promise<AddressSuggestion[]> {
    const text = q.trim();
    if (text.length < 2 || codes.length === 0) return [];
    const key = `${[...codes].sort().join(',')}|${text.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.rows;

    const useGoong = !!env.GOONG_API_KEY && codes.includes('VN');
    const osmCodes = useGoong ? codes.filter((c) => c !== 'VN') : codes;
    const parts = await Promise.all([
      useGoong ? goong(text) : Promise.resolve([]),
      osmCodes.length ? nominatim(text, osmCodes) : Promise.resolve([]),
    ]);
    const rows = parts.flat().slice(0, LIMIT * 2);
    cache.set(key, { at: Date.now(), rows });
    return rows;
  };
}

export type AddressSuggester = ReturnType<typeof createAddressSuggester>;
