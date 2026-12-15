"use client";

import type { ReactNode } from "react";

import { StockCategoryFilter } from "@/components/stock-category-filter";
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
  onAccessLost,
}: {
  farmId?: string;
  categoryId?: string;
  productId?: string;
  view: StockHistoryView;
  farmFilter: (value: string | null, onChange: (value: string | null) => void) => ReactNode;
  onChange: (change: StockHistoryChange) => void;
  onAccessLost?: (cause: unknown) => void;
}) {
  const { t } = useAdminI18n();
  const filters = useListFilterDraft({ categoryId: categoryId ?? null, farmId: farmId ?? null });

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
      filterPopover={{
        label: t.users.filter,
        activeCount: Number(Boolean(farmId)) + Number(Boolean(categoryId)),
        clearLabel: t.common.clearFilters,
        onOpen: filters.reset,
        onDismiss: filters.reset,
        clearDisabled: !farmId && !categoryId && !filters.changed,
        onClear: () => {
          filters.setDraft({ farmId: null, categoryId: null });
          if (farmId || categoryId) onChange({ farmId: null, categoryId: null, historyPage: 1 });
        },
        apply: {
          label: t.users.applyFilters,
          disabled: !filters.changed,
          onApply: () => onChange({ ...filters.draft, historyPage: 1 }),
        },
        children: (
          <>
            {farmFilter(filters.draft.farmId, (value) =>
              filters.setDraft((current) => ({ ...current, farmId: value })),
            )}
            {!productId && (
              <StockCategoryFilter
                value={filters.draft.categoryId}
                onChange={(value) =>
                  filters.setDraft((current) => ({ ...current, categoryId: value }))
                }
              />
            )}
          </>
        ),
      }}
      onClearTypes={() => onChange({ types: null, historyPage: 1 })}
      onPage={(historyPage) => onChange({ historyPage })}
      onAccessLost={onAccessLost}
    />
  );
}
