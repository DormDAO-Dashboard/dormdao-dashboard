"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { SchoolRow } from "@/lib/types";
import { SchoolLogo } from "@/components/SchoolLogo";
import { formatNav, formatPct, cn, slugify } from "@/lib/utils";
import { getSchoolColors } from "@/lib/schoolColors";
import { schoolDisplayName, schoolShortName, getQuarterLabel, isActiveSchool } from "@/lib/schoolData";
import { createClient } from "@/lib/supabase/client";
import { ChevronUp, ChevronDown, ChevronsUpDown } from "lucide-react";

// A retired school (still on historical panels) has no portfolio page left
// to link to — same layout, just not clickable.
function SchoolNameLink({ name, slug, children }: { name: string; slug: string; children: React.ReactNode }) {
  const className = "flex items-center gap-2 min-w-0 transition-colors";
  return isActiveSchool(name) ? (
    <Link href={`/schools/${slug}`} className={`${className} hover:text-primary`} title={schoolDisplayName(name)}>{children}</Link>
  ) : (
    <div className={className} title={schoolDisplayName(name)}>{children}</div>
  );
}

// ─── Fixed panel widths ───────────────────────────────────────────────────────
// Measured from the previous 1fr/2fr/1fr responsive grid at a standard desktop
// window width, then frozen so panels never condense below this — the row
// scrolls horizontally instead.

// Quarterly/All-Time widened slightly over the original 307px so the School
// column has enough room for "Boston College" (the longest unabbreviated
// school name) without truncating — column % splits are unchanged, only the
// overall panel width grew to give the name column more pixels.
const PANEL_WIDTH_QUARTERLY = 375;
const PANEL_WIDTH_SEASON = 614;
const PANEL_WIDTH_ALLTIME = 340;

// ─── Season config ────────────────────────────────────────────────────────────

// 2025-2026 is a frozen snapshot computed directly from DormDAO's given
// start/end NAVs (lib/seasonBaseline.ts's getSchools2526) rather than parsed
// from its own sheet archive tab like 2024-2025/2023-2024 are — there isn't
// one for it (yet).
type Season = "2026-2027" | "2025-2026" | "2024-2025" | "2023-2024";

const SEASONS: { key: Season; tab: string; label: string; period: string }[] = [
  { key: "2026-2027", tab: "26–27", label: "Current Season", period: "Oct 2026 – Sep 2027" },
  { key: "2025-2026", tab: "25–26", label: "2025–2026 Season", period: "Oct 2025 – Sep 2026" },
  { key: "2024-2025", tab: "24–25", label: "2024–2025 Season", period: "Oct 2024 – Sep 2025" },
  { key: "2023-2024", tab: "23–24", label: "2023–2024 Season", period: "Oct 2023 – Sep 2024" },
];

// ─── Sort helpers ─────────────────────────────────────────────────────────────

type MainSortKey = "rank" | "nav" | "usdReturn" | "ethReturn" | "pctDeployed";
type SideSortKey = "rank" | "usdReturn" | "ethReturn";
type QtSortKey = "name" | "quarterlyUsd" | "quarterlyEth";

function SortIconNeutral({ col, sortKey, asc, yellow }: { col: string; sortKey: string; asc: boolean; yellow?: boolean }) {
  if (col !== sortKey) return <ChevronsUpDown className="w-3 h-3 text-gray-700 dark:text-gray-400 inline ml-0.5 shrink-0" />;
  const cls = yellow ? "text-yellow-600 dark:text-yellow-400" : "text-primary";
  return asc
    ? <ChevronUp className={`w-3 h-3 ${cls} inline ml-0.5 shrink-0`} />
    : <ChevronDown className={`w-3 h-3 ${cls} inline ml-0.5 shrink-0`} />;
}

// ─── Shared cell ──────────────────────────────────────────────────────────────

function ReturnCell({ value }: { value: number }) {
  return (
    <span className={cn("font-mono tabular-nums", value >= 0 ? "text-primary" : "text-danger")}>
      {formatPct(value, false)}
    </span>
  );
}

// ─── Panel wrapper ────────────────────────────────────────────────────────────

