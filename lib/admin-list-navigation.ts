type ListSearch = Pick<URLSearchParams, "get" | "toString">;

export function readAdminListPage(search: Pick<URLSearchParams, "get">) {
  const page = Number(search.get("page"));
  return Number.isSafeInteger(page) && page > 0 && page <= 10_000 ? page : 1;
}

export function adminListHref(
  pathname: string,
  search: ListSearch,
  patch: Record<string, string> = {},
) {
  const next = new URLSearchParams(search.toString());
  for (const [key, value] of Object.entries(patch)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  return `${pathname}${next.size ? `?${next}` : ""}`;
}
