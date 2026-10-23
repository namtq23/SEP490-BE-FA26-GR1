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

type GeoEnv = Pick<
  Env,
  'GOONG_API_KEY' | 'PHOTON_URL' | 'NOMINATIM_URL' | 'GEO_USER_AGENT' | 'NOMINATIM_EMAIL'
>;
export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;
/** Ghi cảnh báo khi một dịch vụ địa chỉ lỗi (logger.warn của pino). */
export type WarnFn = (obj: Record<string, unknown>, msg: string) => void;

const TIMEOUT_MS = 5000;
const CACHE_MS = 10 * 60 * 1000;
const LIMIT = 8;
/** Photon không lọc được theo quốc gia → lấy dư rồi lọc theo `countrycode`. */
const PHOTON_LIMIT = 20;
/** Nominatim cho tối đa 1 request/giây (usage policy) → xếp hàng các lần gọi. */
const NOMINATIM_GAP_MS = 1000;

interface GoongResponse {
  predictions?: {
    place_id: string;
    description: string;
    structured_formatting?: { main_text?: string; secondary_text?: string };
  }[];
}
interface PhotonResponse {
  features?: {
    properties: {
      osm_type?: string;
      osm_id?: number;
      name?: string;
      housenumber?: string;
      street?: string;
      district?: string;
      city?: string;
      county?: string;
      state?: string;
      country?: string;
      countrycode?: string;
    };
  }[];
}
interface NominatimItem {
  place_id: number;
  display_name: string;
  name?: string;
  address?: { country_code?: string };
}

/** Lỗi của một dịch vụ địa chỉ: tên dịch vụ + mã HTTP hoặc lý do (mất mạng, quá thời gian…). */
class ProviderError extends Error {
  constructor(
    readonly provider: string,
    readonly reason: string,
  ) {
    super(`${provider}: ${reason}`);
  }
}

/** Ghép các phần địa chỉ, bỏ trùng và bỏ phần trùng với tên. */
const joinParts = (label: string, parts: (string | undefined)[]) =>
  [...new Set(parts.filter((p): p is string => !!p && p !== label))].join(', ') || null;

/**
 * Gợi ý địa chỉ chỉ trong các quốc gia cho phép (khu vực đã chọn, hoặc mọi khu vực trong danh mục):
 * VN → Goong (khi có GOONG_API_KEY); còn lại (hoặc Goong lỗi) → OpenStreetMap qua Photon (dịch vụ gợi ý
 * khi gõ), Photon lỗi → Nominatim. Mọi nguồn lỗi → 502 kèm `details` từng nguồn + ghi log.
 */
export function createAddressSuggester(env: GeoEnv, fetchFn: FetchFn = fetch, warn?: WarnFn) {
  const cache = new Map<string, { at: number; rows: AddressSuggestion[] }>();
  let nominatimQueue = Promise.resolve();
  let lastNominatimAt = 0;

  async function getJson<T>(provider: string, url: string, headers: Record<string, string> = {}) {
    let res: Response;
    try {
      res = await fetchFn(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      throw new ProviderError(
        provider,
        name === 'TimeoutError' ? 'quá 5 giây' : `không kết nối được (${String(err)})`,
      );
    }
    if (!res.ok) throw new ProviderError(provider, `HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  async function goong(q: string): Promise<AddressSuggestion[]> {
    const params = new URLSearchParams({ api_key: env.GOONG_API_KEY ?? '', input: q, limit: String(LIMIT) });
    const body = await getJson<GoongResponse>('goong', `https://rsapi.goong.io/Place/AutoComplete?${params}`);
    return (body.predictions ?? []).map((p) => ({
      label: p.structured_formatting?.main_text ?? p.description,
      description: p.structured_formatting?.secondary_text ?? p.description,
      countryCode: 'VN',
      placeId: `goong:${p.place_id}`,
      source: 'goong',
    }));
  }

  async function photon(q: string, codes: string[]): Promise<AddressSuggestion[]> {
    const params = new URLSearchParams({ q, limit: String(PHOTON_LIMIT) });
    const body = await getJson<PhotonResponse>('photon', `${env.PHOTON_URL}/api/?${params}`, {
      'User-Agent': env.GEO_USER_AGENT,
    });
    return (body.features ?? []).flatMap(({ properties: p }) => {
      const countryCode = p.countrycode?.toUpperCase();
      const street = [p.housenumber, p.street].filter(Boolean).join(' ');
      const label = p.name || street;
      if (!countryCode || !codes.includes(countryCode) || !label) return [];
      return [
        {
          label,
          description: joinParts(label, [street, p.district, p.city, p.county, p.state, p.country]),
          countryCode,
          placeId: `osm:${p.osm_type ?? ''}${p.osm_id ?? label}`,
          source: 'osm' as const,
        },
      ];
    });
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
      const rows = await getJson<NominatimItem[]>('nominatim', `${env.NOMINATIM_URL}/search?${params}`, {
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

  /** Thử lần lượt các nguồn; nguồn nào lỗi thì ghi lại rồi thử nguồn sau. */
  async function firstWorking(
    q: string,
    tries: [string, () => Promise<AddressSuggestion[]>][],
    failures: ProviderError[],
  ) {
    for (const [, run] of tries) {
      try {
        return await run();
      } catch (err) {
        if (!(err instanceof ProviderError)) throw err;
        failures.push(err);
        warn?.({ provider: err.provider, reason: err.reason, q }, 'Dịch vụ gợi ý địa chỉ lỗi');
      }
    }
    return null;
  }

  /** `codes` = quốc gia cho phép (mã ISO viết hoa); rỗng → không gọi dịch vụ nào. */
  return async function suggest(q: string, codes: string[]): Promise<AddressSuggestion[]> {
    const text = q.trim();
    if (text.length < 2 || codes.length === 0) return [];
    const key = `${[...codes].sort().join(',')}|${text.toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.rows;

    const failures: ProviderError[] = [];
    const osm = (c: string[]): [string, () => Promise<AddressSuggestion[]>][] => [
      ['photon', () => photon(text, c)],
      ['nominatim', () => nominatim(text, c)],
    ];
    const useGoong = !!env.GOONG_API_KEY && codes.includes('VN');
    const otherCodes = useGoong ? codes.filter((c) => c !== 'VN') : codes;
    const parts = await Promise.all([
      useGoong ? firstWorking(text, [['goong', () => goong(text)], ...osm(['VN'])], failures) : null,
      otherCodes.length ? firstWorking(text, osm(otherCodes), failures) : null,
    ]);
    const ok = parts.filter((p): p is AddressSuggestion[] => p !== null);
    if (ok.length === 0)
      throw new AppError(
        502,
        'INTERNAL_ERROR',
        'Chưa lấy được gợi ý địa chỉ — có thể nhập tay rồi lưu',
        failures.map((f) => ({ provider: f.provider, reason: f.reason })),
      );
    const rows = ok.flat().slice(0, LIMIT * 2);
    cache.set(key, { at: Date.now(), rows });
    return rows;
  };
}

export type AddressSuggester = ReturnType<typeof createAddressSuggester>;
