import { EMBEDDING_DIMENSIONS } from '../ai-client.js';

type Json = Record<string, unknown>;

/**
 * Giá trị tối thiểu đúng JSON Schema strict (đã bỏ min/max): null nếu được phép, chuỗi rỗng, mảng rỗng,
 * số 1 (qua được cả min 0 lẫn min 1), enum lấy giá trị đầu. Dùng cho schema chưa có câu trả lời giả riêng.
 */
export function minimalValue(schema: unknown, defs: Json = {}): unknown {
  if (!schema || typeof schema !== 'object') return null;
  const s = schema as Json;
  if (typeof s.$ref === 'string') {
    const name = s.$ref.split('/').at(-1)!;
    return minimalValue(defs[name], defs);
  }
  if ('const' in s) return s.const;
  const variants = (s.anyOf ?? s.oneOf) as unknown[] | undefined;
  if (variants?.length) {
    const nullable = variants.find((v) => (v as Json)?.type === 'null');
    return nullable ? null : minimalValue(variants[0], defs);
  }
  if (Array.isArray(s.enum)) return s.enum.includes(null) ? null : s.enum[0];
  const types = Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
  if (types.includes('null')) return null;
  switch (types[0]) {
    case 'object': {
      const props = (s.properties ?? {}) as Json;
      return Object.fromEntries(Object.entries(props).map(([k, v]) => [k, minimalValue(v, defs)]));
    }
    case 'array':
      return [];
    case 'string':
      return '';
    case 'integer':
    case 'number':
      return 1;
    case 'boolean':
      return false;
    default:
      return null;
  }
}

/** Định nghĩa dùng chung trong schema (draft-7: `definitions`, 2020-12: `$defs`). */
export function schemaDefs(schema: Json): Json {
  return { ...((schema.definitions as Json) ?? {}), ...((schema.$defs as Json) ?? {}) };
}

/** Vector xác định từ nội dung (túi từ băm vào 1536 chiều): văn bản giống nhau cho cosine cao. */
export function hashEmbedding(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  const words = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  for (const w of words) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619);
    v[Math.abs(h) % EMBEDDING_DIMENSIONS]! += 1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}
