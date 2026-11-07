import { describe, expect, it } from 'vitest';
import { MenuItemsSchema, parseMenuItems } from './menu-items.js';

const valid = { minPax: 10, maxPax: null, items: [{ name: 'Gỏi cuốn', note: '' }] };

describe('menu-items schema', () => {
  it('nhận suất ăn có món, bỏ trống minPax/maxPax được', () => {
    expect(MenuItemsSchema.parse(valid)).toMatchObject({ minPax: 10, items: [{ name: 'Gỏi cuốn' }] });
    expect(MenuItemsSchema.parse({ items: [{ name: 'Set A' }] }).items).toHaveLength(1);
  });

  it('cắt khoảng trắng quanh tên món', () => {
    expect(MenuItemsSchema.parse({ items: [{ name: '  Gỏi cuốn  ' }] }).items[0]?.name).toBe('Gỏi cuốn');
  });

  it.each([
    ['items rỗng', { items: [] }],
    ['thiếu items', { minPax: 5 }],
    ['món thiếu tên', { items: [{ note: 'x' }] }],
    ['tên rỗng', { items: [{ name: '' }] }],
    ['tên toàn khoảng trắng', { items: [{ name: '   ' }] }],
    ['món không phải object', { items: ['Gỏi cuốn'] }],
    ['field lạ', { items: [{ name: 'A' }], pricePerPax: 150000 }],
    ['minPax âm', { minPax: -1, items: [{ name: 'A' }] }],
    ['minPax không phải số', { minPax: 'x', items: [{ name: 'A' }] }],
    ['maxPax nhỏ hơn minPax', { minPax: 20, maxPax: 10, items: [{ name: 'A' }] }],
  ])('từ chối: %s', (_label, input) => {
    expect(MenuItemsSchema.safeParse(input).success).toBe(false);
  });

  it('không nhận giá/pax trong JSON — giá nhập ở bảng giá', () => {
    const res = MenuItemsSchema.safeParse({ items: [{ name: 'Set A' }], pricePerPax: 150000 });
    expect(res.success).toBe(false);
  });
});

describe('parseMenuItems', () => {
  it('null khi cột trống', () => {
    expect(parseMenuItems(null)).toBeNull();
    expect(parseMenuItems(undefined)).toBeNull();
  });

  it('null thay vì ném lỗi khi dòng cũ sai hình', () => {
    expect(parseMenuItems({ items: [] })).toBeNull();
    expect(parseMenuItems('Soup, main dish')).toBeNull();
    expect(parseMenuItems([1, 2])).toBeNull();
  });

  it('trả về hình đã validate khi dữ liệu đúng', () => {
    expect(parseMenuItems(valid)).toMatchObject({ items: [{ name: 'Gỏi cuốn' }] });
  });
});
