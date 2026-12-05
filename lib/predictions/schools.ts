import { slugify } from "@/lib/utils";
import { SCHOOL_NAMES } from "@/lib/schoolData";
import { SEASON_START_DATE } from "@/lib/seasonBaseline";

// Schools running a prediction-markets program: they get the full set of
// tabs (Latest Pitch, Portfolio, Performance, Archive, Submit Pitch). Every
// other DormDAO school still gets an overview page, so the leaderboard can
// show schools that haven't started yet.
export const PREDICTION_SCHOOLS = ["Oregon"] as const;

export const PREDICTION_SCHOOL_SLUGS: readonly string[] = PREDICTION_SCHOOLS.map((n) => slugify(n));

// The period the leaderboard and school stats cover: DormDAO's current season.
export const PREDICTION_PERIOD = { label: "2026–27 Season", start: SEASON_START_DATE } as const;

// A school running a program, by slug — gates the program tabs.
export function predictionSchoolName(slug: string): string | null {
  return PREDICTION_SCHOOLS.find((n) => slugify(n) === slug) ?? null;
}

// Any DormDAO school, by slug — every one has an overview page.
export function rosterSchoolName(slug: string): string | null {
  return SCHOOL_NAMES.find((n) => slugify(n) === slug) ?? null;
}

// A school's Prediction Markets overview page.
export function predictionSchoolPath(slug = "oregon"): string {
  return `/predictions/schools/${slug}`;
}

export function latestPitchPath(slug = "oregon"): string {
  return `${predictionSchoolPath(slug)}/latest`;
}

export function pitchHref(pitchId: string, slug = "oregon"): string {
  return `${predictionSchoolPath(slug)}/pitches/${pitchId}`;
}

// A pitch's page, or null when its school has no program tabs (the page
// would 404), so callers render plain text instead of a dead link.
export function positionHref(pitchId: string, school: string): string | null {
  const slug = slugify(school);
  return predictionSchoolName(slug) ? pitchHref(pitchId, slug) : null;
}
