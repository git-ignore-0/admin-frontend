"use client";

import { formatWeightKg, parseCommerceQuantity } from "@/lib/commerce-quantity";
import { Box, Stack } from "@mantine/core";
import { useId, useState, type ReactNode, type RefObject } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { StockBatchFields } from "@/components/stock-batch-fields";
import { adminDateInputToIso } from "@/lib/admin-date";
import {
  stockBatchDateDraft,
  validateStockBatchInput,
  type StockBatchDraft,
  type StockBatchFieldErrors,
  type StockBatchPreset,
} from "@/lib/farm-stock";
import { farmsCopy } from "@/lib/farms-copy";
import type { FarmStockBatch, StockBatchInput } from "@/lib/types";

/** Editable fields for an existing Farm stock batch. */
export function FarmBatchDialog({
  title,
  confirmLabel,
  batch,
  restrictIncrease,
  busy,
  blocked,
  error,
  feedback,
  fallbackFocusRef,
  onCancel,
  onSubmit,
}: {
  title: string;
  confirmLabel: string;
  batch: FarmStockBatch;
  restrictIncrease?: boolean;
  busy: boolean;
  blocked: boolean;
  error?: string;
  feedback?: ReactNode;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onSubmit: (values: StockBatchInput) => void;
}) {
  const { locale, t } = useAdminI18n();
  const c = farmsCopy(locale);
  const form = useId();
  const [preset, setPreset] = useState<StockBatchPreset>("custom");
  const [draft, setDraft] = useState<StockBatchDraft>(() => ({
    ...stockBatchDateDraft(batch),
    quantityLocale: locale,
    quantity:
      batch.sale_mode === "weight"
        ? formatWeightKg(batch.quantity_units, locale, false)
        : String(batch.quantity_units),
  }));
  const [errors, setErrors] = useState<StockBatchFieldErrors>({});
  const limits = restrictIncrease
    ? { start: batch.start_date, end: batch.end_date, quantity: batch.quantity_units }
    : undefined;
  const start = limits && adminDateInputToIso(draft.start_date);
  const end = limits && adminDateInputToIso(draft.end_date);
  const exceedsLimits = Boolean(
    limits &&
    ((start && start < limits.start) ||
      (end && end > limits.end) ||
      (parseCommerceQuantity(draft.quantity, {
        saleMode: batch.sale_mode,
        locale: draft.quantityLocale ?? locale,
      }).value ?? 0) > limits.quantity),
  );
  const disabled = busy || blocked;

  return (
    <ConfirmationDialog
      title={title}
      size="xl"
      busy={busy}
      busyLabel={c.saving}
      cancelLabel={c.cancel}
      confirmLabel={confirmLabel}
      confirmDisabled={disabled || exceedsLimits}
      error={error || (exceedsLimits ? t.storeCatalog.batchIncreaseBlocked : undefined)}
      formId={form}
      onCancel={onCancel}
      fallbackFocusRef={fallbackFocusRef}
    >
      <Box
        component="form"
        id={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || exceedsLimits) return;
          const result = validateStockBatchInput(draft, undefined, {
            saleMode: batch.sale_mode,
            locale,
          });
          if (result.value && result.value.quantity_units < batch.net_sold_quantity) {
            setErrors({ quantity: "stock_sold" });
            return;
          }
          setErrors(result.errors);
          if (result.value) onSubmit(result.value);
        }}
      >
        <Stack>
          <StockBatchFields
            draft={draft}
            errors={errors}
            labels={c}
            preset={preset}
            saleMode={batch.sale_mode}
            unitSize={batch.unit_size}
            unitLabel={locale === "vi" ? batch.unit_label_vi : batch.unit_label_en}
            // Core dates sales and write-offs from the selling start, so it stays put.
            startDisabled={batch.status === "active" || Boolean(batch.written_off_quantity)}
            disabled={disabled}
            limits={limits}
            onChange={(value) => {
              setDraft(value);
              setErrors({});
            }}
            onPresetChange={setPreset}
          />
        </Stack>
      </Box>
      {feedback}
    </ConfirmationDialog>
  );
}
