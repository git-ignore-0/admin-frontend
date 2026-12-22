"use client";

import { useStockFilters, type StockFarmFilter } from "@/components/stock-filters";
import { StockHistoryList } from "@/components/stock-history-list";
import type { StockHistoryType } from "@/lib/stock-ledger-api";
import type { StockHistoryView } from "@/lib/stock-ledger-navigation";

type StockHistoryChange = Partial<{
  types: readonly StockHistoryType[] | null;
  historyPage: number;
  farmId: string | null;
  categoryId: string | null;
}>;

/**
 * Movement history narrowed by the screen's Farm, product and period.
 * The movement type is a filter like the Farm; ledger links arrive with it already applied.
 */
export function StockHistoryPanel({
  farmId,
  categoryId,
  productId,
  view,
  farmFilter,
  onChange,
}: {
  farmId?: string;
  categoryId?: string;
  productId?: string;
  view: StockHistoryView;
  farmFilter: StockFarmFilter;
  onChange: (change: StockHistoryChange) => void;
}) {
  const filterPopover = useStockFilters({
    farmId,
    categoryId,
    types: view.types ?? [],
    productId,
    farmFilter,
    onChange,
  });

  return (
    <StockHistoryList
      filter={{
        farmId,
        categoryId,
        productId,
        types: view.types,
        period: view.period,
        page: view.page,
      }}
      columns={{ product: !productId, farm: !farmId }}
      filterPopover={filterPopover}
      onPage={(historyPage) => onChange({ historyPage })}
    />
  );
}
