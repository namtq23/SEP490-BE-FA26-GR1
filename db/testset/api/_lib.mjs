// Dùng chung cho các bước testset gọi API thật (45_, 50_…): đăng nhập tài khoản dev, gọi API, tra id trong DB (chỉ đọc).
import pg from 'pg';

export const API = process.env.TESTSET_API_URL ?? 'http://localhost:3000/api/v1';
const PASSWORD = 'Dev@123456';
export const db = new pg.Client({ connectionString: process.env.DATABASE_URL });

const tokens = {};
async function login(user) {
  if (tokens[user]) return tokens[user];
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ login: user, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`Đăng nhập ${user} thất bại (${res.status}) — API ${API} có chạy không?`);
  tokens[user] = (await res.json()).accessToken;
  return tokens[user];
}

export async function api(user, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await login(user)}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok)
    throw new Error(`${user} ${method} ${path} → ${res.status} ${data?.message ?? ''} ${JSON.stringify(data?.details ?? '')}`);
  return data;
}

/** Một id duy nhất từ câu SELECT id …; báo lỗi rõ khi không thấy hoặc thấy nhiều. */
export async function one(sql, params, what) {
  const { rows } = await db.query(sql, params);
  if (rows.length !== 1) throw new Error(`Không tìm thấy duy nhất ${what} (${rows.length})`);
  return Number(rows[0].id);
}
export const idByCode = (table, code) => one(`SELECT id FROM bbk_travel.${table} WHERE code = $1`, [code], `${table} ${code}`);
export const supplierId = (code) => idByCode('supplier', code);
export const userId = (code) =>
  one('SELECT id FROM bbk_travel.app_user WHERE employee_code = $1', [code], `user ${code}`);
