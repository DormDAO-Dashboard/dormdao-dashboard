import type { Pitch, Quote, Round, Trade } from "@/lib/predictions/types";
import { markPrice, summarizePosition, withSettlement } from "@/lib/predictions/math";

// Fund-level numbers for the Prediction Markets overview and school pages.
// Built only from recorded fills (pm_trades) and live/settled marks — never
// from pitched entry prices or assumed stakes — so a missing fill shows as
// unavailable rather than a made-up number.

// Contracts left below this are rounding dust, not an open position.
const OPEN_EPSILON = 1e-9;

// Dollar amounts are kept to the cent, so average-cost float error (e.g. a
// buy and sell at the same price) can't turn a breakeven into a tiny loss.
const toCents = (value: number): number => Math.round(value * 100) / 100 || 0;

export interface FundData {
  rounds: Round[];
  pitches: Pitch[];
  trades: Trade[];
  quotes: Record<string, Quote | null>;
}

export interface FundPosition {
  pitchId: string;
  school: string;
  roundNumber: number;
  title: string;           // market + the side/outcome the school holds
  isOpen: boolean;
  capital: number;         // $ paid across every buy
  pnl: number | null;      // realized + unrealized; null when an open position has no price
  returnPct: number | null; // pnl / capital
  openedAt: string;
  closedAt: string | null; // last sell or settlement
}

export type SchoolStatus = "ranked" | "unranked" | "inactive";

export interface SchoolStats {
  name: string;
  status: SchoolStatus;
  pitches: number;
  wins: number | null;
  losses: number | null;
  pnlUsd: number | null;
  returnPct: number | null;
  missingFills: number;    // executed pitches in the period with no recorded fill
  open: FundPosition[];
  closed: FundPosition[];  // closed within the period, newest close first
}

export interface RankedSchool extends SchoolStats {
  rank: number | null;
}

export function positionTitle(pitch: Pick<Pitch, "marketTitle" | "side" | "outcomeLabel">): string {
  return `${pitch.marketTitle} — ${pitch.side} ${pitch.outcomeLabel}`;
}

function buildPosition(pitch: Pitch, fills: Trade[], quote: Quote | null): FundPosition {
  const mark = markPrice(quote);
  const settledFills = withSettlement(fills, quote);
  const summary = summarizePosition(settledFills, mark);
  const isOpen = summary.contractsOpen > OPEN_EPSILON;
  const capital = toCents(fills
    .filter((t) => t.action === "buy")
    .reduce((sum, t) => sum + t.contracts * t.price, 0));
  const pnl = isOpen && mark === null ? null : toCents(summary.totalPnl);
  const dates = settledFills.map((t) => t.executedAt.slice(0, 10)).sort();

  return {
    pitchId: pitch.id,
    school: pitch.school,
    roundNumber: pitch.roundNumber,
    title: positionTitle(pitch),
    isOpen,
    capital,
    pnl,
    returnPct: pnl !== null && capital > 0 ? (pnl / capital) * 100 : null,
    openedAt: dates[0],
    closedAt: isOpen ? null : dates[dates.length - 1],
  };
}

// One position per pitch that has at least one recorded buy.
export function buildPositions(pitches: Pitch[], trades: Trade[], quotes: Record<string, Quote | null>): FundPosition[] {
  return pitches.flatMap((pitch) => {
    const fills = trades.filter((t) => t.pitchId === pitch.id);
    if (!fills.some((t) => t.action === "buy")) return [];
    return [buildPosition(pitch, fills, quotes[pitch.id] ?? null)];
  });
}

const sumOrNull = (values: Array<number | null>): number | null =>
  values.some((v) => v === null) ? null : toCents(values.reduce<number>((a, v) => a + (v ?? 0), 0));

function schoolStatus(hasActivity: boolean, returnPct: number | null): SchoolStatus {
  if (!hasActivity) return "inactive";
  return returnPct === null ? "unranked" : "ranked";
}

// A school's summary for the period starting `periodStart` (ISO date): pitches
// and closes in the period, plus every position still open whenever opened.
export function buildSchoolStats(school: string, data: FundData, periodStart: string): SchoolStats {
  const inPeriod = (date: string | null) => date !== null && date.slice(0, 10) >= periodStart;
  const rounds = data.rounds.filter((r) => r.school === school && inPeriod(r.publishedAt));
  const roundNumbers = new Set(rounds.map((r) => r.number));
  const schoolPitches = data.pitches.filter((p) => p.school === school);
  const positions = buildPositions(schoolPitches, data.trades, data.quotes);

  const open = positions.filter((p) => p.isOpen);
  const closed = positions
    .filter((p) => !p.isOpen && inPeriod(p.closedAt))
    .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""));
  const scoped = [...open, ...closed];

  const withFills = new Set(positions.map((p) => p.pitchId));
  const missingFills = rounds.filter((r) => r.selectedPitchId !== null && !withFills.has(r.selectedPitchId)).length;

  // No trading at all, or a funded pick without fills, means the record and
  // P&L are unknown — never shown as a zero.
  const hasActivity = scoped.length > 0 || missingFills > 0;
  const recordKnown = hasActivity && missingFills === 0;
  const capital = scoped.reduce((sum, p) => sum + p.capital, 0);
  const pnlUsd = recordKnown ? sumOrNull(scoped.map((p) => p.pnl)) : null;
  const returnPct = pnlUsd !== null && capital > 0 ? (pnlUsd / capital) * 100 : null;

  return {
    name: school,
    status: schoolStatus(hasActivity, returnPct),
    pitches: schoolPitches.filter((p) => roundNumbers.has(p.roundNumber)).length,
    wins: recordKnown ? closed.filter((p) => (p.pnl ?? 0) > 0).length : null,
    losses: recordKnown ? closed.filter((p) => (p.pnl ?? 0) < 0).length : null,
    pnlUsd,
    returnPct,
    missingFills,
    open,
    closed,
  };
}

const STATUS_ORDER: Record<SchoolStatus, number> = { ranked: 0, unranked: 1, inactive: 2 };

// Known returns rank highest first; schools without a return follow, unranked.
export function rankSchools(schools: SchoolStats[]): RankedSchool[] {
  const ordered = [...schools].sort((a, b) =>
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    || (b.returnPct ?? 0) - (a.returnPct ?? 0)
    || a.name.localeCompare(b.name));
  return ordered.map((s, i) => ({ ...s, rank: s.status === "ranked" ? i + 1 : null }));
}

// Every position a school still holds, across all schools.
export function activePositions(data: FundData): FundPosition[] {
  return buildPositions(data.pitches, data.trades, data.quotes)
    .filter((p) => p.isOpen)
    .sort((a, b) => a.school.localeCompare(b.school) || b.roundNumber - a.roundNumber);
}
