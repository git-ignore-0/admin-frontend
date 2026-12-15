"use client";

import { Button, Group, Stack, Text } from "@mantine/core";
import { useId, useState } from "react";

import { AdminDateInput } from "@/components/admin-date-input";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { Tabs } from "@/components/nfv-controls";
import { adminDateInputToIso, formatAdminDate, isoDateToAdminInput } from "@/lib/admin-date";
import { STOCK_DATE_MAX, STOCK_DATE_MIN } from "@/lib/farm-stock";
import type { StockPeriod } from "@/lib/stock-ledger-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  isValidStockPeriod,
  stockPeriodForPreset,
  stockPeriodPreset,
  stockPeriodPresets,
  type StockPeriodPreset,
} from "@/lib/stock-ledger-navigation";

/**
 * Period presets with the applied dates beside them; "custom" opens two date
 * fields on the same row. The applied period lives in the caller's URL.
 */
export function StockPeriodFilter({
  period,
  disabled,
  onChange,
}: {
  period: StockPeriod;
  disabled?: boolean;
  onChange: (period: StockPeriod) => void;
}) {
  const { locale } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const id = useId();
  const applied = stockPeriodPreset(period);
  const [customOpen, setCustomOpen] = useState(applied === "custom");
  const [draft, setDraft] = useState(() => ({
    start: isoDateToAdminInput(period.start),
    end: isoDateToAdminInput(period.end),
  }));
  const [invalid, setInvalid] = useState(false);
  const preset: StockPeriodPreset = customOpen ? "custom" : applied;

  function choose(value: string) {
    const next = value as StockPeriodPreset;
    setInvalid(false);
    if (next === "custom") {
      setDraft({
        start: isoDateToAdminInput(period.start),
        end: isoDateToAdminInput(period.end),
      });
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    onChange(stockPeriodForPreset(next));
  }

  function apply() {
    const next = {
      start: adminDateInputToIso(draft.start) ?? "",
      end: adminDateInputToIso(draft.end) ?? "",
    };
    if (!isValidStockPeriod(next)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onChange(next);
  }

  return (
    <Stack gap={4}>
      <Group gap="sm" align="center">
        <Tabs
          label={s.period}
          value={preset}
          disabled={disabled}
          items={stockPeriodPresets.map((value) => ({ value, label: s.periodPresets[value] }))}
          onChange={choose}
        />
        {customOpen ? (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!disabled) apply();
            }}
          >
            <Group gap="xs" align="center" wrap="nowrap">
              <AdminDateInput
                id={`${id}-start`}
                aria-label={s.periodStart}
                style={{ width: 150 }}
                pickerLabel={s.openStartPicker}
                disabled={disabled}
                aria-invalid={invalid || undefined}
                min={STOCK_DATE_MIN}
                max={STOCK_DATE_MAX}
                value={draft.start}
                onValueChange={(start) => setDraft((current) => ({ ...current, start }))}
              />
              <Text c="dimmed" aria-hidden>
                –
              </Text>
              <AdminDateInput
                id={`${id}-end`}
                aria-label={s.periodEnd}
                style={{ width: 150 }}
                pickerLabel={s.openEndPicker}
                disabled={disabled}
                aria-invalid={invalid || undefined}
                min={STOCK_DATE_MIN}
                max={STOCK_DATE_MAX}
                value={draft.end}
                onValueChange={(end) => setDraft((current) => ({ ...current, end }))}
              />
              <Button type="submit" variant="default" disabled={disabled}>
                {s.applyPeriod}
              </Button>
            </Group>
          </form>
        ) : (
          <Text size="sm" c="dimmed">
            {s.filterPeriod
              .replace("{start}", formatAdminDate(period.start))
              .replace("{end}", formatAdminDate(period.end))}
          </Text>
        )}
      </Group>
      {invalid && (
        <Text size="sm" c="danger" role="alert">
          {s.periodInvalid}
        </Text>
      )}
    </Stack>
  );
}
