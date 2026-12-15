"use client";

import { Button } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FarmProductCategoryFilter } from "@/components/farm-product-category-filter";
import type { ListFilterOptions } from "@/components/list-toolbar";
import { requestErrorMessage } from "@/lib/client-error";
import { listStoreCategories } from "@/lib/commerce-api";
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

/** The screen resets both pages when the shared Farm or category changes. */
export function useStockFilters({
  farmId,
  categoryId,
  productId,
  farmFilter,
  onChange,
}: {
  farmId?: string;
  categoryId?: string;
  productId?: string;
  farmFilter: StockFarmFilter;
  onChange: (change: { farmId: string | null; categoryId: string | null }) => void;
}): ListFilterOptions {
  const { t } = useAdminI18n();
  const filters = useListFilterDraft({ categoryId: categoryId ?? null, farmId: farmId ?? null });
  return {
    label: t.users.filter,
    activeCount: Number(Boolean(farmId)) + Number(Boolean(categoryId)),
    clearLabel: t.common.clearFilters,
    onOpen: filters.reset,
    onDismiss: filters.reset,
    clearDisabled: !farmId && !categoryId && !filters.changed,
    onClear: () => {
      filters.setDraft({ farmId: null, categoryId: null });
      if (farmId || categoryId) onChange({ farmId: null, categoryId: null });
    },
    apply: {
      label: t.users.applyFilters,
      disabled: !filters.changed,
      onApply: () => onChange(filters.draft),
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
      </>
    ),
  };
}
