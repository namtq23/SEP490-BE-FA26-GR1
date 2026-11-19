/**
 * Đổi dòng `audit_log` (trigger ghi INSERT/UPDATE/DELETE theo bảng) thành câu đọc được cho màn Nhật ký
 * của Quản trị: khu vực, hành động, đối tượng, các trường đổi (cũ → mới).
 */
export const AUDIT_AREAS = [
  'users',
  'permissions',
  'catalog',
  'suppliers',
  'price_sheets',
  'rules',
  'quotes',
  'system',
] as const;
export type AuditArea = (typeof AUDIT_AREAS)[number];

/** Bảng → khu vực + tên đối tượng tiếng Việt. Bảng không có ở đây thuộc "system". */
const ENTITIES: Record<string, { area: AuditArea; label: string }> = {
  app_user: { area: 'users', label: 'người dùng' },
  user_role: { area: 'users', label: 'vai trò của người dùng' },
  user_department: { area: 'users', label: 'bộ phận của người dùng' },
  role: { area: 'permissions', label: 'vai trò' },
  role_permission: { area: 'permissions', label: 'quyền của vai trò' },
  user_permission: { area: 'permissions', label: 'quyền riêng của người dùng' },
  permission: { area: 'permissions', label: 'quyền' },
  season: { area: 'catalog', label: 'mùa' },
  market_segment: { area: 'catalog', label: 'phân khúc thị trường' },
  star_tier: { area: 'catalog', label: 'hạng sao' },
  country: { area: 'catalog', label: 'quốc gia' },
  administrative_area: { area: 'catalog', label: 'khu vực hành chính' },
  department: { area: 'catalog', label: 'bộ phận' },
  contract_kind: { area: 'catalog', label: 'loại hợp đồng' },
  vehicle_type: { area: 'catalog', label: 'loại xe' },
  visa_type: { area: 'catalog', label: 'loại visa' },
  supplier: { area: 'suppliers', label: 'nhà cung cấp' },
  supplier_contact: { area: 'suppliers', label: 'liên hệ nhà cung cấp' },
  hotel: { area: 'suppliers', label: 'khách sạn' },
  room_type: { area: 'suppliers', label: 'hạng phòng' },
  restaurant: { area: 'suppliers', label: 'nhà hàng' },
  menu_package: { area: 'suppliers', label: 'gói menu' },
  attraction: { area: 'suppliers', label: 'điểm tham quan' },
  ticket_type: { area: 'suppliers', label: 'loại vé' },
  vehicle_route: { area: 'suppliers', label: 'tuyến xe' },
  visa_service: { area: 'suppliers', label: 'dịch vụ visa' },
  partner_agent: { area: 'suppliers', label: 'đối tác đại lý' },
  partner_service_restriction: { area: 'suppliers', label: 'hạn chế dịch vụ của đối tác' },
  price_contract: { area: 'price_sheets', label: 'hợp đồng giá' },
  contract_addendum: { area: 'price_sheets', label: 'phụ lục hợp đồng' },
  service_price: { area: 'price_sheets', label: 'giá dịch vụ' },
  price_sheet: { area: 'price_sheets', label: 'bảng giá' },
  pricing_rule: { area: 'rules', label: 'quy tắc giá' },
  pricing_rule_condition: { area: 'rules', label: 'điều kiện quy tắc giá' },
  pricing_rule_application: { area: 'rules', label: 'áp dụng quy tắc giá' },
  quotation: { area: 'quotes', label: 'báo giá' },
  quotation_item: { area: 'quotes', label: 'dòng báo giá' },
  quotation_option: { area: 'quotes', label: 'phương án báo giá' },
  quotation_option_item: { area: 'quotes', label: 'dòng của phương án' },
  quotation_pax_tier: { area: 'quotes', label: 'bậc số khách' },
  quotation_term: { area: 'quotes', label: 'điều khoản báo giá' },
  quotation_draft: { area: 'quotes', label: 'bản nháp báo giá' },
  tour: { area: 'quotes', label: 'tour' },
  tour_day: { area: 'quotes', label: 'ngày tour' },
  tour_item: { area: 'quotes', label: 'dịch vụ trong tour' },
  tour_request: { area: 'quotes', label: 'yêu cầu tour' },
};

/** Các bảng thuộc một khu vực (để lọc trong SQL). `system` = mọi bảng không có trong danh sách. */
export function entitiesOf(area: AuditArea): { in?: string[]; notIn?: string[] } {
  const names = Object.keys(ENTITIES);
  return area === 'system' ? { notIn: names } : { in: names.filter((n) => ENTITIES[n]?.area === area) };
}

const VERB: Record<string, string> = { INSERT: 'tạo', UPDATE: 'sửa', DELETE: 'xoá' };
/** Không bao giờ đưa ra màn hình. */
const SECRET = new Set(['passwordHash', 'password', 'token', 'tokenHash', 'resetToken']);
/** Cột kỹ thuật, đổi liên tục, không mang nghĩa nghiệp vụ. */
const NOISE = new Set(['id', 'createdAt', 'updatedAt', 'updatedBy', 'createdBy']);
const FIELD_LABELS: Record<string, string> = {
  name: 'Tên',
  code: 'Mã',
  status: 'Trạng thái',
  email: 'Email',
  firstName: 'Tên',
  middleName: 'Tên đệm',
  lastName: 'Họ',
  employeeCode: 'Mã NV',
  validFrom: 'Hiệu lực từ',
  validTo: 'Hiệu lực đến',
  unitPrice: 'Giá',
  offerPrice: 'Giá offer',
  isActive: 'Đang dùng',
  disabled: 'Đã tắt',
  note: 'Ghi chú',
  description: 'Mô tả',
  contractNumber: 'Số HĐ',
  effect: 'Loại',
};

