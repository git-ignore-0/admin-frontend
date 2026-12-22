"use client";

import { Button, MultiSelect } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FarmProductCategoryFilter } from "@/components/farm-product-category-filter";
import { listFilterSelectProps, type ListFilterOptions } from "@/components/list-toolbar";
import { StockStatusSelect } from "@/components/stock-status-select";
import { requestErrorMessage } from "@/lib/client-error";
import { listStoreCategories } from "@/lib/commerce-api";
import { stockHistoryTypes, type StockHistoryType } from "@/lib/stock-ledger-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import { DEFAULT_STOCK_STATUS, narrowsByStock, type StockStatus } from "@/lib/stock-status";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";

function StockCategoryFilter({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const { t } = useAdminI18n();
  const categories = useQuery({
    queryKey: ["store-products", "stock", "categories"],
    queryFn: ({ signal }) => listStoreCategories(undefined, signal),
  });
  const waitingForNetwork = categories.isPaused && categories.isPending;
  return (
    <>
      <FarmProductCategoryFilter
        categories={categories.isSuccess ? categories.data : []}
        pending={categories.isPending && !waitingForNetwork}
        fetching={categories.isFetching}
        disabled={!categories.isSuccess}
        error={
          waitingForNetwork
            ? t.users.offline
            : categories.error
              ? requestErrorMessage(categories.error, t)
              : undefined
        }
        value={value ?? ""}
        onChange={(next) => onChange(next || null)}
      />
      {(categories.isError || waitingForNetwork) && value && (
        <Button type="button" variant="subtle" size="xs" onClick={() => onChange(null)}>
          {t.storeCatalog.clearCategory}
        </Button>
      )}
    </>
  );
}

export type StockFarmFilter = (
  value: string | null,
  onChange: (value: string | null) => void,
) => ReactNode;

/**
 * The screen resets both pages when the shared Farm, category or movement type changes.
 * Pass `types` (empty for none) only where the movement type is a filter, as on the history,
 * and `stockStatus` only where rows are filtered by it, as on the stock list.
 */
export function useStockFilters({
  farmId,
  categoryId,
  types,
  stockStatus,
  productId,
  farmFilter,
  onChange,
}: {
  farmId?: string;
  categoryId?: string;
  types?: readonly StockHistoryType[];
  stockStatus?: StockStatus;
  productId?: string;
  farmFilter: StockFarmFilter;
  onChange: (change: {
    farmId: string | null;
    categoryId: string | null;
    types?: readonly StockHistoryType[] | null;
    stockStatus?: StockStatus;
  }) => void;
}): ListFilterOptions {
  const { locale, t } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const hasTypes = types !== undefined;
  const filters = useListFilterDraft({
    categoryId: categoryId ?? null,
    farmId: farmId ?? null,
    types: types ?? [],
    stockStatus: stockStatus ?? null,
  });
  const narrowed =
    Number(Boolean(farmId)) + Number(Boolean(categoryId)) + Number(Boolean(types?.length));
  const applied = narrowed + Number(narrowsByStock(stockStatus));
  // Clearing returns to the defaults, which for the stock status still narrows the list.
  const atDefaults = !narrowed && (!stockStatus || stockStatus === DEFAULT_STOCK_STATUS);
  const apply = () =>
    onChange({
      farmId: filters.draft.farmId,
      categoryId: filters.draft.categoryId,
      ...(hasTypes ? { types: filters.draft.types.length ? filters.draft.types : null } : {}),
      ...(filters.draft.stockStatus ? { stockStatus: filters.draft.stockStatus } : {}),
    });
  return {
    label: t.users.filter,
    activeCount: applied,
    clearLabel: t.common.clearFilters,
    onOpen: filters.reset,
    onDismiss: filters.reset,
    clearDisabled: atDefaults && !filters.changed,
    onClear: () => {
      const cleared = stockStatus ? DEFAULT_STOCK_STATUS : null;
      filters.setDraft({ farmId: null, categoryId: null, types: [], stockStatus: cleared });
      if (!atDefaults)
        onChange({
          farmId: null,
          categoryId: null,
          ...(hasTypes ? { types: null } : {}),
          ...(cleared ? { stockStatus: cleared } : {}),
        });
    },
    apply: {
      label: t.users.applyFilters,
      disabled: !filters.changed,
      onApply: apply,
    },
    children: (
      <>
        {farmFilter(filters.draft.farmId, (value) =>
          filters.setDraft((current) => ({ ...current, farmId: value })),
        )}
        {!productId && (
          <StockCategoryFilter
            value={filters.draft.categoryId}
            onChange={(value) => filters.setDraft((current) => ({ ...current, categoryId: value }))}
          />
        )}
        {filters.draft.stockStatus && (
          <StockStatusSelect
            value={filters.draft.stockStatus}
            onChange={(value) =>
              filters.setDraft((current) => ({ ...current, stockStatus: value }))
            }
          />
        )}
        {hasTypes && (
          <MultiSelect
            {...listFilterSelectProps}
            label={s.historyColumns.type}
            placeholder={filters.draft.types.length ? undefined : s.allTypes}
            clearable
            data={stockHistoryTypes.map((type) => ({ value: type, label: s.historyTypes[type] }))}
            value={[...filters.draft.types]}
            onChange={(value) =>
              filters.setDraft((current) => ({ ...current, types: value as StockHistoryType[] }))
            }
          />
        )}
      </>
    ),
  };
}
