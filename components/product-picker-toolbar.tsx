"use client";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ListToolbar, type ListFilterOptions } from "@/components/list-toolbar";
import { productPickerCopy } from "@/lib/product-picker-copy";

type Props = {
  busy: boolean;
  search: {
    value: string;
    appliedValue: string;
    onChange: (value: string) => void;
    onSubmit: (value: string) => void;
  };
  filterPopover: ListFilterOptions;
  onRefresh: () => void | Promise<void>;
  refreshing: boolean;
};

/** Shared controls; callers own the applied query, filters and catalog request. */
export function ProductPickerToolbar({
  busy,
  search,
  filterPopover,
  onRefresh,
  refreshing,
}: Props) {
  const { locale, t } = useAdminI18n();
  const copy = productPickerCopy[locale];
  return (
    <ListToolbar
      busy={busy}
      growSearch
      search={{
        ...search,
        label: copy.searchLabel,
        placeholder: copy.placeholder,
        submitLabel: t.storeCatalog.search,
        formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
        clearLabel: t.common.clearSearch,
        onClear: () => search.onSubmit(""),
      }}
      filterPopover={filterPopover}
      refresh={{ label: copy.refresh, onRefresh, loading: refreshing }}
    />
  );
}
