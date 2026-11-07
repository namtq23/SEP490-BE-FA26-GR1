import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { DiningRepository } from './dining.repository.js';
import { createDiningService } from './dining.service.js';

vi.mock('../../shared/db/usage.repository.js', () => ({
  countTourGroupServices: vi.fn().mockResolvedValue(0),
}));

const restaurant = {
  id: 4,
  supplierId: 3,
  name: 'Bà Mười',
  address: null,
  cuisineType: 'Việt',
  status: 'ACTIVE',
  menuPackageCount: 0,
  activePriceCount: 0,
};
const menu = {
  id: 9,
  restaurantId: 4,
  name: 'Set trưa',
  mealType: 'LUNCH',
  menuContent: null,
  menuItems: { minPax: 10, maxPax: null, items: [{ name: 'Gỏi cuốn', note: '' }] },
  minimumGuests: 10,
  serviceRef: 'MENU:9',
  activePriceCount: 0,
  restaurantName: 'Bà Mười',
  restaurantStatus: 'ACTIVE',
  supplierId: 3,
  supplierCode: 'NH-1',
  supplierName: 'NCC NH',
};

function setup(category = 'DINING', overrides: Partial<Record<keyof DiningRepository, unknown>> = {}) {
  const repo = {
    findRestaurant: vi.fn().mockResolvedValue(restaurant),
    insertRestaurant: vi.fn().mockResolvedValue({ id: 4 }),
    restaurantUsage: vi.fn().mockResolvedValue({ menuPackages: 0, restrictions: 0 }),
    deleteRestaurant: vi.fn(),
    findMenu: vi.fn().mockResolvedValue(menu),
    insertMenu: vi.fn().mockResolvedValue({ id: 9 }),
    menuUsage: vi.fn().mockResolvedValue({ servicePrices: 0, tourItems: 0 }),
    deleteMenu: vi.fn(),
    ...overrides,
  } as unknown as DiningRepository;
  const suppliers = {
    findById: vi.fn().mockResolvedValue({ id: 3, code: 'NH-1', serviceCategory: category }),
  };
  const tx = fakeTxRunner();
  return { service: createDiningService({ db: fakeDb, runInTx: tx.runInTx, repo, suppliers }), repo, tx };
}

describe('dining.service', () => {
  it('creates a restaurant for a DINING supplier in an audited transaction', async () => {
    const { service, repo, tx } = setup();
    await expect(service.createRestaurant(7, 3, { name: 'Bà Mười' })).resolves.toMatchObject({ id: 4 });
    expect(repo.insertRestaurant).toHaveBeenCalledWith(expect.anything(), { name: 'Bà Mười', supplierId: 3 });
    expect(tx.actors).toEqual([7]);
  });

  it('422 for a VISA supplier', async () => {
    const { service, repo } = setup('VISA');
    await expect(service.createRestaurant(7, 3, { name: 'X' })).rejects.toMatchObject({
      statusCode: 422,
      details: { expectedCategory: 'DINING' },
    });
    expect(repo.insertRestaurant).not.toHaveBeenCalled();
  });

  it('409 with menuPackages when deleting a restaurant that still has menus', async () => {
    const { service, repo } = setup('DINING', {
      restaurantUsage: vi.fn().mockResolvedValue({ menuPackages: 1, restrictions: 0 }),
    });
    await expect(service.deleteRestaurant(7, 4)).rejects.toMatchObject({
      statusCode: 409,
      details: { menuPackages: 1 },
    });
    expect(repo.deleteRestaurant).not.toHaveBeenCalled();
  });

  it('menu detail nests restaurant and supplier, list fields stay flat', async () => {
    const res = await setup().service.getMenu(9);
    expect(res).toMatchObject({
      id: 9,
      serviceRef: 'MENU:9',
      restaurant: { id: 4, name: 'Bà Mười' },
      supplier: { id: 3, code: 'NH-1' },
    });
    expect(res).not.toHaveProperty('restaurantName');
  });

  it('lưu danh sách món vào một field JSON khi thêm suất ăn', async () => {
    const { service, repo } = setup();
    const menuItems = { minPax: 10, maxPax: null, items: [{ name: 'Gỏi cuốn', note: '' }] };
    await service.createMenu(7, 4, { name: 'Set trưa', menuItems });
    expect(repo.insertMenu).toHaveBeenCalledWith(expect.anything(), {
      name: 'Set trưa',
      menuItems,
      restaurantId: 4,
    });
  });

  it('404 for an unknown menu package', async () => {
    const { service } = setup('DINING', { findMenu: vi.fn().mockResolvedValue(undefined) });
    await expect(service.getMenu(99)).rejects.toThrow(NotFoundError);
  });

  it('409 with servicePrices when deleting a priced menu package (even hidden)', async () => {
    const { service, repo } = setup('DINING', {
      menuUsage: vi.fn().mockResolvedValue({ servicePrices: 1, tourItems: 0 }),
    });
    await expect(service.deleteMenu(7, 9)).rejects.toMatchObject({
      statusCode: 409,
      details: { servicePrices: 1 },
    });
    expect(repo.deleteMenu).not.toHaveBeenCalled();
  });
});
