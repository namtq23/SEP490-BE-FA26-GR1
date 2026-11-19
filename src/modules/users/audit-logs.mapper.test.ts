import { describe, expect, it } from 'vitest';
import { entitiesOf, referencedIds, toAuditEntry, type AuditRow } from './audit-logs.mapper.js';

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

  it('bảng nối hiện tên thật thay vì #id; quyền riêng thuộc khu vực Vai trò & quyền', () => {
    const names = {
      roles: new Map([[4, 'Sale']]),
      permissions: new Map([[15, 'rule.view']]),
      users: new Map([[9, 'Trần Thu Hà']]),
      departments: new Map([[2, 'Lưu trú']]),
    };
    expect(
      toAuditEntry(
        row({ entityName: 'role_permission', action: 'INSERT', newData: { role_id: 4, permission_id: 15 } }),
        names,
      ),
    ).toMatchObject({ area: 'permissions', target: 'Sale · rule.view' });
    expect(
      toAuditEntry(
        row({ entityName: 'user_role', action: 'DELETE', oldData: { user_id: 9, role_id: 4 } }),
        names,
      ).target,
    ).toBe('Trần Thu Hà · vai trò Sale');
    expect(
      toAuditEntry(
        row({
          entityName: 'user_permission',
          action: 'INSERT',
          newData: { user_id: 9, permission_id: 15, effect: 'REVOKE' },
        }),
        names,
      ),
    ).toMatchObject({
      area: 'permissions',
      action: 'tạo quyền riêng của người dùng',
      target: 'Trần Thu Hà · bớt rule.view',
    });
    // Thiếu tên → vẫn có id để lần theo.
    expect(
      toAuditEntry(
        row({ entityName: 'user_department', action: 'INSERT', newData: { user_id: 1, department_id: 3 } }),
      ).target,
    ).toBe('#1 · #3');
    expect(
      referencedIds([
        row({ entityName: 'role_permission', newData: { role_id: 4, permission_id: 15 } }),
        row({ entityName: 'season', newData: { id: 3 } }),
      ]),
    ).toEqual({ roles: [4], permissions: [15], users: [], departments: [] });
  });

  it('lọc theo khu vực: danh sách bảng; system = mọi bảng không thuộc khu vực nào', () => {
    expect(entitiesOf('users').in).toEqual(['app_user', 'user_role', 'user_department']);
    expect(entitiesOf('system').notIn).toContain('app_user');
  });
});
