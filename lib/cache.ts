import { unstable_cache } from "next/cache";
import { fetchSheetsData, SchoolRowWithHoldings } from "./sheets";
import { TICKER_TO_COINGECKO } from "./tokens";
import { SchoolRow } from "./types";
import { isDataCollectionPaused, getSchoolsSnapshot, saveSchoolsSnapshot } from "./data-collection-store";
import { getPositionsBySchool, computeSchoolFromPositions, computeSchoolFromHoldings } from "./positions";
import { getPricesForTickers } from "./prices";
import { SEASON_START_NAV_USD, SEASON_START_NAV_ETH, SEASON_START_ETH_USD, inceptionBaselineForYear, getSchools2526 } from "./seasonBaseline";
import { HYPERLIQUID_VAULT_POSITIONS } from "./hyperliquidVaults";
import { getVaultUserEquityUsd } from "./hyperliquid";
import { SCHOOL_NAMES, isActiveSchool } from "./schoolData";

export type { SchoolRowWithHoldings } from "./sheets";

export interface SchoolsCache {
  schools: SchoolRowWithHoldings[];
  sinceInceptionSchools: SchoolRow[];
  schools2526: SchoolRow[];
  schools2425: SchoolRow[];
  schools2324: SchoolRow[];
  daoReturnEth2526: number | null;
  daoReturnEthAllTime: number | null;
  daoReturnEth2425: number | null;
  daoReturnEth2324: number | null;
  fetchedAt: string;
  totalNAV: number;
  avgUsdReturn: number;
  avgEthReturn: number;
  avgDeployed: number;
  tokenToSchools: Record<string, string[]>;
  // Each school's "Sub DAO Opening" year from its sheet tab, which picks its
  // inception-cohort baseline (inceptionBaselineForYear). Exposed so the
  // monthly reports can recompute Since Inception as of a past date.
  // Optional: snapshots saved before this field existed don't have it.
  subDaoOpeningYearByName?: Record<string, number | null>;
  // Last live CoinGecko quote seen for each ticker, carried from snapshot to
  // snapshot. When a price fetch fails (rate limit on a cold instance), a
  // token is valued at its last real price instead of at its purchase price,
  // which made schools whose tokens had fallen show huge false gains (NYU
  // read +90% ETH on 2026-11-11). Optional: older snapshots don't have it.
  lastPrices?: PriceMap;
}

type PriceMap = Record<string, { usd: number; usd_24h_change: number }>;

export interface PricesCache {
  prices: Record<string, { usd: number; usd_24h_change: number }>;
  fetchedAt: string;
}

// A school's USD/ETH return since each position's own purchase date
// conflates all-time return with season return (a position bought in 2023
// and still held would show its 2023-to-now return on the "Current Season"
// panel). When we have a season-start NAV baseline for this school, use
// season-to-date NAV growth instead — conceptually correct, and sidesteps
// CoinGecko's 365-day historical-price limit for older positions entirely
// (SEASON_START_ETH_USD was provided directly, not fetched).
function applySeasonBaselineReturn(row: SchoolRowWithHoldings, ethPriceUsdNow: number): SchoolRowWithHoldings {
  const baselineNavUsd = SEASON_START_NAV_USD[row.name];
  if (baselineNavUsd == null || baselineNavUsd <= 0) return row;

  const usdReturn = ((row.nav - baselineNavUsd) / baselineNavUsd) * 100;
  // The school's own fixed ETH baseline (SEASON_START_NAV_ETH) if given,
  // else derived from the USD baseline — both are fixed values either way,
  // never a live fetch.
  const baselineNavEth = SEASON_START_NAV_ETH[row.name] ?? (baselineNavUsd / SEASON_START_ETH_USD);
  const currentNavEth = ethPriceUsdNow > 0 ? row.nav / ethPriceUsdNow : null;
  const ethReturn = currentNavEth !== null ? ((currentNavEth - baselineNavEth) / baselineNavEth) * 100 : row.ethReturn;

  return { ...row, usdReturn, ethReturn };
}

