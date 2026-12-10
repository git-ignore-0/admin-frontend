import { adminListHref, readAdminListPage } from "@/lib/admin-list-navigation";

export function readRewardListContext(params: Pick<URLSearchParams, "get">) {
  const active = params.get("is_active");
  return {
    page: readAdminListPage(params),
    search: params.get("search")?.trim() ?? "",
    active: active === "true" || active === "false" ? active : "",
  } as const;
}

/** Carry only supported list context through create, edit, Cancel, and breadcrumbs. */
export function rewardHref(search: Pick<URLSearchParams, "get">, id?: string) {
  const context = new URLSearchParams();
  const { search: query, active, page } = readRewardListContext(search);
  if (query) context.set("search", query);
  if (active) context.set("is_active", active);
  if (page > 1) context.set("page", String(page));
  return adminListHref(id ? `/rewards/${encodeURIComponent(id)}` : "/rewards", context);
}
