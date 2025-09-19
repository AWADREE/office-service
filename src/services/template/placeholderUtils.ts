export function flatten(obj: any, prefix = "", out: Record<string, any> = {}) {
  if (obj == null) return out;
  if (typeof obj !== "object" || obj instanceof Date || Buffer.isBuffer(obj)) {
    if (prefix) out[prefix] = obj; // root primitives with no prefix are unlikely
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      !(v instanceof Date) &&
      !Buffer.isBuffer(v)
    ) {
      flatten(v, key, out);
    } else {
      out[key] = v;
    }
  }
  return out;
}
