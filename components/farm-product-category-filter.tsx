"use client";

import { Select } from "@mantine/core";
import { useMemo } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { listFilterSelectProps } from "@/components/list-toolbar";
import { buildCategoryOptions } from "@/lib/store-categories";
import type { StoreCategory } from "@/lib/types";

export function FarmProductCategoryFilter({
  categories,
  value,
  onChange,
  disabled,
  pending,
  fetching,
}: {
  categories: StoreCategory[];
  value: string;
  onChange: (value: string | null) => void;
  disabled: boolean;
  pending: boolean;
  fetching: boolean;
}) {
  const { locale, t } = useAdminI18n();
  const options = useMemo(
    () => [
      { value: "", label: t.storeCatalog.all },
      ...buildCategoryOptions(categories, locale),
    ],
    [categories, locale, t.storeCatalog.all],
  );
  return (
    <Select
      {...listFilterSelectProps}
      role="combobox"
      label={t.storeCatalog.category}
      searchable
      nothingFoundMessage={t.storeCatalog.noMatchingCategories}
      description={pending ? t.storeCatalog.loading : undefined}
      allowDeselect={false}
      disabled={disabled}
      aria-busy={fetching || undefined}
      value={value}
      onChange={onChange}
      data={options}
    />
  );
}