/** Tên tra theo id cho các bảng nối (vai trò, quyền, người, bộ phận) — trống thì hiện `#id`. */
export interface AuditNames {
  roles: Map<number, string>;
  permissions: Map<number, string>;
  users: Map<number, string>;
  departments: Map<number, string>;
}
export const NO_NAMES: AuditNames = {
  roles: new Map(),
  permissions: new Map(),
  users: new Map(),
  departments: new Map(),
};

/** Id cần tra tên trong JSON của dòng nhật ký (sau khi đổi sang camelCase). */
export function referencedIds(rows: AuditRow[]) {
  const ids = {
    roles: new Set<number>(),
    permissions: new Set<number>(),
    users: new Set<number>(),
    departments: new Set<number>(),
  };
  for (const row of rows) {
    if (!JOIN_TARGETS[row.entityName]) continue;
    const d = { ...normalize(row.oldData), ...normalize(row.newData) };
    if (typeof d.roleId === 'number') ids.roles.add(d.roleId);
    if (typeof d.permissionId === 'number') ids.permissions.add(d.permissionId);
    if (typeof d.userId === 'number') ids.users.add(d.userId);
    if (typeof d.departmentId === 'number') ids.departments.add(d.departmentId);
  }
  return {
    roles: [...ids.roles],
    permissions: [...ids.permissions],
    users: [...ids.users],
    departments: [...ids.departments],
  };
}

const nameOf = (map: Map<number, string>, id: unknown) =>
  (typeof id === 'number' && map.get(id)) || `#${text(id)}`;

/** Đối tượng đọc được cho bảng nối, vd "Sale · quotation.manage", "Trần Thu Hà · vai trò Sale". */
const JOIN_TARGETS: Record<string, (d: Record<string, unknown>, n: AuditNames) => string> = {
  role_permission: (d, n) => `${nameOf(n.roles, d.roleId)} · ${nameOf(n.permissions, d.permissionId)}`,
  user_role: (d, n) => `${nameOf(n.users, d.userId)} · vai trò ${nameOf(n.roles, d.roleId)}`,
  user_department: (d, n) => `${nameOf(n.users, d.userId)} · ${nameOf(n.departments, d.departmentId)}`,
  user_permission: (d, n) =>
    `${nameOf(n.users, d.userId)} · ${d.effect === 'REVOKE' ? 'bớt' : 'cho thêm'} ${nameOf(n.permissions, d.permissionId)}`,
};
const TARGET_KEYS = ['name', 'contractNumber', 'addendumNumber', 'code', 'employeeCode', 'email', 'title'];

const camel = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

function normalize(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  return Object.fromEntries(
    Object.entries(data as Record<string, unknown>)
      .map(([k, v]) => [camel(k), v] as const)
      .filter(([k]) => !SECRET.has(k)),
  );
}

function text(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value as string | number);
}

export interface AuditRow {
  id: number;
  userId: number | null;
  actorName: string | null;
  entityName: string;
  recordId: number;
  action: string;
  oldData: unknown;
  newData: unknown;
  createdAt: Date | string;
}

export interface AuditEntry {
  id: number;
  at: string;
  actorId: number | null;
  actorName: string | null;
  area: AuditArea;
  entity: string;
  action: string;
  target: string;
  changes: { field: string; before?: string; after?: string }[];
}

export function toAuditEntry(row: AuditRow, names: AuditNames = NO_NAMES): AuditEntry {
  const meta = ENTITIES[row.entityName] ?? { area: 'system' as const, label: row.entityName };
  const before = normalize(row.oldData);
  const after = normalize(row.newData);
  const both = { ...before, ...after };
  const key = TARGET_KEYS.find((k) => both[k] !== undefined && both[k] !== null && both[k] !== '');
  const fullName = [both.lastName, both.middleName, both.firstName]
    .filter((v) => typeof v === 'string' && v.trim())
    .join(' ');
  const person =
    row.entityName === 'app_user' && fullName
      ? `${fullName}${both.employeeCode ? ` (${text(both.employeeCode)})` : ''}`
      : undefined;
  const join = JOIN_TARGETS[row.entityName];
  const target = join ? join(both, names) : (person ?? (key ? text(both[key]) : `#${row.recordId}`));

  const changed =
    row.action === 'UPDATE'
      ? Object.keys(both).filter((k) => !NOISE.has(k) && text(before[k]) !== text(after[k]))
      : [];
  // Chỉ đổi lần đăng nhập gần nhất = một lần đăng nhập, không phải "sửa người dùng".
  if (row.entityName === 'app_user' && changed.length === 1 && changed[0] === 'lastLoginAt')
    return base('đăng nhập', []);

  const changes = changed
    .filter((k) => k !== 'lastLoginAt')
    .slice(0, 12)
    .map((k) => ({ field: FIELD_LABELS[k] ?? k, before: text(before[k]), after: text(after[k]) }));
  return base(`${VERB[row.action] ?? row.action.toLowerCase()} ${meta.label}`, changes);

  function base(action: string, list: AuditEntry['changes']): AuditEntry {
    return {
      id: row.id,
      at: new Date(row.createdAt).toISOString(),
      actorId: row.userId,
      actorName: row.actorName,
      area: meta.area,
      entity: row.entityName,
      action,
      target,
      changes: list,
    };
  }
}
