import { PageHeading } from "@/components/page-heading";
import { RewardList } from "@/components/reward-list";
import { adminDictionaries } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-locale";

export async function generateMetadata() {
  const t = adminDictionaries[await getAdminLocale()];
  return { title: t.common.rewards };
}

export default async function RewardsPage() {
  const t = adminDictionaries[await getAdminLocale()];
  return (
    <>
      <PageHeading title={t.common.rewards} visuallyHiddenTitle />
      <RewardList />
    </>
  );
}
