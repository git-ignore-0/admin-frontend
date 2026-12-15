import { requirePaginatedList } from "@/lib/api-response";
import { apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse } from "@/lib/client-error";
import { requireReward } from "@/lib/rewards";
import type { PaginationMeta, Reward } from "@/lib/types";

/** Publish the collection only after every existing API page has been validated. */
export async function listAllAdminRewards(signal: AbortSignal) {
  const items: Reward[] = [];
  const identities = new Set<string>();
  let total = 0;
  let pageSize = 0;
  let pages = 1;

  for (let page = 1; page <= pages; page += 1) {
    signal.throwIfAborted();
    const response = await apiEnvelope<Reward[], PaginationMeta>(`admin/rewards?page=${page}`, {
      signal,
    });
    signal.throwIfAborted();
    const { data, meta } = requirePaginatedList(response, requireReward, page);
    if (page === 1) {
      total = meta.total;
      pageSize = meta.page_size;
      pages = Math.max(1, Math.ceil(total / pageSize));
    }
    if (
      meta.total !== total ||
      meta.page_size !== pageSize ||
      data.length !== Math.min(pageSize, Math.max(0, total - (page - 1) * pageSize))
    ) {
      throw invalidApiResponse();
    }
    for (const item of data) {
      const identity = item.id.toLowerCase();
      if (identities.has(identity)) throw invalidApiResponse();
      identities.add(identity);
      items.push(item);
    }
  }
  return { items, pageSize };
}
