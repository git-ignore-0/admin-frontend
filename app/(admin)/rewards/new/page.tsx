import { PageHeading } from "@/components/page-heading";
import { RewardEditor } from "@/components/reward-editor";
import { adminDictionaries } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-locale";

export async function generateMetadata() {
  const t = adminDictionaries[await getAdminLocale()];
  return { title: t.rewards.newTitle };
}

export default async function NewRewardPage() {
  const t = adminDictionaries[await getAdminLocale()];
  return (
    <>
      <PageHeading title={t.rewards.newTitle} visuallyHiddenTitle />
      <RewardEditor />
    </>
  );
}
