"use client";

import { Paper, SimpleGrid, Stack, Text } from "@mantine/core";

import { AdminDateInput } from "@/components/admin-date-input";
import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { FormField } from "@/components/nfv-controls";
import { adminDateInputToIso, adminTodayIso } from "@/lib/admin-date";
import { adminDictionaries, type AdminLocale } from "@/lib/admin-i18n";
import { weightDraftText } from "@/lib/commerce-quantity";
import { commerceWeightCopy } from "@/lib/commerce-weight-copy";
import {
  farmSupplyProductName,
  summarizeFarmSupplyDraft,
  type FarmSupplyDraft,
  type FarmSupplyProduct,
} from "@/lib/farm-supply-form";
import { farmsCopy } from "@/lib/farms-copy";
import { numericInputErrorMessage, parsePositiveInteger } from "@/lib/numeric-input";

export type FarmSupplyErrors = {
  start_date?: string;
  end_date?: string;
  items?: Record<string, string>;
};

/** Words of the supply fields, wherever stock is received. */
export const farmSupplyFieldCopy = {
  vi: {
    period: "Thời gian cung cấp",
    quantity: "Số lượng bổ sung",
    converted: "Quy đổi",
    digitsOnly: "Chỉ nhập chữ số.",
  },
  en: {
    period: "Supply period",
    quantity: "Additional quantity",
    converted: "Converted quantity",
    digitsOnly: "Enter digits only.",
  },
} satisfies Record<AdminLocale, Record<string, string>>;

/**
 * A supply draft's quantities: the summary Core's intent is built from, and the edits
 * and messages of each product's field. Shared by every screen that receives stock.
 */
export function useFarmSupplyQuantities<P extends FarmSupplyProduct>({
  locale,
  draft,
  onDraftChange,
  locked,
  quantityMax,
  errors,
}: {
  locale: AdminLocale;
  draft: FarmSupplyDraft<P>;
  onDraftChange: (draft: FarmSupplyDraft<P>) => void;
  locked: boolean;
  quantityMax?: number;
  errors?: FarmSupplyErrors;
}) {
  const t = adminDictionaries[locale];
  const summary = summarizeFarmSupplyDraft(draft, locale, adminTodayIso(), quantityMax);
  const entries = new Map(summary.items.map((item) => [item.product.product_id, item]));

  function changeQuantity(product: P, quantity: string) {
    if (locked) return;
    if (
      product.sale_mode !== "weight" &&
      quantityMax !== undefined &&
      parsePositiveInteger(quantity, { max: quantityMax }).error === "integer_range"
    ) {
      rejectQuantityEdit(product, "integer_range");
      return;
    }
    const key = product.product_id;
    const items = { ...draft.items };
    const entry = items[key];
    if (quantity === "") delete items[key];
    else
      items[key] = {
        product: entry?.quantity ? entry.product : product,
        quantity,
        ...(product.sale_mode === "weight" && { quantityLocale: locale }),
      };
    onDraftChange({ ...draft, items });
  }

  function rejectQuantityEdit(product: P, reason: true | "integer_range" = true) {
    if (locked) return;
    const key = product.product_id;
    const entry = draft.items[key];
    if (entry?.rejectedEdit === reason) return;
    onDraftChange({
      ...draft,
      items: {
        ...draft.items,
        [key]: {
          product: entry?.product ?? product,
          quantity: entry?.quantity ?? "",
          quantityLocale: entry?.quantityLocale,
          rejectedEdit: reason,
        },
      },
    });
  }

  function quantityError(productId: string) {
    const rejectedEdit = draft.items[productId]?.rejectedEdit;
    const entry = entries.get(productId);
    const byWeight = entry?.product.sale_mode === "weight";
    if (rejectedEdit === true || (byWeight && entry?.quantityError))
      return byWeight
        ? commerceWeightCopy(locale).quantityError
        : farmSupplyFieldCopy[locale].digitsOnly;
    const code = rejectedEdit ?? entry?.quantityError;
    return code
      ? numericInputErrorMessage(code, t.common.numericInput, quantityMax)
      : errors?.items?.[productId];
  }

  // Nothing can be saved while a field shows a mistake, Core's or the draft's own.
  const hasErrors = Boolean(
    summary.items.some(({ product }) => quantityError(product.product_id)) ||
    errors?.start_date ||
    errors?.end_date ||
    summary.dateErrors.start_date ||
    summary.dateErrors.end_date,
  );

  return { summary, entries, hasErrors, changeQuantity, rejectQuantityEdit, quantityError };
}

