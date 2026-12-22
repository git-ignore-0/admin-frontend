/** Core's `stock_status` values, shared by the stock ledger and the order product picker. */
export const stockStatuses = ["in_stock", "out_of_stock", "all"] as const;
export type StockStatus = (typeof stockStatuses)[number];
export const DEFAULT_STOCK_STATUS: StockStatus = "in_stock";

/** Whether the status hides some products, so it counts as an applied filter. */
export function narrowsByStock(status: StockStatus | null | undefined): boolean {
  return Boolean(status) && status !== "all";
}

export function readStockStatus(value: string | null | undefined): StockStatus {
  return stockStatuses.find((status) => status === value) ?? DEFAULT_STOCK_STATUS;
}
