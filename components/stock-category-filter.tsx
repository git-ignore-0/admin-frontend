"use client";

import { Button } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FarmProductCategoryFilter } from "@/components/farm-product-category-filter";
import { requestErrorMessage } from "@/lib/client-error";
import { listStoreCategories } from "@/lib/commerce-api";

export function StockCategoryFilter({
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
