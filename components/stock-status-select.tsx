"use client";

import { Select } from "@mantine/core";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { listFilterSelectProps } from "@/components/list-toolbar";
import { readStockStatus, stockStatuses, type StockStatus } from "@/lib/stock-status";

export function StockStatusSelect({
  value,
  disabled,
  onChange,
}: {
  value: StockStatus;
  disabled?: boolean;
  onChange: (value: StockStatus) => void;
}) {
  const { t } = useAdminI18n();
  return (
    <Select
      {...listFilterSelectProps}
      role="combobox"
      label={t.stockStatus.label}
      allowDeselect={false}
      disabled={disabled}
      data={stockStatuses.map((status) => ({
        value: status,
        label: t.stockStatus.options[status],
      }))}
      value={value}
      onChange={(next) => onChange(readStockStatus(next))}
    />
  );
}
