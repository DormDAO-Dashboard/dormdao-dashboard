import { notFound } from "next/navigation";
import { requirePredictionsAccess } from "@/lib/predictions/access";
import { predictionSchoolName } from "@/lib/predictions/schools";

// Latest Pitch, Portfolio, Performance, Archive, Submit Pitch and pitch pages
// exist only for schools running a program (PREDICTION_SCHOOLS). Every other
// school has just its overview page.
export default async function PredictionProgramLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  await requirePredictionsAccess();
  const { slug } = await params;
  if (!predictionSchoolName(slug)) notFound();
  return children;
}
