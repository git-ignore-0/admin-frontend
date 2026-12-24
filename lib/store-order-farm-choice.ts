import type { QueryClient } from "@tanstack/react-query";

import type { StoreOrderFarmOptions } from "@/lib/admin-store-order-api";

/** The Farms that can fill one line today, and the one the Backend would pick. */
export type StoreOrderFarmOptionsRow = StoreOrderFarmOptions["lines"][number];

/** A line's chosen Farm, and the one taken back when its stock no longer covered the line. */
export type StoreOrderFarmChoice = { farmId: string; rejectedFarmId?: string };

/**
 * Fills the Farm the Backend proposes when none is chosen, and takes back a chosen Farm that
 * no longer holds the quantity, so the Admin picks again. Returns the same line when nothing
 * changes.
 */
export function followStoreOrderFarmOptions<T extends StoreOrderFarmChoice>(
  line: T,
  row: StoreOrderFarmOptionsRow | undefined,
  quantity: number | undefined,
): T {
  if (!row || quantity === undefined || line.rejectedFarmId) return line;
  if (line.farmId) {
    const selected = row.farms.find((farm) => farm.farm_id === line.farmId);
    if (selected && selected.available_quantity >= quantity) return line;
    return { ...line, farmId: "", rejectedFarmId: line.farmId };
  }
  const proposed = row.farms.find((farm) => farm.farm_id === row.suggested_farm_id);
  if (!proposed || proposed.available_quantity < quantity) return line;
  return { ...line, farmId: proposed.farm_id };
}

/**
 * Read an order's Farm options again after stock came in; `false` when that read failed, so
 * a line does not take a Farm over stock it never saw.
 */
export function readStoreOrderFarmsAgain(client: QueryClient, queryKey: readonly unknown[]) {
  return client.invalidateQueries({ queryKey }, { throwOnError: true }).then(
    () => true,
    () => false,
  );
}

/** Stock each Farm can sell today for one line, by lower-case Farm id. */
export function storeOrderFarmAvailability(row: StoreOrderFarmOptionsRow | undefined) {
  return row
    ? new Map(row.farms.map((farm) => [farm.farm_id.toLowerCase(), farm.available_quantity]))
    : undefined;
}
