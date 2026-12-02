import { MembershipAssignmentForm } from "@/components/membership-assignment-form";
import { adminDictionaries } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-locale";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { csaCustomerHref, readCsaCustomerListContext } from "@/lib/csa-customers-query";

type AssignmentSearch = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ searchParams }: { searchParams: AssignmentSearch }) {
  const t = adminDictionaries[await getAdminLocale()];
  const { first } = await searchParams;
  return { title: first === "1" ? t.csaCustomers.assignPackage : t.memberships.assignmentTitle };
}

export default async function AssignMembershipPage({
  searchParams,
}: {
  searchParams: AssignmentSearch;
}) {
  const query = await searchParams;
  const userId =
    typeof query.userId === "string" && UUID_PATH_SEGMENT.test(query.userId)
      ? query.userId
      : undefined;
  const first = query.first === "1";
  const context = readCsaCustomerListContext({
    get: (name) => (typeof query[name] === "string" ? query[name] : null),
  });
  const listHref = csaCustomerHref(context);
  const successHref = csaCustomerHref(context, userId);
  const returnHref = !first && userId ? successHref : undefined;
  return (
    <MembershipAssignmentForm
      userId={userId}
      first={first}
      successHref={successHref}
      listHref={listHref}
      returnHref={returnHref}
    />
  );
}
