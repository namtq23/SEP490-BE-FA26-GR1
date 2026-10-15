/** Mã quyền — phải khớp bảng bbk_travel.permission (db/init/01_permissions.sql). */
export const Permission = {
  QuotationManage: 'quotation.manage',
  QuotationView: 'quotation.view',
  PriceManage: 'price.manage',
  PriceView: 'price.view',
  SupplierManage: 'supplier.manage',
  SupplierView: 'supplier.view',
  UserAdmin: 'user.admin',
  CatalogManage: 'catalog.manage',
  CatalogView: 'catalog.view',
} as const;

export type PermissionCode = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly PermissionCode[] = Object.values(Permission);
