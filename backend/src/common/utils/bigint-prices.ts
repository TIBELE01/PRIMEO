// Conversion des prix BIGINT (annonces) en number — voir database/prisma.service.ts
const BIGINT_PRICE_KEYS = new Set(['pricePerNight', 'pricePerMonth', 'priceSale']);

export function normalizeBigIntPrices<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = normalizeBigIntPrices(value[i], depth + 1);
    return value;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    if (typeof v === 'bigint') {
      if (BIGINT_PRICE_KEYS.has(key)) obj[key] = Number(v);
    } else if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
      obj[key] = normalizeBigIntPrices(v, depth + 1);
    }
  }
  return value;
}
