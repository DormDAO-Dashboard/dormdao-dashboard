import { describe, expect, test } from "vitest";
import { buildPositions, buildSchoolStats, rankSchools, activePositions } from "@/lib/predictions/fund";
import type { Pitch, Quote, Round, Trade } from "@/lib/predictions/types";

const PERIOD_START = "2026-10-01";

const pitch = (p: Partial<Pitch>): Pitch => ({
  id: "p", school: "Oregon", roundNumber: 1, sector: "economics", analyst: "A", marketTitle: "Market", outcomeLabel: "Outcome",
  venue: "kalshi", market: { source: "manual" }, side: "YES", entryPrice: 0.5, impliedPrice: 0.7,
  sellLimit: null, sellLimitBefore: null, stopLoss: null, exitBy: null, thesis: [], status: "open", votes: null,
  exitPrice: null, exitedAt: null,
  ...p,
});

const round = (number: number, selectedPitchId: string | null, school = "Oregon", publishedAt = "2026-10-14"): Round => ({
  number, school, publishedAt, mediumUrl: null, summary: null, selectedPitchId,
});

const buy = (pitchId: string, contracts: number, price: number, executedAt = "2026-10-15"): Trade => ({
  id: `b-${pitchId}-${executedAt}`, pitchId, action: "buy", contracts, price, executedAt, reason: null,
});

const sell = (pitchId: string, contracts: number, price: number, executedAt = "2026-10-20"): Trade => ({
  id: `s-${pitchId}-${executedAt}`, pitchId, action: "sell", contracts, price, executedAt, reason: "manual",
});

const live = (price: number): Quote => ({ price, resolved: false, resolvedPrice: null, closesAt: null, fetchedAt: "" });
const settled = (resolvedPrice: number, closesAt = "2026-10-25"): Quote => ({
  price: resolvedPrice, resolved: true, resolvedPrice, closesAt, fetchedAt: "",
});

describe("buildPositions", () => {
  test("ignores pitches with no recorded fills", () => {
    // Arrange
    const pitches = [pitch({ id: "a" })];

    // Act
    const positions = buildPositions(pitches, [], {});

    // Assert
    expect(positions).toEqual([]);
  });

  test("marks an open position to the live price and reports unrealized P&L", () => {
    const positions = buildPositions([pitch({ id: "a" })], [buy("a", 100, 0.5)], { a: live(0.6) });

    expect(positions).toHaveLength(1);
    expect(positions[0].isOpen).toBe(true);
    expect(positions[0].capital).toBeCloseTo(50);
    expect(positions[0].pnl).toBeCloseTo(10);
    expect(positions[0].returnPct).toBeCloseTo(20);
    expect(positions[0].closedAt).toBeNull();
  });

  test("leaves P&L unknown for an open position with no current price", () => {
    const [position] = buildPositions([pitch({ id: "a" })], [buy("a", 100, 0.5)], { a: null });

    expect(position.isOpen).toBe(true);
    expect(position.pnl).toBeNull();
    expect(position.returnPct).toBeNull();
  });

  test("closes a position on a full sell before resolution, using realized proceeds", () => {
    const [position] = buildPositions([pitch({ id: "a" })], [buy("a", 100, 0.6), sell("a", 100, 0.85, "2026-10-22")], { a: live(0.3) });

    expect(position.isOpen).toBe(false);
    expect(position.pnl).toBeCloseTo(25);
    expect(position.closedAt).toBe("2026-10-22");
  });

  test("settles held contracts when the market resolves", () => {
    const [position] = buildPositions([pitch({ id: "a" })], [buy("a", 100, 0.8)], { a: settled(0, "2026-11-05") });

    expect(position.isOpen).toBe(false);
    expect(position.pnl).toBeCloseTo(-80);
    expect(position.returnPct).toBeCloseTo(-100);
    expect(position.closedAt).toBe("2026-11-05");
  });

  test("titles the position with the side the school holds", () => {
    const [position] = buildPositions(
      [pitch({ id: "a", marketTitle: "Alaska Senate", outcomeLabel: "Mary Peltola", side: "YES" })],
      [buy("a", 10, 0.89)],
      { a: live(0.9) },
    );

    expect(position.title).toBe("Alaska Senate — YES Mary Peltola");
  });
});