export type FarmSupplyQuantities<P extends FarmSupplyProduct> = ReturnType<
  typeof useFarmSupplyQuantities<P>
>;

/** One product's additional quantity, by unit or by weight in kg. */
export function FarmSupplyQuantityInput<P extends FarmSupplyProduct>({
  id,
  formId,
  locale,
  row,
  draft,
  quantities,
  label,
  compact = false,
  disabled,
}: {
  id: string;
  formId: string;
  locale: AdminLocale;
  /** The product as listed; the draft keeps the one first entered. */
  row: P;
  draft: FarmSupplyDraft<P>;
  quantities: FarmSupplyQuantities<P>;
  label: string;
  /** The narrow field of a table with a sale unit column. */
  compact?: boolean;
  disabled: boolean;
}) {
  const key = row.product_id;
  const entry = quantities.entries.get(key);
  const product = entry?.product ?? row;
  const name = farmSupplyProductName(product, locale);
  const byWeight = product.sale_mode === "weight";
  const value = byWeight
    ? weightDraftText(entry?.quantity ?? "", draft.items[key]?.quantityLocale, locale)
    : (entry?.quantity ?? "");
  return (
    <AdminQuantityInput
      id={id}
      aria-label={`${byWeight ? commerceWeightCopy(locale).supply : label} — ${name}`}
      form={formId}
      decimalSeparator={byWeight ? (locale === "vi" ? "," : ".") : undefined}
      rightSection={byWeight ? <Text size="xs">kg</Text> : undefined}
      size={!byWeight && compact ? "xs" : undefined}
      maw={!byWeight && compact ? "6rem" : undefined}
      disabled={disabled}
      value={value}
      error={quantities.quantityError(key)}
      rejected={Boolean(draft.items[key]?.rejectedEdit)}
      onRejectedEdit={() => quantities.rejectQuantityEdit(row)}
      onValueChange={(quantity) => quantities.changeQuantity(row, quantity)}
    />
  );
}

/** The start and end of the period the supply sells in. */
export function FarmSupplyPeriodFields<P extends FarmSupplyProduct>({
  id,
  formId,
  locale,
  draft,
  onDraftChange,
  dateErrors,
  errors,
  disabled,
  title,
}: {
  id: string;
  formId: string;
  locale: AdminLocale;
  draft: FarmSupplyDraft<P>;
  onDraftChange: (draft: FarmSupplyDraft<P>) => void;
  dateErrors: FarmSupplyQuantities<P>["summary"]["dateErrors"];
  errors?: FarmSupplyErrors;
  disabled: boolean;
  title: string;
}) {
  const f = farmsCopy(locale);
  const today = adminTodayIso();
  const startDate = adminDateInputToIso(draft.start_date);
  const messages = {
    required: f.requiredField,
    invalid_date: f.invalidDate,
    date_order: f.invalidDateOrder,
    expired: f.expiredDate,
  };
  return (
    <Paper component="section" aria-labelledby={id} p="md" miw={0}>
      <Stack gap="sm">
        <Text component="h2" id={id} size="md" fw={600} c="var(--heading)">
          {title}
        </Text>
        <SimpleGrid type="container" cols={{ base: 1, "19rem": 2 }} spacing="sm">
          {(["start_date", "end_date"] as const).map((field) => {
            const start = field === "start_date";
            const code = dateErrors[field];
            return (
              <FormField
                key={field}
                label={start ? f.startDate : f.endDate}
                error={errors?.[field] ?? (code ? messages[code] : undefined)}
              >
                <AdminDateInput
                  id={`${id}-${field}`}
                  form={formId}
                  value={draft[field]}
                  disabled={disabled}
                  pickerLabel={start ? f.openStartDatePicker : f.openEndDatePicker}
                  pickerMin={
                    !start ? (startDate && startDate > today ? startDate : today) : undefined
                  }
                  onValueChange={(value) => onDraftChange({ ...draft, [field]: value })}
                />
              </FormField>
            );
          })}
        </SimpleGrid>
      </Stack>
    </Paper>
  );
}
