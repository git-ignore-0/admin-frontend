"use client";

import { Box, Stack, Text } from "@mantine/core";
import { useId, useState, type ReactNode, type RefObject } from "react";

import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { FormField, FormSelect, FormTextarea } from "@/components/nfv-controls";
import { formatAdminDate } from "@/lib/admin-date";
import { formatCommerceQuantity, weightDraftText } from "@/lib/commerce-quantity";
import { commerceWeightCopy } from "@/lib/commerce-weight-copy";
import { farmsCopy } from "@/lib/farms-copy";
import {
  STOCK_WRITE_OFF_REASON_MAX,
  validateStockWriteOff,
  type StockWriteOffDraft,
  type StockWriteOffErrors,
} from "@/lib/stock-ledger";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  manualStockWriteOffKinds,
  type FarmStockBatch,
  type ManualStockWriteOffKind,
  type StockWriteOffInput,
} from "@/lib/types";

/** Record damaged or lost units for one current batch. */
export function StockWriteOffDialog({
  batch,
  busy,
  blocked,
  error,
  feedback,
  fallbackFocusRef,
  onCancel,
  onSubmit,
}: {
  batch: FarmStockBatch;
  busy: boolean;
  blocked: boolean;
  error?: string;
  feedback?: ReactNode;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onSubmit: (input: StockWriteOffInput) => void;
}) {
  const { locale } = useAdminI18n();
  const c = farmsCopy(locale);
  const s = stockLedgerCopy(locale);
  const weightCopy = commerceWeightCopy(locale);
  const form = useId();
  // One key per opened dialog. Core writes nothing for a rejected attempt, so a
  // corrected resubmit may reuse it; a replay of a committed attempt returns that row.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [draft, setDraft] = useState<StockWriteOffDraft>({
    kind: "damaged",
    quantity: "",
    reason: "",
  });
  const [errors, setErrors] = useState<StockWriteOffErrors>({});
  const byWeight = batch.sale_mode === "weight";
  const remaining = formatCommerceQuantity(batch.remaining_quantity, batch.sale_mode, locale);
  const disabled = busy || blocked;
  const update = (next: Partial<StockWriteOffDraft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setErrors({});
  };
  const quantityError =
    errors.quantity === "required"
      ? c.requiredField
      : errors.quantity === "exceeds"
        ? s.writeOffExceeds.replace("{count}", remaining)
        : errors.quantity === "invalid"
          ? byWeight
            ? weightCopy.quantityError
            : c.positiveInteger
          : undefined;

  return (
    <ConfirmationDialog
      title={s.writeOffTitle
        .replace("{start}", formatAdminDate(batch.start_date))
        .replace("{end}", formatAdminDate(batch.end_date))}
      busy={busy}
      busyLabel={c.saving}
      cancelLabel={c.cancel}
      confirmLabel={s.writeOff}
      confirmDisabled={disabled}
      danger
      error={error}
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
          if (disabled) return;
          const result = validateStockWriteOff(draft, {
            saleMode: batch.sale_mode,
            locale,
            remaining: batch.remaining_quantity,
            idempotencyKey,
          });
          setErrors(result.errors);
          if (result.value) onSubmit(result.value);
        }}
      >
        <Stack>
          <FormSelect
            label={s.writeOffKind}
            required
            disabled={disabled}
            value={draft.kind}
            data={manualStockWriteOffKinds.map((kind) => ({ value: kind, label: s.kinds[kind] }))}
            onChange={(value) => {
              if (value) update({ kind: value as ManualStockWriteOffKind });
            }}
          />
          <AdminQuantityInput
            label={byWeight ? weightCopy.quantity : s.writeOffQuantity}
            required
            error={quantityError}
            description={s.writeOffQuantityHint.replace("{count}", remaining)}
            inputWrapperOrder={["label", "input", "description", "error"]}
            decimalSeparator={byWeight ? (locale === "vi" ? "," : ".") : undefined}
            rightSection={byWeight ? "kg" : undefined}
            disabled={disabled}
            value={
              byWeight
                ? weightDraftText(draft.quantity, draft.quantityLocale, locale)
                : draft.quantity
            }
            rejected={draft.quantityRejected}
            onRejectedEdit={() => update({ quantityRejected: true })}
            onValueChange={(quantity) =>
              update({
                quantity,
                quantityRejected: false,
                ...(byWeight && { quantityLocale: locale }),
              })
            }
          />
          <FormField
            label={s.writeOffReason}
            hint={s.writeOffReasonHint}
            error={errors.reason === "required" ? c.requiredField : undefined}
          >
            <FormTextarea
              rows={2}
              required
              maxLength={STOCK_WRITE_OFF_REASON_MAX}
              disabled={disabled}
              value={draft.reason}
              onChange={(event) => update({ reason: event.currentTarget.value })}
            />
          </FormField>
          {batch.net_sold_quantity > 0 && (
            <Text size="sm" c="dimmed">
              {c.batchSold.replace(
                "{count}",
                formatCommerceQuantity(batch.net_sold_quantity, batch.sale_mode, locale),
              )}
            </Text>
          )}
        </Stack>
      </Box>
      {feedback}
    </ConfirmationDialog>
  );
}
