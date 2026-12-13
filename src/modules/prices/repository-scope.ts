/** Scope is derived from authenticated DB memberships, never from query parameters. */
export function repositoryCategories(access: { roles: string[]; departments: string[] }): string[] | null {
  if (access.roles.some((role) => ['SALE', 'QUAN_TRI', 'TONG_QUAN', 'TRUONG_BP_SALE'].includes(role))) return null;
  const byDepartment: Record<string, string[]> = {
    LUU_TRU: ['ACCOMMODATION'],
    XE_VISA: ['TRANSPORT', 'VISA'],
    NHA_HANG_CANH_DIEM: ['DINING', 'ATTRACTION'],
  };
  if (!access.roles.some((role) => ['NHAN_VIEN_GIA', 'QUAN_LY'].includes(role))) return [];
  return [...new Set(access.departments.flatMap((code) => byDepartment[code] ?? []))];
}
