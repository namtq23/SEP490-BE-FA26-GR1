/**
 * Mã quyền — phải khớp bảng bbk_travel.permission
 * (db/migrations/0002_reference_data.sql, 0006_price_sheet_permissions.sql, 0012_pricing_rules.sql,
 * 0021_supplier_delete_permission.sql, 0048_quotation_approval.sql).
 */
export const Permission = {
  QuotationManage: 'quotation.manage',
  QuotationView: 'quotation.view',
  /** Gửi báo giá cho khách không cần duyệt (mặc định Sale). */
  QuotationSendDirect: 'quotation.send_direct',
  /** Duyệt / trả về báo giá trước khi gửi (mặc định Tổng quản). */
  QuotationApprove: 'quotation.approve',
  PriceManage: 'price.manage',
  PriceView: 'price.view',
  PriceSheetView: 'price_sheet.view',
  PriceSheetManage: 'price_sheet.manage',
  PriceSheetApprove: 'price_sheet.approve',
  RuleView: 'rule.view',
  RuleManage: 'rule.manage',
  SupplierManage: 'supplier.manage',
  SupplierView: 'supplier.view',
  SupplierDelete: 'supplier.delete',
  UserAdmin: 'user.admin',
  CatalogManage: 'catalog.manage',
  CatalogView: 'catalog.view',
} as const;

export type PermissionCode = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly PermissionCode[] = Object.values(Permission);
