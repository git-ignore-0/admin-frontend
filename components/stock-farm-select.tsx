"use client";

import { Select } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { keepPreviousData, queryOptions, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { listFilterSelectProps } from "@/components/list-toolbar";
import { farmLabelKey, farmListKey } from "@/lib/farm-query";
import { getFarm, listFarms } from "@/lib/farms-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import type { Farm } from "@/lib/types";

/** One read per Farm and session: names rarely change while a stock screen is open. */
export function stockFarmQuery(farmId: string) {
  return queryOptions({
    queryKey: farmLabelKey(farmId),
    queryFn: ({ signal }) => getFarm(farmId, signal),
    staleTime: 5 * 60_000,
  });
}

export function farmName(farm: Pick<Farm, "name_vi" | "name_en">, locale: string) {
  return locale === "vi" ? farm.name_vi : farm.name_en;
}

/**
 * Searchable Farm picker. Farms load only while the dropdown is open and share
 * the Farm list cache, so opening it again costs no request. A screen that has
 * already read the selected Farm passes it as `selectedFarm` to skip the label read.
 */
export function StockFarmSelect({
  value,
  onChange,
  label,
  placeholder,
  clearable = true,
  disabled,
  inPopover = false,
  error,
  selectedFarm,
  unresolvedLabel,
  activeOnly = false,
  exclude,
}: {
  value?: string;
  onChange: (farmId: string | null) => void;
  label: string;
  placeholder?: string;
  /** Off where a Farm must stay chosen, as on the receipt screen. */
  clearable?: boolean;
  disabled?: boolean;
  inPopover?: boolean;
  error?: string;
  /** The selected Farm as the screen already has it; `null` while it is still loading. */
  selectedFarm?: Pick<Farm, "name_vi" | "name_en"> | null;
  unresolvedLabel?: string;
  /** Only active Farms, for a choice that starts something new with one. */
  activeOnly?: boolean;
  /** Farms not to offer, by lower-case id. */
  exclude?: ReadonlySet<string>;
}) {
  const { locale } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const [opened, setOpened] = useState(false);
  const [input, setInput] = useState("");
  const [picked, setPicked] = useState<Pick<Farm, "id" | "name_vi" | "name_en">>();
  const pickedFarm = picked?.id === value ? picked : undefined;
  const selected = useQuery({
    ...stockFarmQuery(value ?? ""),
    enabled: Boolean(value) && selectedFarm === undefined && !pickedFarm,
  });
  const known = selectedFarm === undefined ? (pickedFarm ?? selected.data) : selectedFarm;
  const selectedLabel = known ? farmName(known, locale) : value ? unresolvedLabel : undefined;
  // Mantine fills the search box with the chosen label; that is not a search.
  const typed = input.trim() === selectedLabel ? "" : input.trim();
  const [search] = useDebouncedValue(typed, 250);
  // Every Farm unless asked otherwise: Core accepts supply for an inactive Farm, which can be
  // activated again.
  const farms = useQuery({
    queryKey: [...farmListKey, { search, status: activeOnly ? "true" : "", page: 1 }],
    queryFn: ({ signal }) =>
      listFarms({ search, page: 1, ...(activeOnly && { is_active: true }) }, signal),
    enabled: opened,
    placeholderData: keepPreviousData,
  });
  const options = new Map<string, string>();
  if (value && selectedLabel) options.set(value, selectedLabel);
  for (const farm of farms.data?.data ?? [])
    if (!exclude?.has(farm.id.toLowerCase())) options.set(farm.id, farmName(farm, locale));

  return (
    <Select
      {...(inPopover ? listFilterSelectProps : {})}
      role="combobox"
      label={label}
      placeholder={placeholder ?? s.allFarms}
      searchable
      clearable={clearable}
      disabled={disabled}
      error={error}
      value={value ?? null}
      data={[...options].map(([id, name]) => ({ value: id, label: name }))}
      filter={({ options: all }) => all}
      nothingFoundMessage={farms.isFetching ? s.loadingFarms : s.noFarms}
      searchValue={input}
      onSearchChange={setInput}
      onDropdownOpen={() => setOpened(true)}
      // Closed, the list is not shown: do not refetch it on window focus.
      onDropdownClose={() => setOpened(false)}
      onChange={(id) => {
        setPicked(farms.data?.data.find((farm) => farm.id === id));
        onChange(id);
      }}
    />
  );
}
