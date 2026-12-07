import { TICKER_TO_COINGECKO, TICKER_TO_DEX, type DexSource } from "@/lib/tokens";
import { withFetchTimeout } from "@/lib/fetchWithTimeout";

const coingeckoFetch = withFetchTimeout(8_000);
const dexFetch = withFetchTimeout(8_000);

interface PriceEntry {
  usd: number;
  usd_24h_change: number;
}

interface CacheEntry {
  price: PriceEntry;
  expiresAt: number;
}

// Keyed by CoinGecko id (not by the caller's ticker list) so that any two
// requests sharing a token reuse the same cached value regardless of what
// else was requested alongside it — the old per-request-combo cache key
// almost never hit, which meant nearly every page load re-fetched from
// CoinGecko and made rate-limit failures far more likely than they needed
// to be.
const priceCache = new Map<string, CacheEntry>();
const CACHE_TTL = 60_000;
// simple/price takes many ids per call; fewer, bigger calls mean fewer 429s.
const BATCH_SIZE = 100;

async function fetchBatch(ids: string[]): Promise<Record<string, PriceEntry> | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await coingeckoFetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(",")}&vs_currencies=usd&include_24hr_change=true`
      );
      if (res.ok) return await res.json();
      // 429 (rate limit) and 5xx are exactly the transient failures worth
      // retrying once before giving up on this batch.
      if (attempt === 0) await new Promise((r) => setTimeout(r, 750));
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 750));
    }
  }
  return null;
}

// Ticker → CoinGecko id for every ticker that has one, static or discovered.
// Exported so callers (e.g. the token detail page via /api/prices) can render
// the chart and market stats for a newly bought token the same way its price
// already gets resolved, instead of only for tokens hardcoded in TOKEN_META.
export async function resolveGeckoIds(tickersInput: string[]): Promise<Map<string, string>> {
  const tickers = tickersInput.map((t) => t.trim().toUpperCase());
  const idsForTicker = new Map<string, string>();
  for (const t of tickers) {
    const id = TICKER_TO_COINGECKO[t];
    if (id) idsForTicker.set(t, id);
  }

  // A ticker not in the static TOKEN_META map (a school just bought
  // something new) gets its CoinGecko id discovered here, then folded into
  // the exact same batched/retried/cached fetch below as every statically
  // mapped ticker. This used to run through a separate, simpler price fetch
  // in gecko-search.ts with no retry and no persistent cache — reliable for
  // an established ticker (this file's fetchBatch retries once and caches
  // for CACHE_TTL) but not for a freshly discovered one, which silently
  // re-hit CoinGecko from scratch on every single call and had no fallback
  // if that one attempt got rate-limited. That's exactly why only recently
  // opened positions kept intermittently showing no price.
  // DexScreener-priced tickers (TOKEN_META.dex) are deliberately left out:
  // searching CoinGecko by their symbol is exactly how a same-ticker coin
  // got priced in their place.
  const unmappedTickers = tickers.filter((t) => !idsForTicker.has(t) && !TICKER_TO_DEX[t]);
  if (unmappedTickers.length > 0) {
    const { resolveGeckoId } = await import("@/lib/gecko-search");
    for (const t of unmappedTickers) {
      const resolved = await resolveGeckoId(t);
      if (resolved) idsForTicker.set(t, resolved.geckoId);
    }
  }
  return idsForTicker;
}

// DexScreener pair prices for tokens with no (correct) CoinGecko listing —
// see TOKEN_META.dex. Cached in priceCache under dexCacheKey() with the same
// TTL and stale-over-failure rules as the CoinGecko path.
type DexPair = {
  pairAddress: string;
  baseToken?: { address: string };
  priceUsd?: string;
  priceChange?: { h24?: number };
  liquidity?: { usd?: number };
};

function dexCacheKey(src: DexSource): string {
  return `dex:${src.chainId}:${src.pairAddress.toLowerCase()}`;
}

function cacheDexPair(src: DexSource, pair: DexPair): boolean {
  const usd = Number(pair.priceUsd);
  if (!(usd > 0)) return false;
  priceCache.set(dexCacheKey(src), {
    price: { usd, usd_24h_change: pair.priceChange?.h24 ?? 0 },
    expiresAt: Date.now() + CACHE_TTL,
  });
  return true;
}

async function fetchDexPrices(sources: DexSource[]): Promise<void> {
  const byChain = new Map<string, DexSource[]>();
  for (const src of sources) byChain.set(src.chainId, [...(byChain.get(src.chainId) ?? []), src]);

  const unpriced: DexSource[] = [];
  for (const [chainId, chainSources] of byChain) {
    // DexScreener takes up to 30 pair addresses per call.
    for (let i = 0; i < chainSources.length; i += 30) {
      const slice = chainSources.slice(i, i + 30);
      let pairs: DexPair[] = [];
      try {
        const res = await dexFetch(`https://api.dexscreener.com/latest/dex/pairs/${chainId}/${slice.map((s) => s.pairAddress).join(",")}`);
        if (res.ok) pairs = ((await res.json()) as { pairs?: DexPair[] | null }).pairs ?? [];
      } catch {}
      const byAddr = new Map(pairs.map((p) => [p.pairAddress.toLowerCase(), p]));
      for (const src of slice) {
        const pair = byAddr.get(src.pairAddress.toLowerCase());
        if (!pair || !cacheDexPair(src, pair)) unpriced.push(src);
      }
    }
  }

  // A pinned pair can vanish (liquidity pulled, pool migrated) — fall back
  // to the token's most-liquid pair rather than going unpriced.
  for (const src of unpriced) {
    if (!src.tokenAddress) {
      console.warn("[prices] DexScreener has no price for pair", src.chainId, src.pairAddress);
      continue;
    }
    try {
      const res = await dexFetch(`https://api.dexscreener.com/tokens/v1/${src.chainId}/${src.tokenAddress}`);
      const pairs = res.ok ? ((await res.json()) as DexPair[] | null) ?? [] : [];
      const best = pairs
        .filter((p) => p.baseToken?.address.toLowerCase() === src.tokenAddress!.toLowerCase())
        .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
      if (best && cacheDexPair(src, best)) {
        console.warn(`[prices] pinned pair ${src.pairAddress} unavailable, priced ${src.tokenAddress} from ${best.pairAddress}`);
      } else {
        console.warn("[prices] DexScreener has no price for token", src.chainId, src.tokenAddress);
      }
    } catch {
      console.warn("[prices] DexScreener token lookup failed for", src.chainId, src.tokenAddress);
    }
  }
}

