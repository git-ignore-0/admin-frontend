import { notifyManager, queryOptions, type QueryClient } from "@tanstack/react-query";
import { listStoreCategories } from "@/lib/commerce-api";
import { invalidateFarmDetail } from "@/lib/farm-detail-snapshot";
import { farmListKey, farmSupplyKey } from "@/lib/farm-query";
import { getFarmProduct, listFarmStockBatches } from "@/lib/farms-api";
import type { FarmBatchScope, FarmProduct } from "@/lib/types";
import { stockReportKey } from "@/lib/stock-ledger-api";

export type FarmBatchFilter = {
  scope: FarmBatchScope;
  /** ISO dates; batches whose selling days overlap them. */
  period?: { start: string; end: string };
  page: number;
};

export function farmProductCategoriesQuery(farmId: string) {
  return queryOptions({
    queryKey: [...farmSupplyKey(farmId), "product-categories"],
    queryFn: ({ signal }) => listStoreCategories(undefined, signal),
  });
}

export function farmSourceQuery(farmId: string, productId: string) {
  return queryOptions({
    queryKey: [...farmSupplyKey(farmId), "source", productId],
    queryFn: ({ signal }) => getFarmProduct(farmId, productId, signal),
  });
}

export function farmBatchQuery(source: FarmProduct, filter: FarmBatchFilter) {
  return queryOptions({
    queryKey: [
      ...farmSupplyKey(source.farm_id),
      "batches",
      source.product_id,
      source.id,
      source.supply_generation,
      source.version,
      source.supply_status,
      filter,
    ],
    queryFn: ({ signal }) =>
      listFarmStockBatches(source.farm_id, source.product_id, filter, { signal, source }),
  });
}

export function invalidateFarmProductLinks(
  client: QueryClient,
  farmId: string,
  productIds: readonly string[],
  confirmed: boolean,
) {
  const scope = farmSupplyKey(farmId);
  const ids = new Set(productIds);
  notifyManager.batch(() => {
    if (confirmed) {
      invalidateFarmDetail(client, farmId);
      void client.invalidateQueries({ queryKey: farmListKey });
      // The stock screens list supplying Farms and their stock.
      void client.invalidateQueries({ queryKey: stockReportKey });
    }
    void client.invalidateQueries({
      queryKey: scope,
      predicate: ({ queryKey }) => {
        const group = queryKey[scope.length];
        const productId = queryKey[scope.length + 1];
        return (
          group === "available" ||
          group === "list" ||
          group === "eligible" ||
          ((group === "source" || group === "batches" || group === "history") &&
            typeof productId === "string" &&
            ids.has(productId))
        );
      },
    });
  });
}
