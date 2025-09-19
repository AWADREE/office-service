export function flatten(obj, prefix = "", out = {}) {
  if (obj == null) return out;
  if (typeof obj !== "object" || obj instanceof Date || Buffer.isBuffer(obj)) {
    if (prefix) out[prefix] = obj;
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
