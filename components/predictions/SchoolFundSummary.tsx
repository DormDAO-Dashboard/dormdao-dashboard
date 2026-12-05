import Link from "next/link";
import { positionHref } from "@/lib/predictions/schools";
import { portfolioPct, signedUsd, toneClass, winLoss } from "@/lib/predictions/format";
import type { FundPosition, SchoolStats } from "@/lib/predictions/fund";

// A row that links to the pitch page when there is one, else plain content.
export function RowLink({ href, className, children }: { href: string | null; className: string; children: React.ReactNode }) {
  return href ? <Link href={href} className={className}>{children}</Link> : <div className={className}>{children}</div>;
}

const card = "rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/30";

// Total Pitches | Win–Loss | Return (%) | USD P&L — the same numbers as the
// school's leaderboard row.
export function SchoolStatsBar({ stats, periodLabel }: { stats: SchoolStats; periodLabel: string }) {
  const items = [
    { label: "Total Pitches", value: String(stats.pitches), tone: "" },
    { label: "Win–Loss", value: winLoss(stats.wins, stats.losses), tone: "" },
    { label: "Return (%)", value: stats.status === "inactive" ? "No trades yet" : portfolioPct(stats.returnPct), tone: toneClass(stats.returnPct) },
    { label: "USD P&L", value: signedUsd(stats.pnlUsd), tone: toneClass(stats.pnlUsd) },
  ];
  return (
    <section className={`${card} mb-6`} aria-label="School prediction market stats">
      <dl className="grid grid-cols-2 sm:grid-cols-4 divide-gray-200 dark:divide-gray-800 sm:divide-x">
        {items.map((item) => (
          <div key={item.label} className="px-4 py-3">
            <dt className="text-[10px] uppercase tracking-wide text-gray-700 dark:text-gray-400">{item.label}</dt>
            <dd className={`font-mono text-base mt-0.5 ${item.tone || "text-gray-900 dark:text-white"}`}>{item.value}</dd>
          </div>
        ))}
      </dl>
      <p className="px-4 pb-2 text-[10px] text-gray-700 dark:text-gray-400">
        {periodLabel}
        {stats.missingFills > 0 && ` · ${stats.missingFills} executed ${stats.missingFills === 1 ? "pick has" : "picks have"} no recorded fills yet, so return, P&L and record are unavailable`}
      </p>
    </section>
  );
}

function PositionRow({ position }: { position: FundPosition }) {
  return (
    <li className="border-b border-gray-100 dark:border-gray-800/60 last:border-0">
      <RowLink
        href={positionHref(position.pitchId, position.school)}
        className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-gray-50 dark:hover:bg-gray-800/30"
      >
        <span className="font-mono text-xs text-gray-700 dark:text-gray-400 w-8 shrink-0">#{position.roundNumber}</span>
        <span className="flex-1 min-w-0 truncate text-gray-900 dark:text-white">{position.title}</span>
        <span className={`w-16 shrink-0 text-right font-mono ${toneClass(position.returnPct)}`}>{portfolioPct(position.returnPct)}</span>
        <span className={`w-24 shrink-0 text-right font-mono ${toneClass(position.pnl)}`}>{signedUsd(position.pnl)}</span>
      </RowLink>
    </li>
  );
}

export function PositionsSection({ title, positions, empty }: { title: string; positions: FundPosition[]; empty: string }) {
  return (
    <section className={`${card} mb-6`}>
      <div className="flex items-center gap-3 px-4 py-2.5 border-b border-gray-200 dark:border-gray-800 text-[10px] uppercase tracking-wide text-gray-700 dark:text-gray-400">
        <h2 className="flex-1 text-xs font-semibold normal-case tracking-normal text-gray-900 dark:text-white">{title}</h2>
        <span className="w-16 text-right">Return</span>
        <span className="w-24 text-right">USD P&amp;L</span>
      </div>
      {positions.length === 0 ? (
        <p className="px-4 py-6 text-sm text-gray-700 dark:text-gray-400">{empty}</p>
      ) : (
        <ul>{positions.map((p) => <PositionRow key={p.pitchId} position={p} />)}</ul>
      )}
    </section>
  );
}