export async function getPricesForTickers(
  tickersInput: string[]
): Promise<Record<string, { usd: number; usd_24h_change: number }>> {
  const idsForTicker = await resolveGeckoIds(tickersInput);

  const now = Date.now();
  const allIds = [...new Set(idsForTicker.values())];
  const staleIds = allIds.filter((id) => {
    const cached = priceCache.get(id);
    return !cached || now >= cached.expiresAt;
  });

  if (staleIds.length > 0) {
    const batches: string[][] = [];
    for (let i = 0; i < staleIds.length; i += BATCH_SIZE) {
      batches.push(staleIds.slice(i, i + BATCH_SIZE));
    }

    // One after another, not in parallel: CoinGecko's free tier rate-limits
    // bursts, and parallel batches on a cold instance were getting 429s,
    // leaving whole groups of tokens unpriced for that cycle.
    const batchResults: Array<Record<string, PriceEntry> | null> = [];
    for (const batch of batches) batchResults.push(await fetchBatch(batch));

    batches.forEach((batch, i) => {
      const data = batchResults[i];
      if (!data) {
        // Whole batch failed even after a retry — leave any existing cache
        // entries as-is (stale but real) rather than wiping them out. A
        // position briefly showing yesterday's price beats it showing $0.
        console.warn("[prices] CoinGecko batch failed, serving stale/no data for:", batch.join(","));
        return;
      }
      for (const id of batch) {
        // CoinGecko's simple/price can return the id key present but with
        // no "usd" field (or a literal 0) for a thinly-traded/newly-listed
        // coin during a brief data gap — most visible on a token bought a
        // few days ago, since an established one rarely hits this. Treating
        // that as a real $0 quote used to bake a false price straight into
        // the cache for a full CACHE_TTL, which every school holding that
        // token would then see as a genuine "-100%" position for up to a
        // minute. Require an actual positive number before trusting it;
        // anything else is handled exactly like the id being absent —
        // leave whatever's already cached alone.
        const usd = data[id]?.usd;
        if (typeof usd === "number" && usd > 0) {
          priceCache.set(id, {
            price: { usd, usd_24h_change: data[id].usd_24h_change ?? 0 },
            expiresAt: now + CACHE_TTL,
          });
        }
      }
    });
  }

  const dexTickers = [...new Set(tickersInput.map((t) => t.trim().toUpperCase()))].filter((t) => TICKER_TO_DEX[t]);
  const dexKey = (t: string) => dexCacheKey(TICKER_TO_DEX[t]);
  const staleDex = dexTickers.filter((t) => {
    const cached = priceCache.get(dexKey(t));
    return !cached || now >= cached.expiresAt;
  });
  if (staleDex.length > 0) await fetchDexPrices(staleDex.map((t) => TICKER_TO_DEX[t]));

  const prices: Record<string, { usd: number; usd_24h_change: number }> = {};
  for (const [ticker, id] of idsForTicker) {
    const cached = priceCache.get(id);
    if (cached) prices[ticker] = cached.price;
  }
  for (const t of dexTickers) {
    const cached = priceCache.get(dexKey(t));
    if (cached) prices[t] = cached.price;
  }

  return prices;
}
