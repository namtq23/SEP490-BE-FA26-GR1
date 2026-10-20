import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../shared/errors/index.js';
import { createAddressSuggester, type FetchFn } from './address-suggestions.js';

const env = {
  GOONG_API_KEY: 'k',
  NOMINATIM_URL: 'https://osm.test',
  GEO_USER_AGENT: 'test-agent',
  NOMINATIM_EMAIL: undefined,
};
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

const goong = {
  predictions: [
    {
      place_id: 'p1',
      description: 'Hạ Long, Quảng Ninh',
      structured_formatting: { main_text: 'Hạ Long', secondary_text: 'Quảng Ninh' },
    },
  ],
};
const osm = [
  { place_id: 9, display_name: 'Bangkok, Thái Lan', name: 'Bangkok', address: { country_code: 'th' } },
  { place_id: 10, display_name: 'Vientiane, Lào', name: 'Vientiane', address: { country_code: 'la' } },
];

describe('address suggestions', () => {
  it('uses Goong for Vietnam and Nominatim (filtered by country) for the others', async () => {
    const fetchFn = vi.fn<FetchFn>((url) => (url.includes('goong') ? json(goong) : json(osm)));
    const rows = await createAddressSuggester(env, fetchFn)('ha', ['VN', 'TH']);
    expect(rows.map((r) => [r.label, r.countryCode, r.source])).toEqual([
      ['Hạ Long', 'VN', 'goong'],
      ['Bangkok', 'TH', 'osm'],
    ]);
    const osmUrl = fetchFn.mock.calls.map(([u]) => u).find((u) => u.startsWith('https://osm.test'))!;
    expect(new URL(osmUrl).searchParams.get('countrycodes')).toBe('th');
    expect(fetchFn.mock.calls.find(([u]) => u === osmUrl)![1]?.headers).toMatchObject({
      'User-Agent': 'test-agent',
    });
  });

  it('falls back to OpenStreetMap for Vietnam when no Goong key is set', async () => {
    const fetchFn = vi.fn<FetchFn>(() => json([{ ...osm[0], address: { country_code: 'vn' } }]));
    const rows = await createAddressSuggester({ ...env, GOONG_API_KEY: undefined }, fetchFn)('ha', ['VN']);
    expect(rows[0]).toMatchObject({ countryCode: 'VN', source: 'osm' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does not call any provider when there is no allowed country or the text is too short', async () => {
    const fetchFn = vi.fn<FetchFn>();
    const suggest = createAddressSuggester(env, fetchFn);
    await expect(suggest('ha', [])).resolves.toEqual([]);
    await expect(suggest('h', ['VN'])).resolves.toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('caches results and reports provider failures as 502', async () => {
    const fetchFn = vi.fn<FetchFn>(() => json(goong));
    const suggest = createAddressSuggester(env, fetchFn);
    await suggest('ha long', ['VN']);
    await suggest('Ha Long', ['VN']);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const failing = createAddressSuggester(env, () => Promise.resolve(new Response('', { status: 500 })));
    const err = await failing('ha', ['VN']).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(502);
  });
});
