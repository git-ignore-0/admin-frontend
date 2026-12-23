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