function Panel({
  children,
  header,
  highlight,
  className,
  style,
}: {
  children: React.ReactNode;
  header: React.ReactNode;
  highlight?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      style={style}
      className={cn(
        "flex flex-col overflow-hidden rounded-lg",
        highlight
          ? "border border-yellow-500/50 bg-yellow-500/[0.02]"
          : "border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/20",
        className
      )}
    >
      <div className={cn(
        "shrink-0 px-3 py-2 border-b",
        highlight ? "border-yellow-500/30 bg-yellow-500/[0.04]" : "border-gray-200 dark:border-gray-800"
      )}>
        {header}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        {children}
      </div>
    </div>
  );
}

// ─── Rank badge ───────────────────────────────────────────────────────────────

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) return <span className="inline-flex items-center justify-center text-lg leading-none shrink-0">🥇</span>;
  if (rank === 2) return <span className="inline-flex items-center justify-center text-lg leading-none shrink-0">🥈</span>;
  if (rank === 3) return <span className="inline-flex items-center justify-center text-lg leading-none shrink-0">🥉</span>;
  return <span className="inline-flex w-5 h-5 items-center justify-center font-mono text-xs text-gray-700 dark:text-gray-400 shrink-0">{rank}</span>;
}

// ─── "You" badge ─────────────────────────────────────────────────────────────

function YouBadge() {
  return (
    <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-xs font-semibold bg-primary/20 text-primary border border-primary/30 leading-none ml-1 shrink-0">
      You
    </span>
  );
}

// ─── Quarterly table (left panel) ────────────────────────────────────────────

