import { requirePredictionsAccess } from "@/lib/predictions/access";
import { loadPredictionOverview } from "@/lib/predictions/schoolRecords";
import { PREDICTION_PERIOD } from "@/lib/predictions/schools";
import { PredictionLeaderboardTable } from "@/components/predictions/PredictionLeaderboardTable";
import { ActiveTradesPanel } from "@/components/predictions/ActiveTradesPanel";

export const revalidate = 60;

// Prediction Markets overview: every DormDAO school ranked on the left, every
// open funded position on the right. Stacks on mobile.
export default async function PredictionsOverviewPage() {
  // Gate in the page itself, not only the layout: Next renders layouts and
  // pages in parallel, so a layout-only check still streams page data.
  await requirePredictionsAccess();
  const { schools, active } = await loadPredictionOverview();

  return (
    <div>
      <div className="mb-3">
        <h1 className="text-base font-semibold text-gray-900 dark:text-white leading-tight">Prediction Markets</h1>
        <p className="text-[11px] text-gray-700 dark:text-gray-400">How every school is doing, and what schools are trading right now.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <PredictionLeaderboardTable schools={schools} periodLabel={PREDICTION_PERIOD.label} />
        <ActiveTradesPanel positions={active} />
      </div>
    </div>
  );
}
