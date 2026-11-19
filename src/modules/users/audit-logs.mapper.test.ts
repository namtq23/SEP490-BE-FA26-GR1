import { describe, expect, it } from 'vitest';
import { entitiesOf, toAuditEntry, type AuditRow } from './audit-logs.mapper.js';

const row = (patch: Partial<AuditRow>): AuditRow => ({
  id: 1,
  userId: 4,
  actorName: 'Đỗ Minh Quân',
  entityName: 'app_user',
  recordId: 7,
  action: 'UPDATE',
  oldData: null,
  newData: null,
  createdAt: '2026-11-19T05:00:00.000Z',
  ...patch,
});

describe('nhật ký Quản trị — diễn giải audit_log', () => {
  it('sửa người dùng: đối tượng là họ tên + mã NV, chỉ liệt kê trường đổi, không lộ mật khẩu', () => {
    const e = toAuditEntry(
      row({
        oldData: {
          first_name: 'Lan',
          last_name: 'Nguyễn',
          employee_code: 'BBK-0016',
          status: 'ACTIVE',
          password_hash: 'x',
        },
        newData: {
          first_name: 'Lan',
          last_name: 'Nguyễn',
          employee_code: 'BBK-0016',
          status: 'INACTIVE',
          password_hash: 'y',
        },
      }),
    );
    expect(e).toMatchObject({ area: 'users', action: 'sửa người dùng', target: 'Nguyễn Lan (BBK-0016)' });
    expect(e.changes).toEqual([{ field: 'Trạng thái', before: 'ACTIVE', after: 'INACTIVE' }]);
  });

  it('chỉ đổi last_login_at → "đăng nhập"', () => {
    const e = toAuditEntry(
      row({
        oldData: { firstName: 'Quân', middleName: 'Minh', lastName: 'Đỗ', lastLoginAt: null },
        newData: {
          firstName: 'Quân',
          middleName: 'Minh',
          lastName: 'Đỗ',
          lastLoginAt: '2026-11-19T05:00:00Z',
        },
      }),
    );
    expect(e.action).toBe('đăng nhập');
    expect(e.target).toBe('Đỗ Minh Quân');
    expect(e.changes).toEqual([]);
  });

  it('tạo/xoá: động từ theo hành động, khu vực theo bảng; bảng lạ → system', () => {
    expect(
      toAuditEntry(row({ entityName: 'season', action: 'INSERT', newData: { name: 'Tết 2027' } })),
    ).toMatchObject({ area: 'catalog', action: 'tạo mùa', target: 'Tết 2027' });
    expect(toAuditEntry(row({ entityName: 'reference_no', action: 'DELETE', recordId: 9 }))).toMatchObject({
      area: 'system',
      action: 'xoá reference_no',
      target: '#9',
    });
  });

  it('lọc theo khu vực: danh sách bảng; system = mọi bảng không thuộc khu vực nào', () => {
    expect(entitiesOf('users').in).toEqual(['app_user', 'user_role', 'user_department']);
    expect(entitiesOf('system').notIn).toContain('app_user');
  });
});
