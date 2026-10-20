import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../shared/errors/index.js';
import { createAddressSuggester, type FetchFn } from './address-suggestions.js';

const env = {
  GOONG_API_KEY: 'k',
  PHOTON_URL: 'https://photon.test',
  NOMINATIM_URL: 'https://osm.test',
  GEO_USER_AGENT: 'test-agent',
  NOMINATIM_EMAIL: undefined,
};
const noGoong = { ...env, GOONG_API_KEY: undefined };
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));
const status = (code: number) => Promise.resolve(new Response('', { status: code }));

const goong = {
  predictions: [
    {
      place_id: 'p1',
      description: 'Hạ Long, Quảng Ninh',
      structured_formatting: { main_text: 'Hạ Long', secondary_text: 'Quảng Ninh' },
    },
  ],
};
const photon = {
  features: [
    {
      properties: {
        osm_type: 'N',
        osm_id: 1,
        name: 'Bãi Cháy',
        city: 'Hạ Long',
        state: 'Quảng Ninh',
        country: 'Việt Nam',
        countrycode: 'VN',
      },
    },
    { properties: { osm_type: 'N', osm_id: 2, name: 'Bangkok', country: 'Thái Lan', countrycode: 'TH' } },
    { properties: { osm_type: 'N', osm_id: 3, name: 'Vientiane', country: 'Lào', countrycode: 'LA' } },
  ],
};
const nominatim = [
  { place_id: 9, display_name: 'Bangkok, Thái Lan', name: 'Bangkok', address: { country_code: 'th' } },
];

const route = (handlers: Record<string, () => Promise<Response>>) =>
  vi.fn<FetchFn>((url) => {
    const key = Object.keys(handlers).find((k) => url.includes(k));
    return key ? handlers[key]!() : status(404);
  });

describe('address suggestions', () => {
  it('uses Goong for Vietnam and Photon (filtered by country) for the others', async () => {
    const fetchFn = route({ goong: () => json(goong), 'photon.test': () => json(photon) });
    const rows = await createAddressSuggester(env, fetchFn)('ha', ['VN', 'TH']);
    expect(rows.map((r) => [r.label, r.countryCode, r.source])).toEqual([
      ['Hạ Long', 'VN', 'goong'],
      ['Bangkok', 'TH', 'osm'],
    ]);
  });

  it('uses Photon for Vietnam when no Goong key is set, with a readable description', async () => {
    const fetchFn = route({ 'photon.test': () => json(photon) });
    const rows = await createAddressSuggester(noGoong, fetchFn)('bai chay', ['VN']);
    expect(rows).toEqual([
      expect.objectContaining({
        label: 'Bãi Cháy',
        description: 'Hạ Long, Quảng Ninh, Việt Nam',
        countryCode: 'VN',
      }),
    ]);
    expect(fetchFn.mock.calls[0]![1]?.headers).toMatchObject({ 'User-Agent': 'test-agent' });
  });

  it('falls back to Nominatim when Photon fails, and logs why', async () => {
    const warn = vi.fn();
    const fetchFn = route({ 'photon.test': () => status(503), 'osm.test': () => json(nominatim) });
    const rows = await createAddressSuggester(noGoong, fetchFn, warn)('bangkok', ['TH']);
    expect(rows[0]).toMatchObject({ label: 'Bangkok', countryCode: 'TH' });
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'photon', reason: 'HTTP 503' }),
      expect.any(String),
    );
  });

  it('returns 502 with the reason of each provider when all fail', async () => {
    const fetchFn = route({
      'photon.test': () => status(403),
      'osm.test': () => Promise.reject(new Error('ENOTFOUND')),
    });
    const err = await createAddressSuggester(noGoong, fetchFn)('ha', ['VN']).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(502);
    expect((err as AppError).details).toEqual([
      { provider: 'photon', reason: 'HTTP 403' },
      { provider: 'nominatim', reason: expect.stringContaining('ENOTFOUND') },
    ]);
  });

  it('does not call any provider when there is no allowed country or the text is too short', async () => {
    const fetchFn = vi.fn<FetchFn>();
    const suggest = createAddressSuggester(env, fetchFn);
    await expect(suggest('ha', [])).resolves.toEqual([]);
    await expect(suggest('h', ['VN'])).resolves.toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('caches results', async () => {
    const fetchFn = route({ goong: () => json(goong) });
    const suggest = createAddressSuggester(env, fetchFn);
    await suggest('ha long', ['VN']);
    await suggest('Ha Long', ['VN']);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
