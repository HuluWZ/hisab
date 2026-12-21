import { ExternalServiceError } from "../core/errors";

// Free exchange-rate API (no key). The rate is indicative, not the National Bank of Ethiopia's official rate,
// so every conversion stores the rate and its source, and the owner can override it per entry.

const cache = new Map<string, { rate: number; at: number }>();

export async function etbPer(currency: string): Promise<{ rate: number; source: string }> {
  const cur = currency.toUpperCase();
  if (cur === "ETB") return { rate: 1, source: "identity" };
  if (!/^[A-Z]{3}$/.test(cur)) throw new ExternalServiceError("Exchange rate", `"${currency}" is not a currency code`);
  const hit = cache.get(cur);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return { rate: hit.rate, source: "open.er-api.com (cached)" };
  const res = await fetch(`https://open.er-api.com/v6/latest/${cur}`, { signal: AbortSignal.timeout(10_000) });
  const body: any = res.ok ? await res.json().catch(() => null) : null;
  const rate = body?.rates?.ETB;
  if (typeof rate !== "number") throw new ExternalServiceError("Exchange rate", `no ETB rate for ${cur}`);
  cache.set(cur, { rate, at: Date.now() });
  return { rate, source: "open.er-api.com" };
}