// Two independent sources can override a school's sheet-trusted current-
// season row, in priority order:
//   1. Admin-entered `positions` table rows (highest priority — an explicit
//      manual override, including per-position purchase price).
//   2. This school's own parsed holdings — NAV is always recomputed from
//      live prices when holdings data exists (more current than whatever
//      the sheet last synced, and robust to the LEADERBOARD tab's aggregate
//      cells breaking), and USD/ETH return is season-baseline-derived
//      whenever we have a baseline for that school (applySeasonBaselineReturn
//      above), else falls back to a since-purchase calculation.
// A school with holdings data missing entirely (fetch failure) passes
// through with whatever the sheet produced. Rank is always recomputed
// across the full merged list so every school sorts on one consistent basis.
async function applyInternallyComputedSchools(
  schools: SchoolRowWithHoldings[],
  lastPrices: PriceMap,
): Promise<{ schools: SchoolRowWithHoldings[]; prices: PriceMap }> {
  // Only active schools — a retired school (not in SCHOOL_NAMES) can still
  // have positions-table rows, which would otherwise re-add it to the
  // current-season list below.
  const positionsBySchool = Object.fromEntries(
    Object.entries(await getPositionsBySchool()).filter(([name]) => (SCHOOL_NAMES as readonly string[]).includes(name))
  );
  const needsComputedNav = schools.filter(
    (s) => (s.holdings?.length ?? 0) > 0 && !positionsBySchool[s.name]
  );

  if (Object.keys(positionsBySchool).length === 0 && needsComputedNav.length === 0) {
    return { schools, prices: lastPrices };
  }

  const allTickers = new Set<string>(["ETH"]);
  for (const positions of Object.values(positionsBySchool)) {
    for (const p of positions) {
      allTickers.add(p.ticker.toUpperCase());
    }
  }
  for (const school of needsComputedNav) {
    for (const h of school.holdings ?? []) {
      allTickers.add(h.ticker.toUpperCase());
    }
  }

  // Schools with a holding that's actually a depositor's slice of a shared
  // Hyperliquid vault (see lib/hyperliquidVaults.ts) need their equity looked
  // up per-user, not priced by ticker like a normal token.
  const vaultLookups: { schoolName: string; ticker: string; vaultAddress: string; userAddress: string }[] = [];
  for (const schoolName of new Set([...needsComputedNav.map((s) => s.name), ...Object.keys(positionsBySchool)])) {
    for (const [ticker, { vaultAddress, userAddress }] of Object.entries(HYPERLIQUID_VAULT_POSITIONS[schoolName] ?? {})) {
      vaultLookups.push({ schoolName, ticker, vaultAddress, userAddress });
    }
  }

  const [livePrices, vaultEquityResults] = await Promise.all([
    getPricesForTickers([...allTickers]),
    Promise.all(vaultLookups.map(async (l) => ({ ...l, usd: await getVaultUserEquityUsd(l.vaultAddress, l.userAddress) }))),
  ]);
  // Any ticker CoinGecko didn't quote this cycle falls back to its last
  // live quote (see SchoolsCache.lastPrices).
  const missingPrices = [...allTickers].filter((t) => !livePrices[t]);
  const filled = missingPrices.filter((t) => lastPrices[t]);
  if (missingPrices.length > 0) {
    console.warn(`[prices] no live quote for ${missingPrices.join(",")}; using last known price for ${filled.length}`);
  }
  const prices: PriceMap = { ...lastPrices, ...livePrices };
  // Falls back to the fixed SEASON_START_ETH_USD reference price (never 0)
  // when CoinGecko's live quote is unavailable — same reasoning as
  // computeSchoolMetrics's own ethPriceUsd fallback (lib/positions.ts).
  // Leaving this at 0 meant applySeasonBaselineReturn's own baseline-
  // relative ETH calc couldn't run (currentNavEth null), so it deferred to
  // row.ethReturn — the exact same fallback computeSinceInceptionSchools's
  // own ethPriceUsdNow==0 case defers to below, making Current Season,
  // Quarterly (which mirrors Current Season by design), and All-Time all
  // collapse to one identical number during any live-price outage.
  const ethPriceUsdNow = prices.ETH?.usd ?? SEASON_START_ETH_USD;

  const vaultEquityBySchool: Record<string, Record<string, number>> = {};
  for (const v of vaultEquityResults) {
    // null means the lookup failed with nothing cached to fall back on —
    // leave it unset so computeSchoolMetrics falls through to tokens*price
    // (today's behavior) rather than asserting a wrong $0.
    if (v.usd == null) continue;
    (vaultEquityBySchool[v.schoolName] ??= {})[v.ticker] = v.usd;
  }

  // Quarterly figures come from a fixed cell in each school's own tab,
  // independent of whichever source ends up driving NAV/return below —
  // preserve them across the override either way.
  const quarterlyByName = new Map(schools.map((s) => [s.name, { quarterlyUsdReturn: s.quarterlyUsdReturn, quarterlyEthReturn: s.quarterlyEthReturn }]));

  const bySchoolName = new Map(schools.map((s) => [s.name, s]));

  for (const school of needsComputedNav) {
    const computed = computeSchoolFromHoldings(school.name, school.holdings ?? [], school.exitedHoldings ?? [], school.nftHoldings ?? [], prices, vaultEquityBySchool[school.name]);
    bySchoolName.set(school.name, applySeasonBaselineReturn(computed, ethPriceUsdNow));
  }
  for (const [schoolName, positions] of Object.entries(positionsBySchool)) {
    // bySchoolName still holds the sheet-sourced row at this point (the
    // override below hasn't run yet) — its nftHoldings is the only place
    // this school's NFT Positions section lives, since the positions table
    // itself has no NFT concept.
    const nftHoldings = bySchoolName.get(schoolName)?.nftHoldings;
    const computed = computeSchoolFromPositions(schoolName, positions, prices, vaultEquityBySchool[schoolName], nftHoldings);
    bySchoolName.set(schoolName, applySeasonBaselineReturn(computed, ethPriceUsdNow));
  }

  for (const s of bySchoolName.values()) {
    const q = quarterlyByName.get(s.name);
    if (q) {
      s.quarterlyUsdReturn ??= q.quarterlyUsdReturn;
      s.quarterlyEthReturn ??= q.quarterlyEthReturn;
    }
  }

  const merged = [...bySchoolName.values()].sort((a, b) => b.ethReturn - a.ethReturn);
  merged.forEach((s, i) => { s.rank = i + 1; });
  return { schools: merged, prices };
}

