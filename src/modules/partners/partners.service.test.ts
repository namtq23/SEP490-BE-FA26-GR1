import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { countryTerms } from './partner-country.js';
import type { PartnersRepository } from './partners.repository.js';
import { createPartnersService } from './partners.service.js';

const query = { page: 1, pageSize: 20 };

function setup(segment: { codes: string[]; names: string[] } | undefined) {
  const repo = {
    list: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    segmentCountries: vi.fn().mockResolvedValue(segment),
  } as unknown as PartnersRepository;
  const service = createPartnersService({ db: fakeDb, runInTx: fakeTxRunner().runInTx, repo });
  return { service, repo };
}

describe('partners.service list by market segment', () => {
  it('does not filter by country when no segment is given', async () => {
    const { service, repo } = setup(undefined);
    await service.list(query);
    expect(repo.segmentCountries).not.toHaveBeenCalled();
    expect(repo.list).toHaveBeenCalledWith(expect.anything(), query, undefined);
  });

  it('matches codes, catalog names and Vietnamese names of the segment countries', async () => {
    const { service, repo } = setup({ codes: ['HK', 'MO'], names: ['Hong Kong', 'Macau'] });
    await service.list({ ...query, marketSegmentId: 3 });
    const terms = vi.mocked(repo.list).mock.calls[0]?.[2];
    expect(terms).toEqual(expect.arrayContaining(['hk', 'mo', 'hong kong', 'macau', 'hồng kông', 'macao']));
    expect(terms).not.toContain('đài loan');
  });

  it('returns an empty page for an unknown segment or one without countries', async () => {
    for (const segment of [undefined, { codes: [], names: [] }]) {
      const { service, repo } = setup(segment);
      const page = await service.list({ ...query, marketSegmentId: 99 });
      expect(page.data).toEqual([]);
      expect(page.meta.total).toBe(0);
      expect(repo.list).not.toHaveBeenCalled();
    }
  });
});

describe('countryTerms', () => {
  it('expands the western segment to English and Vietnamese spellings', () => {
    const terms = countryTerms(['US', 'AU'], ['United States', 'Australia']);
    expect(terms).toEqual(
      expect.arrayContaining(['us', 'united states', 'mỹ', 'hoa kỳ', 'au', 'australia', 'úc']),
    );
  });
});
