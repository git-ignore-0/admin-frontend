import { AdminDashboard } from "@/components/admin-dashboard";
import { adminDictionaries } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-locale";

export async function generateMetadata() {
  return { title: adminDictionaries[await getAdminLocale()].common.dashboard };
}
export default function Page() {
  return <AdminDashboard />;
}