describe("buildSchoolStats", () => {
  const rounds = [round(1, "a"), round(2, "b"), round(3, "c", "Michigan")];
  const pitches = [
    pitch({ id: "a", roundNumber: 1 }),
    pitch({ id: "a2", roundNumber: 1 }),
    pitch({ id: "b", roundNumber: 2 }),
    pitch({ id: "c", roundNumber: 3, school: "Michigan" }),
  ];

  test("counts every pitch, funded or not, and keeps schools separate", () => {
    const stats = buildSchoolStats("Oregon", { rounds, pitches, trades: [], quotes: {} }, PERIOD_START);

    expect(stats.pitches).toBe(3);
    expect(buildSchoolStats("Michigan", { rounds, pitches, trades: [], quotes: {} }, PERIOD_START).pitches).toBe(1);
  });

  test("a school with no rounds is inactive with zero pitches", () => {
    const stats = buildSchoolStats("Cornell", { rounds, pitches, trades: [], quotes: {} }, PERIOD_START);

    expect(stats.pitches).toBe(0);
    expect(stats.status).toBe("inactive");
    expect(stats.returnPct).toBeNull();
  });

  test("a school that never traded shows no record or P&L rather than zeros", () => {
    const stats = buildSchoolStats("Cornell", { rounds, pitches, trades: [], quotes: {} }, PERIOD_START);

    expect(stats.wins).toBeNull();
    expect(stats.losses).toBeNull();
    expect(stats.pnlUsd).toBeNull();
  });

  test("portfolio return is total P&L over capital deployed, not an average of trade returns", () => {
    // a: $50 in, +$50 (+100%). b: $150 in, -$30 (-20%). Average would be +40%.
    const trades = [buy("a", 100, 0.5), buy("b", 300, 0.5)];
    const quotes = { a: settled(1), b: live(0.4) };

    const stats = buildSchoolStats("Oregon", { rounds, pitches, trades, quotes }, PERIOD_START);

    expect(stats.pnlUsd).toBeCloseTo(20);
    expect(stats.returnPct).toBeCloseTo(10);
    expect(stats.status).toBe("ranked");
  });

  test("win–loss counts only closed funded positions; open ones are excluded", () => {
    const trades = [buy("a", 100, 0.5), buy("b", 100, 0.5)];
    const stats = buildSchoolStats("Oregon", { rounds, pitches, trades, quotes: { a: settled(0), b: live(0.9) } }, PERIOD_START);

    expect(stats.wins).toBe(0);
    expect(stats.losses).toBe(1);
    expect(stats.open).toHaveLength(1);
    expect(stats.closed).toHaveLength(1);
  });

  test("breakeven closes are neither wins nor losses", () => {
    const trades = [buy("a", 100, 0.5), sell("a", 100, 0.5), buy("b", 100, 0.5), sell("b", 100, 0.5)];
    const stats = buildSchoolStats("Oregon", { rounds, pitches, trades, quotes: {} }, PERIOD_START);

    expect(stats.wins).toBe(0);
    expect(stats.losses).toBe(0);
    expect(stats.returnPct).toBe(0);
    expect(stats.status).toBe("ranked");
  });

  test("an executed pitch with no recorded fills makes the return unavailable, not zero", () => {
    const trades = [buy("a", 100, 0.5)];
    const stats = buildSchoolStats("Oregon", { rounds, pitches, trades, quotes: { a: settled(1) } }, PERIOD_START);

    expect(stats.missingFills).toBe(1);
    expect(stats.pnlUsd).toBeNull();
    expect(stats.returnPct).toBeNull();
    expect(stats.wins).toBeNull();
    expect(stats.status).toBe("unranked");
  });

  test("hides closes from before the period but keeps positions still open across it", () => {
    const oldRounds = [round(1, "a", "Oregon", "2026-05-01"), round(2, "b", "Oregon", "2026-05-08")];
    const trades = [
      buy("a", 100, 0.5, "2026-05-02"), sell("a", 100, 0.7, "2026-05-20"),
      buy("b", 100, 0.5, "2026-05-09"),
    ];

    const stats = buildSchoolStats("Oregon", { rounds: oldRounds, pitches, trades, quotes: { b: live(0.6) } }, PERIOD_START);

    expect(stats.closed).toHaveLength(0);
    expect(stats.open.map((p) => p.pitchId)).toEqual(["b"]);
    expect(stats.pnlUsd).toBeCloseTo(10);
  });

  test("lists closed positions newest close first", () => {
    const trades = [buy("a", 10, 0.5), sell("a", 10, 0.6, "2026-10-20"), buy("b", 10, 0.5), sell("b", 10, 0.6, "2026-10-28")];
    const stats = buildSchoolStats("Oregon", { rounds, pitches, trades, quotes: {} }, PERIOD_START);

    expect(stats.closed.map((p) => p.pitchId)).toEqual(["b", "a"]);
  });
});

describe("floating-point breakeven", () => {
  test("a round-trip at the same price is exactly zero, not a tiny loss", () => {
    const rounds = [round(1, "a")];
    const trades = [buy("a", 333, 0.1), sell("a", 333, 0.1)];

    const stats = buildSchoolStats("Oregon", { rounds, pitches: [pitch({ id: "a" })], trades, quotes: {} }, PERIOD_START);

    expect(stats.closed[0].pnl).toBe(0);
    expect(stats.losses).toBe(0);
  });
});

describe("rankSchools", () => {
  const base = { pitches: 0, wins: null, losses: null, pnlUsd: null, open: [], closed: [], missingFills: 0 };

  test("ranks known returns highest first, then unranked, then inactive", () => {
    const rows = rankSchools([
      { ...base, name: "Cornell", status: "inactive", returnPct: null },
      { ...base, name: "Texas", status: "unranked", returnPct: null },
      { ...base, name: "Michigan", status: "ranked", returnPct: 0 },
      { ...base, name: "Oregon", status: "ranked", returnPct: 8.4 },
    ]);

    expect(rows.map((r) => [r.name, r.rank])).toEqual([
      ["Oregon", 1], ["Michigan", 2], ["Texas", null], ["Cornell", null],
    ]);
  });
});

describe("activePositions", () => {
  test("collects open positions across schools and drops closed ones", () => {
    const rounds = [round(1, "a"), round(2, "c", "Michigan")];
    const pitches = [pitch({ id: "a", roundNumber: 1 }), pitch({ id: "c", roundNumber: 2, school: "Michigan" })];
    const trades = [buy("a", 10, 0.5), buy("c", 10, 0.5), sell("c", 10, 0.7)];

    const rows = activePositions({ rounds, pitches, trades, quotes: { a: live(0.6) } });

    expect(rows.map((p) => [p.school, p.pitchId])).toEqual([["Oregon", "a"]]);
  });
});

describe("positionHref", () => {
  test("links to the pitch page only for schools running a program", async () => {
    const { positionHref } = await import("@/lib/predictions/schools");

    expect(positionHref("p9", "Oregon")).toBe("/predictions/schools/oregon/pitches/p9");
    expect(positionHref("p1", "Cornell")).toBeNull();
  });
});
