import { requireAdmin } from "@/lib/admin-guard";
import { isDataCollectionPaused } from "@/lib/data-collection-store";
import { AdminSettingsSection } from "@/components/AdminSettingsSection";
import { AdminEmailTestSection } from "@/components/AdminEmailTestSection";

export const metadata = { title: "Admin Settings — Admin — Dorm™" };

export default async function AdminSettingsPage() {
  await requireAdmin();
  const paused = await isDataCollectionPaused();

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">Admin Settings</h1>
        <p className="text-gray-700 dark:text-gray-400 mt-1 text-sm">
          Site-wide settings, kill switches, and email delivery checks.
        </p>
      </div>

      <AdminSettingsSection initialPaused={paused} />
      <AdminEmailTestSection />
    </div>
  );
}
