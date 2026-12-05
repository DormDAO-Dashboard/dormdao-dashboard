import { notFound } from "next/navigation";
import { requirePredictionsAccess } from "@/lib/predictions/access";
import { loadSchoolStats } from "@/lib/predictions/schoolRecords";
import { PREDICTION_PERIOD, rosterSchoolName } from "@/lib/predictions/schools";
import { PositionsSection, SchoolStatsBar } from "@/components/predictions/SchoolFundSummary";

export const revalidate = 60;

// A school's Prediction Markets overview: stats bar, then open and closed
// positions. Same numbers as the school's row on the overview leaderboard.
export default async function PredictionSchoolOverviewPage({ params }: { params: Promise<{ slug: string }> }) {
  // Gate in the page itself, not only the layout: Next renders layouts and
  // pages in parallel, so a layout-only check still streams page data.
  await requirePredictionsAccess();
  const { slug } = await params;
  const name = rosterSchoolName(slug);
  if (!name) notFound();
  const stats = await loadSchoolStats(name);

  return (
    <div className="max-w-4xl">
      <SchoolStatsBar stats={stats} periodLabel={PREDICTION_PERIOD.label} />
      <PositionsSection title="Open Positions" positions={stats.open} empty="No open positions." />
      <PositionsSection title="Closed Positions" positions={stats.closed} empty={`No closed positions in the ${PREDICTION_PERIOD.label}.`} />
    </div>
  );
}
