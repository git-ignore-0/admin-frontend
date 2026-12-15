"use client";

import { Select } from "@mantine/core";
import { useMemo } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { listFilterSelectProps } from "@/components/list-toolbar";
import { buildCategoryOptions, type CategoryLabel } from "@/lib/store-categories";

type CategorySource =
  | { categories: CategoryLabel[]; categoryOptions?: never }
  | { categories?: never; categoryOptions: ReturnType<typeof buildCategoryOptions> };

export function FarmProductCategoryFilter({
  categories,
  categoryOptions,
  value,
  onChange,
  disabled,
  allowDeselect = false,
  searchable = true,
  pending,
  fetching,
  error,
}: CategorySource & {
  value: string;
  onChange: (value: string | null) => void;
  disabled: boolean;
  allowDeselect?: boolean;
  searchable?: boolean;
  pending: boolean;
  fetching: boolean;
  /** Why the categories could not be read; the filter stays disabled. */
  error?: string;
}) {
  const { locale, t } = useAdminI18n();
  const options = useMemo(
    () => [
      { value: "", label: t.storeCatalog.all },
      ...(categoryOptions ?? buildCategoryOptions(categories, locale)),
    ],
    [categories, categoryOptions, locale, t.storeCatalog.all],
  );
  const missing =
    value && !pending && !fetching && !disabled && !options.some((item) => item.value === value);
  return (
    <Select
      {...listFilterSelectProps}
      role="combobox"
      label={t.storeCatalog.category}
      searchable={searchable}
      nothingFoundMessage={t.storeCatalog.noMatchingCategories}
      description={pending ? t.storeCatalog.loading : undefined}
      allowDeselect={allowDeselect}
      disabled={disabled}
      aria-busy={fetching || undefined}
      error={error ?? (missing ? t.storeCatalog.missingCategory : undefined)}
      value={value}
      onChange={onChange}
      data={options}
    />
  );
}