// Q4 (Oct-Dec) always opens on the same date the DAO season itself opens
// (Oct 1), so right after a season rollover the quarter's own baseline is
// identical to the season's — quarterly return IS season return until the
// quarter resets again on Jan 1. Sourcing from s.usdReturn/s.ethReturn
// (season, live-computed) instead of the sheet's separate quarterlyUsdReturn/
// quarterlyEthReturn cells sidesteps those cells going stale right after a
// rollover (they're directly entered per-school and only get updated
// whenever someone revisits that school's tab). This stops being correct
// once Q1 2027 begins (Jan 1) while the season continues — at that point
// quarterly needs its own live baseline (e.g. extending
// lib/snapshotReturns.ts's season-to-date calc with a quarter-start date)
// rather than reusing season's.
function QuarterlyTable({ schools, userSlug }: { schools: SchoolRow[]; userSlug: string | null }) {
  const [sortKey, setSortKey] = useState<QtSortKey>("quarterlyEth");
  const [asc, setAsc] = useState(false);

  function toggle(key: QtSortKey) {
    if (sortKey === key) setAsc(v => !v);
    else { setSortKey(key); setAsc(key === "name"); }
  }

  const sorted = [...schools].sort((a, b) => {
    const mult = asc ? 1 : -1;
    if (sortKey === "name") return schoolDisplayName(a.name).localeCompare(schoolDisplayName(b.name)) * mult;
    if (sortKey === "quarterlyUsd") return (a.usdReturn - b.usdReturn) * mult;
    return (a.ethReturn - b.ethReturn) * mult;
  });

  const th = "px-3 py-2 whitespace-nowrap cursor-pointer select-none hover:text-gray-700 dark:hover:text-gray-200 transition-colors text-gray-700 dark:text-gray-400 text-[10px] uppercase tracking-wide";

  return (
    // No height:100% here (see SeasonTable's own note below for why) —
    // forcing the table to fill the panel stretches every <tr> taller
    // whenever this panel has fewer rows than fit the available height,
    // instead of leaving that leftover space blank below a normal-height
    // table.
    <table className="w-full table-fixed text-xs">
      <thead className="sticky top-0 bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm">
        <tr className="border-b border-gray-200 dark:border-gray-800">
          <th className="px-3 py-2 whitespace-nowrap text-left text-[10px] uppercase tracking-wide text-gray-700 dark:text-gray-400 w-[13%]">#</th>
          <th className={cn(th, "text-left")} onClick={() => toggle("name")}>
            School <SortIconNeutral col="name" sortKey={sortKey} asc={asc} />
          </th>
          <th className={cn(th, "text-right w-[24%] whitespace-normal leading-tight")} onClick={() => toggle("quarterlyUsd")}>
            Performance vs USD <SortIconNeutral col="quarterlyUsd" sortKey={sortKey} asc={asc} />
          </th>
          <th className={cn(th, "text-right w-[24%] whitespace-normal leading-tight")} onClick={() => toggle("quarterlyEth")}>
            Performance vs ETH <SortIconNeutral col="quarterlyEth" sortKey={sortKey} asc={asc} />
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((s, i) => {
          const isYou = userSlug === s.slug;
          const youColor = isYou ? getSchoolColors(s.slug).primary : undefined;
          return (
            <tr key={s.slug}
              className={cn(
                "border-b border-gray-200/80 dark:border-gray-800/40 hover:bg-gray-100 dark:hover:bg-gray-800/20 transition-colors",
                i === 0 && "bg-yellow-400/20 dark:bg-yellow-400/15",
                i === 1 && "bg-gray-300/30 dark:bg-gray-400/15",
                i === 2 && "bg-amber-600/20 dark:bg-amber-600/15",
              )}
              style={{ height: '1px', ...(isYou ? { borderLeft: `3px solid ${youColor}` } : {}) }}
            >
              <td className="px-2 py-2"><RankBadge rank={i + 1} /></td>
              <td className="px-3 py-2 overflow-hidden">
                <SchoolNameLink name={s.name} slug={s.slug}>
                  <SchoolLogo name={s.name} size={15} />
                  <span className="text-xs text-gray-900 dark:text-white font-semibold truncate min-w-0">{schoolShortName(s.name)}</span>
                  {isYou && <YouBadge />}
                </SchoolNameLink>
              </td>
              <td className="px-3 py-2 text-right"><ReturnCell value={s.usdReturn} /></td>
              <td className="px-3 py-2 text-right"><ReturnCell value={s.ethReturn} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ─── Season table (middle panel) ─────────────────────────────────────────────

function SeasonTable({ schools, userSlug }: { schools: SchoolRow[]; userSlug: string | null }) {
  const [sortKey, setSortKey] = useState<MainSortKey>("ethReturn");
  const [asc, setAsc] = useState(false);

  function toggle(key: MainSortKey) {
    if (sortKey === key) setAsc(v => !v);
    else { setSortKey(key); setAsc(key === "rank"); }
  }

  const sorted = [...schools].sort((a, b) => {
    const mult = asc ? 1 : -1;
    if (sortKey === "rank") return (a.rank - b.rank) * mult;
    return ((a[sortKey] as number) - (b[sortKey] as number)) * mult;
  });

  const th = (key: MainSortKey, extra = "") => cn(
    "px-3 py-2 whitespace-nowrap cursor-pointer select-none hover:text-gray-700 dark:hover:text-gray-200 transition-colors text-[10px] uppercase tracking-wide",
    sortKey === key ? "text-yellow-600 dark:text-yellow-400" : "text-gray-700 dark:text-gray-400",
    extra
  );

  return (
    // No height:100% here — this table is reused for 24-25/23-24 via the
    // season tabs, which can have fewer schools than fit the panel (e.g.
    // schools that joined a later season aren't in an older one). Forcing
    // the table to fill the panel height with fewer rows stretches every
    // <tr> taller instead of leaving the leftover space blank below a
    // normal-height table — the other two panels (Quarterly, All-Time)
    // follow the same rule now, for the same reason.
    <table className="w-full table-fixed text-xs">
      <thead className="sticky top-0 bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm">
        <tr className="border-b border-gray-200 dark:border-gray-800">
          <th className={th("rank", "text-left w-[8%]")} onClick={() => toggle("rank")}>
            # <SortIconNeutral col="rank" sortKey={sortKey} asc={asc} yellow />
          </th>
          <th className="px-3 py-2 whitespace-nowrap text-left text-[10px] uppercase tracking-wide text-gray-700 dark:text-gray-400">School</th>
          <th className={th("nav", "text-right w-[14%]")} onClick={() => toggle("nav")}>
            NAV <SortIconNeutral col="nav" sortKey={sortKey} asc={asc} yellow />
          </th>
          <th className={th("usdReturn", "text-right w-[15%] whitespace-normal leading-tight")} onClick={() => toggle("usdReturn")}>
            Performance vs USD <SortIconNeutral col="usdReturn" sortKey={sortKey} asc={asc} yellow />
          </th>
          <th className={th("ethReturn", "text-right w-[15%] whitespace-normal leading-tight")} onClick={() => toggle("ethReturn")}>
            Performance vs ETH <SortIconNeutral col="ethReturn" sortKey={sortKey} asc={asc} yellow />
          </th>
          <th className={th("pctDeployed", "text-right w-[13%]")} onClick={() => toggle("pctDeployed")}>
            Deployed <SortIconNeutral col="pctDeployed" sortKey={sortKey} asc={asc} yellow />
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((s, i) => {
          const displayRank = sortKey === "rank" ? s.rank : i + 1;
          const isYou = userSlug === s.slug;
          const youColor = isYou ? getSchoolColors(s.slug).primary : undefined;
          return (
            <tr key={s.slug}
              className={cn(
                "border-b border-gray-200/80 dark:border-gray-800/40 hover:bg-yellow-500/[0.04] transition-colors",
                displayRank === 1 && "bg-yellow-400/20 dark:bg-yellow-400/15",
                displayRank === 2 && "bg-gray-300/30 dark:bg-gray-400/15",
                displayRank === 3 && "bg-amber-600/20 dark:bg-amber-600/15",
              )}
              style={{ height: '1px', ...(isYou ? { borderLeft: `3px solid ${youColor}` } : {}) }}
            >
              <td className="px-2 py-2"><RankBadge rank={displayRank} /></td>
              <td className="px-3 py-2 overflow-hidden">
                <SchoolNameLink name={s.name} slug={s.slug}>
                  <SchoolLogo name={s.name} size={15} />
                  <span className="text-xs text-gray-900 dark:text-white font-semibold truncate min-w-0">{schoolDisplayName(s.name)}</span>
                  {isYou && <YouBadge />}
                </SchoolNameLink>
              </td>
              <td className="px-3 py-2 text-right font-mono text-gray-700 dark:text-gray-300 text-xs tabular-nums">{formatNav(s.nav)}</td>
              <td className="px-3 py-2 text-right"><ReturnCell value={s.usdReturn} /></td>
              <td className="px-3 py-2 text-right"><ReturnCell value={s.ethReturn} /></td>
              <td className="px-3 py-2 text-right font-mono text-gray-700 dark:text-gray-400 text-xs tabular-nums">
                {s.pctDeployed > 0 ? formatPct(s.pctDeployed, false) : "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ─── All-Time table (right panel) ────────────────────────────────────────────

function AllTimeTable({ schools, userSlug }: { schools: SchoolRow[]; userSlug: string | null }) {
  const [sortKey, setSortKey] = useState<SideSortKey>("ethReturn");
  const [asc, setAsc] = useState(false);

  function toggle(key: SideSortKey) {
    if (sortKey === key) setAsc(v => !v);
    else { setSortKey(key); setAsc(key === "rank"); }
  }

  const sorted = [...schools].sort((a, b) => {
    const mult = asc ? 1 : -1;
    if (sortKey === "rank") return (a.rank - b.rank) * mult;
    return ((a[sortKey] as number) - (b[sortKey] as number)) * mult;
  });

  const th = "px-3 py-2 whitespace-nowrap cursor-pointer select-none hover:text-gray-700 dark:hover:text-gray-200 transition-colors text-gray-700 dark:text-gray-400 text-[10px] uppercase tracking-wide";

  return (
    // No height:100% here — see SeasonTable's own note for why forcing it
    // would stretch every <tr> taller instead of leaving leftover panel
    // space blank below a normal-height table.
    <table className="w-full table-fixed text-xs">
      <thead className="sticky top-0 bg-white/95 dark:bg-gray-900/95 backdrop-blur-sm">
        <tr className="border-b border-gray-200 dark:border-gray-800">
          <th className={cn(th, "text-left w-[13%]")} onClick={() => toggle("rank")}>
            # <SortIconNeutral col="rank" sortKey={sortKey} asc={asc} />
          </th>
          <th className="px-3 py-2 whitespace-nowrap text-left text-[10px] uppercase tracking-wide text-gray-700 dark:text-gray-400">School</th>
          <th className={cn(th, "text-right w-[22%] whitespace-normal leading-tight")} onClick={() => toggle("usdReturn")}>
            Performance vs USD <SortIconNeutral col="usdReturn" sortKey={sortKey} asc={asc} />
          </th>
          <th className={cn(th, "text-right w-[22%] whitespace-normal leading-tight")} onClick={() => toggle("ethReturn")}>
            Performance vs ETH <SortIconNeutral col="ethReturn" sortKey={sortKey} asc={asc} />
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((s, i) => {
          const displayRank = sortKey === "rank" ? s.rank : i + 1;
          const isYou = userSlug === s.slug;
          const youColor = isYou ? getSchoolColors(s.slug).primary : undefined;
          return (
            <tr key={s.slug}
              className={cn(
                "border-b border-gray-200/80 dark:border-gray-800/40 hover:bg-gray-100 dark:hover:bg-gray-800/20 transition-colors",
                displayRank === 1 && "bg-yellow-400/20 dark:bg-yellow-400/15",
                displayRank === 2 && "bg-gray-300/30 dark:bg-gray-400/15",
                displayRank === 3 && "bg-amber-600/20 dark:bg-amber-600/15",
              )}
              style={{ height: '1px', ...(isYou ? { borderLeft: `3px solid ${youColor}` } : {}) }}
            >
              <td className="px-2 py-2"><RankBadge rank={displayRank} /></td>
              <td className="px-3 py-2 overflow-hidden">
                <SchoolNameLink name={s.name} slug={s.slug}>
                  <SchoolLogo name={s.name} size={15} />
                  <span className="text-xs text-gray-900 dark:text-white font-semibold truncate min-w-0">{schoolShortName(s.name)}</span>
                  {isYou && <YouBadge />}
                </SchoolNameLink>
              </td>
              <td className="px-3 py-2 text-right"><ReturnCell value={s.usdReturn} /></td>
              <td className="px-3 py-2 text-right"><ReturnCell value={s.ethReturn} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ─── Main export ──────────────────────────────────────────────────────────────

export function LeaderboardClient({
  schools,
  sinceInceptionSchools,
  schools2526,
  schools2425,
  schools2324,
  fetchedAt,
}: {
  schools: SchoolRow[];
  sinceInceptionSchools: SchoolRow[];
  schools2526: SchoolRow[];
  schools2425: SchoolRow[];
  schools2324: SchoolRow[];
  fetchedAt: string;
}) {
  const [season, setSeason] = useState<Season>("2026-2027");
  const [userSlug, setUserSlug] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const { data: p } = await supabase
        .from("profiles").select("school").eq("id", data.user.id).single();
      if (p?.school) setUserSlug(slugify(p.school));
    }).catch(console.error);
  }, []);

  const activeSchools =
    season === "2026-2027" ? schools
    : season === "2025-2026" ? (schools2526.length > 0 ? schools2526 : [])
    : season === "2024-2025" ? (schools2425.length > 0 ? schools2425 : [])
    : (schools2324.length > 0 ? schools2324 : []);

  const activeSeason = SEASONS.find(s => s.key === season)!;

  // Current-season data (and All-Time, which shares the same source tab) is
  // always expected to be populated — an empty result means the upstream
  // sheet returned invalid data, not that data hasn't been added yet.
  const liveDataUnavailable = season === "2026-2027" && activeSchools.length === 0;

  const syncedAgo = Math.round((Date.now() - new Date(fetchedAt).getTime()) / 60000);
  const syncLabel = syncedAgo < 1 ? "just now" : `${syncedAgo}m ago`;

  return (
    <div className="flex flex-col h-[calc(100dvh-52px-5rem)]">

      {/* Compact header row */}
      <div className="shrink-0 flex items-center justify-between mb-2">
        <div>
          <h1 className="text-base font-semibold text-gray-900 dark:text-white leading-tight">Leaderboard</h1>
          <p className="text-[11px] text-gray-700 dark:text-gray-400">University DAO performance rankings across all seasons.</p>
        </div>
        <div className="text-[10px] text-gray-700 dark:text-gray-400 text-right">
          <span>Synced {syncLabel}</span>
          {" · "}
          <button
            onClick={async () => { await fetch("/api/revalidate", { method: "POST" }).catch(console.error); window.location.reload(); }}
            className="text-primary hover:underline"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Three-panel layout — fixed widths (sized to match this layout at a
          standard desktop window), not responsive columns. Below that
          combined width the row scrolls horizontally instead of condensing;
          above it, mx-auto centers the row so extra space grows evenly on
          both sides instead of piling up on the right. On mobile the combined
          width is always wider than the viewport, so snap scrolling + an edge
          fade make "swipe for more" discoverable instead of the row just
          getting silently clipped. */}
      <div className="relative flex-1 min-h-0">
      <div className="absolute inset-y-0 right-0 w-8 pointer-events-none bg-gradient-to-l from-[#f4f4f5] dark:from-[#0a0a0a] to-transparent md:hidden z-10" />
      <div className="h-full overflow-x-auto overflow-y-hidden snap-x snap-mandatory">
      <div className="flex gap-4 h-full w-max mx-auto">

        {/* ── Left: Quarterly ──────────────────────────────── */}
        <Panel
          className="shrink-0 snap-start"
          style={{ width: PANEL_WIDTH_QUARTERLY }}
          header={
            <>
              <div className="text-xs font-semibold text-gray-900 dark:text-white">Quarterly</div>
              <div className="text-[10px] text-gray-700 dark:text-gray-400 mt-0.5">{getQuarterLabel()}</div>
            </>
          }
        >
          {schools.length > 0 ? (
            <QuarterlyTable schools={schools} userSlug={userSlug} />
          ) : (
            <div className="py-16 text-center text-gray-700 dark:text-gray-400 text-xs px-4">
              Live data temporarily unavailable. Check back soon.
            </div>
          )}
        </Panel>

        {/* ── Middle: Current Season ────────────────────────── */}
        <Panel
          highlight
          className="shrink-0 snap-start"
          style={{ width: PANEL_WIDTH_SEASON }}
          header={
            <>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xs font-bold text-yellow-700 dark:text-yellow-300">{activeSeason.label}</span>
                <span className="text-[10px] text-yellow-600/80 dark:text-yellow-500/70">{activeSeason.period}</span>
              </div>
              <div className="flex gap-2 mt-0.5">
                {SEASONS.map(s => (
                  <button
                    key={s.key}
                    onClick={() => setSeason(s.key)}
                    className={cn(
                      "text-[10px] font-medium transition-colors",
                      season === s.key
                        ? "text-yellow-700 dark:text-yellow-300"
                        : "text-gray-700 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
                    )}
                  >
                    {s.tab}
                  </button>
                ))}
              </div>
            </>
          }
        >
          {activeSchools.length > 0 ? (
            <SeasonTable schools={activeSchools} userSlug={userSlug} />
          ) : liveDataUnavailable ? (
            <div className="py-16 text-center text-gray-700 dark:text-gray-400 text-xs px-4">
              Live data temporarily unavailable. Check back soon.
            </div>
          ) : (
            <div className="py-16 text-center text-gray-700 dark:text-gray-400 text-xs">
              Historical data for {activeSeason.label} coming soon.
            </div>
          )}
        </Panel>

        {/* ── Right: All-Time ───────────────────────────────── */}
        <Panel
          className="shrink-0 snap-start"
          style={{ width: PANEL_WIDTH_ALLTIME }}
          header={
            <>
              <div className="text-xs font-semibold text-gray-900 dark:text-white">All-Time</div>
              <div className="text-[10px] text-gray-700 dark:text-gray-400 mt-0.5">Since inception</div>
            </>
          }
        >
          {sinceInceptionSchools.length > 0 ? (
            <AllTimeTable schools={sinceInceptionSchools} userSlug={userSlug} />
          ) : (
            <div className="py-16 text-center text-gray-700 dark:text-gray-400 text-xs px-4">
              {liveDataUnavailable ? "Live data temporarily unavailable. Check back soon." : "No data"}
            </div>
          )}
        </Panel>

      </div>
      </div>
      </div>
    </div>
  );
}
