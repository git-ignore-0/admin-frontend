"use client";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";

/** Single-status lists own their navigation and use "" for all statuses. */
export function useStatusFilter<T extends string>(
  status: T | "",
  onApply: (value: T | "") => void,
) {
  const { t } = useAdminI18n();
  const { draft, setDraft, reset, changed } = useListFilterDraft({ status });

  function setValue(value: T | "") {
    setDraft({ status: value });
  }

  return {
    value: draft.status,
    setValue,
    popover: {
      label: t.users.filter,
      activeCount: Number(Boolean(status)),
      onOpen: reset,
      onDismiss: reset,
      clearLabel: t.common.clearFilters,
      clearDisabled: !status && !changed,
      onClear: () => {
        setValue("");
        if (status) onApply("");
      },
      apply: {
        label: t.users.applyFilters,
        disabled: !changed,
        onApply: () => onApply(draft.status),
      },
    },
  };
}
