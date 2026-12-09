/**
 * Mã quyền — phải khớp bảng bbk_travel.permission
 * (db/migrations/0002_reference_data.sql, 0006_price_sheet_permissions.sql, 0012_pricing_rules.sql,
 * 0021_supplier_delete_permission.sql, 0048_quotation_approval.sql,
 * 0050_price_sheet_submit_direct.sql, 0052_exchange_rate_period.sql, 0056_sales_dept_head.sql).
 */
export const Permission = {
  QuotationManage: 'quotation.manage',
  QuotationView: 'quotation.view',
  /** Gửi báo giá cho khách không cần duyệt (mặc định Sale). */
  QuotationSendDirect: 'quotation.send_direct',
  /** Duyệt / trả về báo giá trước khi gửi (mặc định Trưởng BP Thị trường, 0056). */
  QuotationApprove: 'quotation.approve',
  PriceManage: 'price.manage',
  PriceView: 'price.view',
  PriceSheetView: 'price_sheet.view',
  PriceSheetManage: 'price_sheet.manage',
  PriceSheetApprove: 'price_sheet.approve',
  /** Gửi bảng giá có hiệu lực ngay, không qua hàng đợi duyệt (mặc định Nhân viên giá + Quản lý). */
  PriceSheetSubmitDirect: 'price_sheet.submit_direct',
  RuleView: 'rule.view',
  RuleManage: 'rule.manage',
  SupplierManage: 'supplier.manage',
  SupplierView: 'supplier.view',
  SupplierDelete: 'supplier.delete',
  UserAdmin: 'user.admin',
  CatalogManage: 'catalog.manage',
  CatalogView: 'catalog.view',
  /** Cấu hình tỷ giá VND/USD theo kỳ (mặc định chỉ Tổng quản). */
  ExchangeRateManage: 'exchange_rate.manage',
  /** Gán / chuyển sale phụ trách mã khách (mặc định Trưởng BP Thị trường). */
  PartnerAssign: 'partner.assign',
  /** Xem mọi mã khách và yêu cầu tour; thiếu quyền này thì chỉ thấy mã mình phụ trách. */
  PartnerViewAll: 'partner.view_all',
} as const;

export type PermissionCode = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly PermissionCode[] = Object.values(Permission);
