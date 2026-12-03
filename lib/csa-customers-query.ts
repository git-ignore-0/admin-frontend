import { isoDateToAdminInput } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { requirePaginatedList, requireResponseEntity } from "@/lib/api-response";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse } from "@/lib/client-error";
import {
  membershipStatuses,
  type AdminMembership,
  type MembershipStatus,
  type PaginationMeta,
} from "@/lib/types";

export const csaCustomerPath = "/csa-customers";

export function readCsaCustomerListContext(params: Pick<URLSearchParams, "get">) {
  const page = Number(params.get("page"));
  const status: MembershipStatus | "" =
    membershipStatuses.find((value) => value === params.get("membership_status")) ?? "";
  return {
    search: (params.get("search") ?? "").trim(),
    status,
    page: Number.isSafeInteger(page) && page > 0 && page <= 10_000 ? page : 1,
  };
}

export type CustomerListContext = ReturnType<typeof readCsaCustomerListContext>;

function csaCustomerSearch({ search, status, page }: CustomerListContext) {
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (status) params.set("membership_status", status);
  if (page > 1) params.set("page", String(page));
  return params;
}

export function csaCustomerHref(context: CustomerListContext, id?: string) {
  const query = csaCustomerSearch(context).toString();
  const path = id ? `${csaCustomerPath}/${encodeURIComponent(id)}` : csaCustomerPath;
  return query ? `${path}?${query}` : path;
}

export function csaCustomerAssignmentHref(context: CustomerListContext, id: string, first = false) {
  const params = csaCustomerSearch(context);
  params.set("userId", id);
  if (first) params.set("first", "1");
  return `/memberships/assign?${params}`;
}

export function csaMembershipHref(context: CustomerListContext, membershipId: string) {
  const query = csaCustomerSearch(context).toString();
  const path = `/memberships/${encodeURIComponent(membershipId)}`;
  return query ? `${path}?${query}` : path;
}

export type MembershipGroup = "ongoing" | "history";
type MembershipPage = PaginationMeta & { next_available_start_date: string };

export function requireMembershipOwner(item: AdminMembership, userId = item?.user_id) {
  requireResponseEntity(item);
  if (
    typeof item.user_id !== "string" ||
    !UUID_PATH_SEGMENT.test(item.user_id) ||
    item.user_id.toLowerCase() !== userId?.toLowerCase()
  ) {
    throw invalidApiResponse();
  }
  const user = requireResponseEntity(item.user, item.user_id);
  if (
    typeof user.name !== "string" ||
    (user.email !== null && typeof user.email !== "string") ||
    (user.phone !== null && typeof user.phone !== "string")
  ) {
    throw invalidApiResponse();
  }
  return item;
}

export async function fetchAdminUserMemberships(
  id: string,
  locale: AdminLocale,
  page: number,
  group?: MembershipGroup,
  search?: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ user_id: id, locale, page: String(page) });
  if (group) params.set("group", group);
  if (search) params.set("search", search);
  const result = requirePaginatedList(
    await apiEnvelope<AdminMembership[], MembershipPage>(`admin/memberships?${params}`, {
      signal,
    }),
    (item) => {
      requireMembershipOwner(item, id);
      const ongoing = ["active", "frozen", "scheduled"].includes(item.status);
      if (
        !membershipStatuses.includes(item.status) ||
        (group && ongoing !== (group === "ongoing")) ||
        typeof item.package_name !== "string" ||
        typeof item.farmbrite_order_reference !== "string" ||
        !isoDateToAdminInput(item.start_date) ||
        !isoDateToAdminInput(item.end_date)
      ) {
        throw invalidApiResponse();
      }
    },
    page,
  );
  if (!isoDateToAdminInput(result.meta.next_available_start_date)) throw invalidApiResponse();
  return result;
}
