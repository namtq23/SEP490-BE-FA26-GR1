import { z } from 'zod';

type Json = Record<string, unknown>;

/** Từ khoá ràng buộc mà strict mode không nhận hoặc nhận không đầy đủ — bỏ, zod kiểm lại sau khi nhận. */
const DROP = new Set([
  'default',
  'format',
  'pattern',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
]);

/**
 * zod → JSON Schema cho Structured Outputs ở chế độ strict: mọi object có `additionalProperties: false`
 * và mọi thuộc tính đều `required` (trường không bắt buộc khai báo bằng `.nullable()`, không dùng `.optional()`).
 */
export function toStrictJsonSchema(schema: z.ZodType): Json {
  const raw = z.toJSONSchema(schema, { target: 'draft-7', unrepresentable: 'any' }) as Json;
  delete raw.$schema;
  return strictify(raw) as Json;
}

function strictify(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictify);
  if (!node || typeof node !== 'object') return node;
  const out: Json = {};
  for (const [k, v] of Object.entries(node as Json)) {
    if (DROP.has(k) && typeof v !== 'object') continue;
    out[k] = k === 'properties' ? strictifyProps(v as Json) : strictify(v);
  }
  if (out.type === 'object' || (Array.isArray(out.type) && out.type.includes('object'))) {
    const props = (out.properties ?? {}) as Json;
    out.properties = props;
    out.required = Object.keys(props);
    out.additionalProperties = false;
  }
  return out;
}

/** `properties` là bảng tên → schema: không lọc tên trùng từ khoá (vd thuộc tính tên `format`). */
function strictifyProps(props: Json): Json {
  const out: Json = {};
  for (const [k, v] of Object.entries(props)) out[k] = strictify(v);
  return out;
}