// Builds the All-Time (Since Inception) panel from the already-live-computed
// `schools` NAV, using each school's inception-cohort baseline (its own
// "Sub DAO Opening" year — see lib/sheets.ts) instead of the LEADERBOARD
// tab's broken "Since Inception" section. Both the baseline ETH amount and
// USD cost are given directly (lib/seasonBaseline.ts), so no historical
// price lookup is needed at all. Schools with no cohort baseline (opening
// year before any known cohort is added, or an unrecognized opening date)
// mirror their Current Season return exactly.
function computeSinceInceptionSchools(
  schools: SchoolRowWithHoldings[],
  openingYearByName: Record<string, number | null>,
  ethPriceUsdNow: number
): SchoolRow[] {
  const rows: SchoolRow[] = schools.map((school) => {
    const baseline = inceptionBaselineForYear(openingYearByName[school.name] ?? null);
    let usdReturn = school.usdReturn;
    let ethReturn = school.ethReturn;

    if (baseline) {
      usdReturn = baseline.usdCost > 0 ? ((school.nav - baseline.usdCost) / baseline.usdCost) * 100 : 0;
      const currentNavEth = ethPriceUsdNow > 0 ? school.nav / ethPriceUsdNow : null;
      ethReturn = currentNavEth !== null && baseline.ethAmount > 0
        ? ((currentNavEth - baseline.ethAmount) / baseline.ethAmount) * 100
        : school.ethReturn;
    }

    return {
      rank: 0, // reassigned below
      name: school.name,
      slug: school.slug,
      nav: school.nav,
      usdReturn,
      ethReturn,
      avgEntryFdv: 0,
      pctDeployed: school.pctDeployed,
    };
  });

  rows.sort((a, b) => b.ethReturn - a.ethReturn);
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

// Last line of defense against a transient upstream failure (Google Sheets
// gviz, Supabase positions, CoinGecko — all three retry on their own, but
// none of them can guarantee success every cycle) blanking out data we
// already know. A school legitimately at $0 NAV (new, no positions yet) has
// no prior nonzero snapshot to match against, so it's left alone; only a
// school that HAD real data and this cycle came back completely empty gets
// backfilled from the last known-good snapshot.
function patchZeroedFromSnapshot<T extends { name: string; nav: number }>(
  rows: T[],
  previous: T[] | undefined,
  isBroken: (row: T) => boolean
): T[] {
  if (!previous?.length) return rows;
  const prevByName = new Map(previous.map((r) => [r.name, r]));
  return rows.map((row) => {
    if (!isBroken(row)) return row;
    const prev = prevByName.get(row.name);
    return prev && prev.nav > 0 ? prev : row;
  });
}

function rerank<T extends { rank: number; ethReturn: number }>(rows: T[]): T[] {
  const sorted = [...rows].sort((a, b) => b.ethReturn - a.ethReturn);
  sorted.forEach((r, i) => { r.rank = i + 1; });
  return sorted;
}

const getSchoolsDataLive = unstable_cache(
  async (): Promise<SchoolsCache> => {
    const previous = await getSchoolsSnapshot<SchoolsCache>();

    const sheetsData = await fetchSheetsData();
    let { schools2425, schools2324, daoReturnEth2526, daoReturnEthAllTime, daoReturnEth2425, daoReturnEth2324 } = sheetsData;
    const { fetchedAt, subDaoOpeningYearByName } = sheetsData;
    const computed = await applyInternallyComputedSchools(sheetsData.schools, previous?.lastPrices ?? {});
    let schools = computed.schools;

    // A school whose NAV and holdings both came back empty this cycle is
    // exactly the "whole portfolio missing" failure mode — either its sheet
    // tab or its positions-table fetch didn't come through — vs. a school
    // that's simply, legitimately unfunded. Only the former gets patched.
    schools = rerank(
      patchZeroedFromSnapshot(schools, previous?.schools, (s) => s.nav === 0 && (s.holdings?.length ?? 0) === 0)
    );
    schools2425 = patchZeroedFromSnapshot(schools2425, previous?.schools2425, (s) => s.nav === 0);
    schools2324 = patchZeroedFromSnapshot(schools2324, previous?.schools2324, (s) => s.nav === 0);
    daoReturnEth2526 ??= previous?.daoReturnEth2526 ?? null;
    daoReturnEthAllTime ??= previous?.daoReturnEthAllTime ?? null;
    daoReturnEth2425 ??= previous?.daoReturnEth2425 ?? null;
    daoReturnEth2324 ??= previous?.daoReturnEth2324 ?? null;

    // Same fixed fallback as applyInternallyComputedSchools's own
    // ethPriceUsdNow above — without it, computeSinceInceptionSchools's
    // own baseline-relative calc couldn't run during a live-price outage
    // and deferred to the same row.ethReturn Current Season was also
    // deferring to, making every panel show identical numbers.
    const ethPriceUsdNow = (await getPricesForTickers(["ETH"])).ETH?.usd ?? computed.prices.ETH?.usd ?? SEASON_START_ETH_USD;
    const sinceInceptionSchools = rerank(
      patchZeroedFromSnapshot(
        computeSinceInceptionSchools(schools, subDaoOpeningYearByName, ethPriceUsdNow),
        previous?.sinceInceptionSchools,
        (s) => s.nav === 0
      )
    );
    const len = schools.length || 1;

    const totalNAV = schools.reduce((s, x) => s + x.nav, 0);
    const avgUsdReturn = schools.reduce((s, x) => s + x.usdReturn, 0) / len;
    const avgEthReturn = schools.reduce((s, x) => s + x.ethReturn, 0) / len;
    const avgDeployed = schools.reduce((s, x) => s + x.pctDeployed, 0) / len;

    // Dedupe by school per ticker — a school can hold the same token across
    // multiple separate positions/tranches, which would otherwise inflate
    // both the displayed school-chip list and schoolCount stats.
    const tokenToSchoolSets: Record<string, Set<string>> = {};
    for (const school of schools) {
      for (const h of school.holdings ?? []) {
        if (!tokenToSchoolSets[h.ticker]) tokenToSchoolSets[h.ticker] = new Set();
        tokenToSchoolSets[h.ticker].add(school.name);
      }
    }
    const tokenToSchools: Record<string, string[]> = Object.fromEntries(
      Object.entries(tokenToSchoolSets).map(([ticker, set]) => [ticker, [...set]])
    );

    const schools2526 = getSchools2526();

    const result: SchoolsCache = { schools, sinceInceptionSchools, schools2526, schools2425, schools2324, daoReturnEth2526, daoReturnEthAllTime, daoReturnEth2425, daoReturnEth2324, fetchedAt, totalNAV, avgUsdReturn, avgEthReturn, avgDeployed, tokenToSchools, subDaoOpeningYearByName, lastPrices: computed.prices };
    // The saved snapshot is the last-good fallback patchZeroedFromSnapshot
    // reads next cycle. If it couldn't be read this cycle, nothing above was
    // patched, so saving now would overwrite a good snapshot with zeroed
    // schools and leave them stuck at $0 even after the sheet recovers
    // (what happened on 2026-11-02). Skip the save in that case.
    const brokenCount = schools.filter((s) => s.nav === 0 && (s.holdings?.length ?? 0) === 0).length;
    if (brokenCount > 0) console.error(`[schools] ${brokenCount} school(s) have no holdings and $0 NAV this cycle`);
    if (!(brokenCount > 0 && !previous)) await saveSchoolsSnapshot(result);
    return result;
  },
  ["schools-data-v30"],
  { revalidate: 600 }
);

function emptySchoolsCache(): SchoolsCache {
  return {
    schools: [], sinceInceptionSchools: [], schools2526: getSchools2526(), schools2425: [], schools2324: [],
    daoReturnEth2526: null, daoReturnEthAllTime: null, daoReturnEth2425: null, daoReturnEth2324: null,
    fetchedAt: new Date().toISOString(),
    totalNAV: 0, avgUsdReturn: 0, avgEthReturn: 0, avgDeployed: 0, tokenToSchools: {},
  };
}

// Admin "Pause Data Collection" switch (Admin Settings) routes through here —
// while paused this must NEVER call fetchSheetsData(), full stop, so the
// check happens before getSchoolsDataLive is even reached.
export async function getSchoolsData(): Promise<SchoolsCache> {
  if (await isDataCollectionPaused()) {
    const snapshot = await getSchoolsSnapshot<SchoolsCache>();
    return withoutRetiredSchools(snapshot ?? emptySchoolsCache());
  }
  return withoutRetiredSchools(await getSchoolsDataLive());
}

// Applied on read, not just when the cache is built, so retiring a school
// takes effect immediately — even while a cached copy or the paused-
// collection snapshot built before the retirement is still being served.
// Only the current-season panels; historical seasons keep every school.
function withoutRetiredSchools(data: SchoolsCache): SchoolsCache {
  const keep = (s: SchoolRow) => isActiveSchool(s.name);
  if (data.schools.every(keep) && data.sinceInceptionSchools.every(keep)) return data;
  const schools = rerank(data.schools.filter(keep));
  const len = schools.length || 1;
  const retired = new Set(data.schools.filter((s) => !keep(s)).map((s) => s.name));
  return {
    ...data,
    schools,
    sinceInceptionSchools: rerank(data.sinceInceptionSchools.filter(keep)),
    totalNAV: schools.reduce((s, x) => s + x.nav, 0),
    avgUsdReturn: schools.reduce((s, x) => s + x.usdReturn, 0) / len,
    avgEthReturn: schools.reduce((s, x) => s + x.ethReturn, 0) / len,
    avgDeployed: schools.reduce((s, x) => s + x.pctDeployed, 0) / len,
    tokenToSchools: Object.fromEntries(
      Object.entries(data.tokenToSchools)
        .map(([ticker, names]) => [ticker, names.filter((n) => !retired.has(n))] as const)
        .filter(([, names]) => names.length > 0)
    ),
  };
}

export const getAllPrices = unstable_cache(
  async (): Promise<PricesCache> => {
    // Log any tickers that still lack a geckoId (and aren't intentional vault/premarket)
    const { TOKEN_META: META } = await import("./tokens");
    const noGeckoTickers = Object.entries(META).filter(([, m]) => !m.geckoId && !m.vault);
    const noPriceTickers = noGeckoTickers.filter(([, m]) => !m.dex).map(([t, m]) => `${t}${m.premarket ? " (premarket)" : ""}`);
    if (noPriceTickers.length > 0) {
      console.warn("[prices] Tickers without CoinGecko ID:", noPriceTickers.join(", "));
    }

    // Shares getPricesForTickers's per-id cache and stale-on-failure
    // fallback, so a transient CoinGecko error here can't wipe out a price
    // that a page render elsewhere just successfully cached (or vice versa).
    const prices = await getPricesForTickers([
      ...Object.keys(TICKER_TO_COINGECKO),
      ...noGeckoTickers.map(([t]) => t),
    ]);

    return { prices, fetchedAt: new Date().toISOString() };
  },
  ["all-prices"],
  { revalidate: 60 }
);
