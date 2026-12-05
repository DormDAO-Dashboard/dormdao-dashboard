import { SchoolLogo } from "@/components/SchoolLogo";
import { schoolDisplayName } from "@/lib/schoolData";
import { positionHref } from "@/lib/predictions/schools";
import { signedUsd, toneClass } from "@/lib/predictions/format";
import type { FundPosition } from "@/lib/predictions/fund";
import { RowLink } from "@/components/predictions/SchoolFundSummary";

// Every position a school still holds, across all schools. Pitches and
// unfilled orders never appear here; a fully exited or settled position
// drops off on the next refresh.
export function ActiveTradesPanel({ positions }: { positions: FundPosition[] }) {
  return (
    <section className="flex flex-col overflow-hidden rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900/30">
      <div className="shrink-0 px-3 py-2 border-b border-gray-200 dark:border-gray-800">
        <h2 className="text-xs font-semibold text-gray-900 dark:text-white">Active Trades</h2>
        <div className="text-[10px] text-gray-700 dark:text-gray-400 mt-0.5">Open funded positions · current USD P&amp;L</div>
      </div>
      {positions.length === 0 ? (
        <p className="px-3 py-12 text-center text-xs text-gray-700 dark:text-gray-400">No active trades right now</p>
      ) : (
        <ul>
          {positions.map((p) => (
            <li key={p.pitchId} className="border-b border-gray-100 dark:border-gray-800/60 last:border-0">
              <RowLink
                href={positionHref(p.pitchId, p.school)}
                className="flex items-center gap-3 px-3 py-2 text-xs hover:bg-gray-50 dark:hover:bg-gray-800/30"
              >
                <SchoolLogo name={p.school} size={20} />
                <span className="sr-only">{schoolDisplayName(p.school)}:</span>
                <span className="flex-1 min-w-0 truncate text-gray-900 dark:text-white">{p.title}</span>
                <span className={`shrink-0 text-right font-mono ${toneClass(p.pnl)}`}>{signedUsd(p.pnl)}</span>
              </RowLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
