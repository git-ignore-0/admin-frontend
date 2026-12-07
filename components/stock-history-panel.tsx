"use client";

import type { ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { StockHistoryList } from "@/components/stock-history-list";
import type { StockHistoryType, StockPeriod } from "@/lib/stock-ledger-api";
import type { StockHistoryView } from "@/lib/stock-ledger-navigation";

export type StockHistoryChange = Partial<{
  types: readonly StockHistoryType[] | null;
  period: StockPeriod;
  historyPage: number;
}>;

/**
 * Movement history narrowed by the screen's Farm, product and period.
 * Movement types from ledger links can be cleared independently of the Farm.
 */
export function StockHistoryPanel({
  farmId,
  productId,
  view,
  farmFilter,
  onClearFarm,
  onChange,
  onAccessLost,
}: {
  farmId?: string;
  productId?: string;
  view: StockHistoryView;
  farmFilter: ReactNode;
  onClearFarm: () => void;
  onChange: (change: StockHistoryChange) => void;
  onAccessLost?: (cause: unknown) => void;
}) {
  const { t } = useAdminI18n();

  return (
    <StockHistoryList
      filter={{ farmId, productId, types: view.types, period: view.period, page: view.page }}
      columns={{ product: !productId, farm: !farmId }}
      filterPopover={{
        label: t.users.filter,
        activeCount: farmId ? 1 : 0,
        clearLabel: t.common.clearFilters,
        onClear: onClearFarm,
        children: farmFilter,
      }}
      onClearTypes={() => onChange({ types: null, historyPage: 1 })}
      onPage={(historyPage) => onChange({ historyPage })}
      onAccessLost={onAccessLost}
    />
  );
}
