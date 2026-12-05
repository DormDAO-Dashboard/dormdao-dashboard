import Link from "next/link";
import { SchoolLogo } from "@/components/SchoolLogo";
import { schoolDisplayName } from "@/lib/schoolData";
import { predictionSchoolPath } from "@/lib/predictions/schools";
import { portfolioPct, toneClass, winLoss } from "@/lib/predictions/format";
import type { PredictionSchoolRecord } from "@/lib/predictions/schoolRecords";

const COLUMNS: Array<{ label: string; className: string }> = [
  { label: "#",          className: "text-left w-[9%]" },
  { label: "School",     className: "text-left" },
  { label: "USD Return", className: "text-right w-[22%]" },
  { label: "W–L",        className: "text-right w-[13%]" },
  { label: "Pitches",    className: "text-right w-[14%]" },
];

function ReturnCell({ school }: { school: PredictionSchoolRecord }) {
  if (school.status === "inactive") {
    return <span className="text-gray-700 dark:text-gray-400">No trades yet</span>;
  }
  if (school.returnPct === null) {
    return (
      <span className="text-gray-700 dark:text-gray-400">
        —
        {school.missingFills > 0 && <span className="block text-[10px] leading-tight">fills pending</span>}
      </span>
    );
  }
  return <span className={`font-mono ${toneClass(school.returnPct)}`}>{portfolioPct(school.returnPct)}</span>;
}

// Every DormDAO school, ranked by prediction-markets USD portfolio return.
// W–L and pitch count are context only; they don't affect rank.
export function PredictionLeaderboardTable({ schools, periodLabel }: { schools: PredictionSchoolRecord[]; periodLabel: string }) {
  return (
    <section className="flex flex-col overflow-hidden rounded-lg border border-yellow-500/50 bg-yellow-500/[0.02]">
      <div className="shrink-0 px-3 py-2 border-b border-yellow-500/30 bg-yellow-500/[0.04]">
        <h2 className="text-xs font-semibold text-gray-900 dark:text-white">Leaderboard</h2>
        <div className="text-[10px] text-gray-700 dark:text-gray-400 mt-0.5">{periodLabel} · ranked by USD portfolio return</div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed text-xs min-w-[420px]">
          <thead className="bg-white/95 dark:bg-gray-900/95">
            <tr className="border-b border-gray-200 dark:border-gray-800">
              {COLUMNS.map((c) => (
                <th key={c.label} scope="col" className={`px-3 py-2 whitespace-nowrap text-[10px] uppercase tracking-wide text-gray-700 dark:text-gray-400 ${c.className}`}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {schools.map((s) => (
              <tr key={s.slug} className="border-b border-gray-100 dark:border-gray-800/60 last:border-0 hover:bg-gray-50 dark:hover:bg-gray-800/30">
                <td className="px-3 py-2 font-mono text-gray-700 dark:text-gray-400">{s.rank ?? "—"}</td>
                <td className="px-3 py-2">
                  <Link href={predictionSchoolPath(s.slug)} className="flex items-center gap-2 text-gray-900 dark:text-white hover:text-primary">
                    <SchoolLogo name={s.name} size={20} />
                    <span className="truncate">{schoolDisplayName(s.name)}</span>
                  </Link>
                </td>
                <td className="px-3 py-2 text-right"><ReturnCell school={s} /></td>
                <td className="px-3 py-2 text-right font-mono text-gray-700 dark:text-gray-300">{winLoss(s.wins, s.losses)}</td>
                <td className="px-3 py-2 text-right font-mono text-gray-700 dark:text-gray-300">{s.pitches}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
