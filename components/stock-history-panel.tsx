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
 * Movement types from ledger links can be cleared independently of the Farm.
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
  const filterPopover = useStockFilters({ farmId, categoryId, productId, farmFilter, onChange });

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
      onClearTypes={() => onChange({ types: null, historyPage: 1 })}
      onPage={(historyPage) => onChange({ historyPage })}
    />
  );
}
