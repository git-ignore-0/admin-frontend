import type { QueryClient } from "@tanstack/react-query";

import { storeOrderFarmOptionsKey } from "@/lib/admin-store-order-api";
import { isProtectedDataError } from "@/lib/client-error";
import { farmSupplyKey } from "@/lib/farm-query";
import { stockReportKey, type listStockHistory } from "@/lib/stock-ledger-api";

type StockHistoryPage = Awaited<ReturnType<typeof listStockHistory>>;

function markDeletedHistoryReferences(client: QueryClient, orderId: string) {
  client.setQueriesData<StockHistoryPage>(
    {
      queryKey: [...stockReportKey, "history"],
      // A history read denied access. Leave its cached data hidden.
      predicate: ({ state }) => !isProtectedDataError(state.error),
    },
    (page) => {
      if (!page) return;
      let changed = false;
      const data = page.data.map((row) => {
        if (!row.order || row.order.deleted || row.order.id.toLowerCase() !== orderId) return row;
        changed = true;
        return { ...row, order: { ...row.order, deleted: true } };
      });
      return changed ? { ...page, data } : undefined;
    },
  );
}

/** Retire cached links now and fetch fresh stock reports and affected Farm supply. */
export async function reconcileDeletedStoreOrderCache(
  client: QueryClient,
  orderId: string,
  farmIds: readonly string[],
) {
  const normalizedOrderId = orderId.toLowerCase();
  const farms = new Set(farmIds.map((id) => id.toLowerCase()));
  const queryKeys: (readonly string[])[] = [stockReportKey, ...Array.from(farms, farmSupplyKey)];
  if (farms.size > 0) queryKeys.push(storeOrderFarmOptionsKey);
  const filters = queryKeys.map((queryKey) => ({ queryKey }));

  // Invalidation alone joins an initial fetch. Cancel first so its pre-delete data
  // cannot win, and cancel before patching so a reversion does not restore old links.
  const cancellations = filters.map((filter) => client.cancelQueries(filter));
  markDeletedHistoryReferences(client, normalizedOrderId);
  await Promise.all(cancellations);
  // An already resolved fetch can still be delivering its snapshot to the cache.
  markDeletedHistoryReferences(client, normalizedOrderId);
  await Promise.all(filters.map((filter) => client.invalidateQueries(filter)));
}
