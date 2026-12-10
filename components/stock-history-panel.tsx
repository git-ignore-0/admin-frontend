"use client";

import type { ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { StockHistoryList } from "@/components/stock-history-list";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";
import type { StockHistoryType, StockPeriod } from "@/lib/stock-ledger-api";
import type { StockHistoryView } from "@/lib/stock-ledger-navigation";

export type StockHistoryChange = Partial<{
  types: readonly StockHistoryType[] | null;
  period: StockPeriod;
  historyPage: number;
  farmId: string | null;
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
  onChange,
  onAccessLost,
}: {
  farmId?: string;
  productId?: string;
  view: StockHistoryView;
  farmFilter: (value: string | null, onChange: (value: string | null) => void) => ReactNode;
  onChange: (change: StockHistoryChange) => void;
  onAccessLost?: (cause: unknown) => void;
}) {
  const { t } = useAdminI18n();
  const filters = useListFilterDraft({ farmId: farmId ?? null });

  return (
    <StockHistoryList
      filter={{ farmId, productId, types: view.types, period: view.period, page: view.page }}
      columns={{ product: !productId, farm: !farmId }}
      filterPopover={{
        label: t.users.filter,
        activeCount: farmId ? 1 : 0,
        clearLabel: t.common.clearFilters,
        onOpen: filters.reset,
        onDismiss: filters.reset,
        clearDisabled: !farmId && !filters.draft.farmId,
        onClear: () => {
          filters.setDraft({ farmId: null });
          if (farmId) onChange({ farmId: null, historyPage: 1 });
        },
        apply: {
          label: t.users.applyFilters,
          disabled: !filters.changed,
          onApply: () => onChange({ farmId: filters.draft.farmId, historyPage: 1 }),
        },
        children: farmFilter(filters.draft.farmId, (value) => filters.setDraft({ farmId: value })),
      }}
      onClearTypes={() => onChange({ types: null, historyPage: 1 })}
      onPage={(historyPage) => onChange({ historyPage })}
      onAccessLost={onAccessLost}
    />
  );
}
