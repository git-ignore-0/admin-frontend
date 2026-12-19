"use client";

import { Button, MultiSelect } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FarmProductCategoryFilter } from "@/components/farm-product-category-filter";
import { listFilterSelectProps, type ListFilterOptions } from "@/components/list-toolbar";
import { requestErrorMessage } from "@/lib/client-error";
import { listStoreCategories } from "@/lib/commerce-api";
import { stockHistoryTypes, type StockHistoryType } from "@/lib/stock-ledger-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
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
 * Pass `types` (empty for none) only where the movement type is a filter, as on the history.
 */
export function useStockFilters({
  farmId,
  categoryId,
  types,
  productId,
  farmFilter,
  onChange,
}: {
  farmId?: string;
  categoryId?: string;
  types?: readonly StockHistoryType[];
  productId?: string;
  farmFilter: StockFarmFilter;
  onChange: (change: {
    farmId: string | null;
    categoryId: string | null;
    types?: readonly StockHistoryType[] | null;
  }) => void;
}): ListFilterOptions {
  const { locale, t } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const hasTypes = types !== undefined;
  const filters = useListFilterDraft({
    categoryId: categoryId ?? null,
    farmId: farmId ?? null,
    types: types ?? [],
  });
  const applied =
    Number(Boolean(farmId)) + Number(Boolean(categoryId)) + Number(Boolean(types?.length));
  const apply = () =>
    onChange({
      farmId: filters.draft.farmId,
      categoryId: filters.draft.categoryId,
      ...(hasTypes ? { types: filters.draft.types.length ? filters.draft.types : null } : {}),
    });
  return {
    label: t.users.filter,
    activeCount: applied,
    clearLabel: t.common.clearFilters,
    onOpen: filters.reset,
    onDismiss: filters.reset,
    clearDisabled: !applied && !filters.changed,
    onClear: () => {
      filters.setDraft({ farmId: null, categoryId: null, types: [] });
      if (applied)
        onChange({ farmId: null, categoryId: null, ...(hasTypes ? { types: null } : {}) });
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
