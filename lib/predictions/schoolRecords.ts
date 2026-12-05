import { loadAllWithQuotes } from "@/lib/predictions/load";
import { activePositions, buildSchoolStats, rankSchools, type FundPosition, type RankedSchool, type SchoolStats } from "@/lib/predictions/fund";
import { PREDICTION_PERIOD } from "@/lib/predictions/schools";
import { SCHOOL_NAMES } from "@/lib/schoolData";
import { slugify } from "@/lib/utils";

export interface PredictionSchoolRecord extends RankedSchool {
  slug: string;
}

export interface PredictionOverview {
  schools: PredictionSchoolRecord[];
  active: FundPosition[];
}

// Every DormDAO school (from the roster, not from whoever has traded), ranked
// by prediction-markets portfolio return, plus every open position.
export async function loadPredictionOverview(): Promise<PredictionOverview> {
  const data = await loadAllWithQuotes();
  const stats = SCHOOL_NAMES.map((name) => buildSchoolStats(name, data, PREDICTION_PERIOD.start));
  return {
    schools: rankSchools(stats).map((s) => ({ ...s, slug: slugify(s.name) })),
    active: activePositions(data),
  };
}

// One school's stats, computed the same way as its leaderboard row.
export async function loadSchoolStats(name: string): Promise<SchoolStats> {
  const data = await loadAllWithQuotes();
  return buildSchoolStats(name, data, PREDICTION_PERIOD.start);
}
