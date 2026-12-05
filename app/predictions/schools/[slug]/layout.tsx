import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePredictionsAccess } from "@/lib/predictions/access";
import { predictionSchoolName, rosterSchoolName } from "@/lib/predictions/schools";
import { PredictionsNav } from "@/components/predictions/PredictionsNav";
import { SchoolLogo } from "@/components/SchoolLogo";
import { SchoolSocialLinks } from "@/components/SchoolSocialLinks";
import { getEffectiveSchoolSocials } from "@/lib/school-socials-store";
import { schoolDisplayName } from "@/lib/schoolData";

// Publishing links first, so visitors can find the pitch write-ups.
const LINK_ORDER = ["medium", "artemis", "website", "twitter", "linkedin", "instagram", "discord", "telegram", "github"] as const;

// One school's Prediction Markets page. Every DormDAO school has one (its
// overview); schools running a program also get the program tabs.
export default async function PredictionSchoolLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  await requirePredictionsAccess();
  const { slug } = await params;
  const name = rosterSchoolName(slug);
  if (!name) notFound();
  const socials = await getEffectiveSchoolSocials(name);

  return (
    <div>
      <Link href="/predictions" className="inline-flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white mb-3 transition-colors">
        <ArrowLeft className="w-3.5 h-3.5" /> Prediction Markets
      </Link>
      <div className="flex items-center gap-3 mb-3">
        <SchoolLogo name={name} size={36} />
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white leading-tight">{schoolDisplayName(name)}</h1>
          <p className="text-xs text-gray-700 dark:text-gray-400">Prediction Markets</p>
        </div>
      </div>
      <SchoolSocialLinks socials={socials} only={[...LINK_ORDER]} className="mb-4" />
      {predictionSchoolName(slug) && <PredictionsNav slug={slug} />}
      {children}
    </div>
  );
}
