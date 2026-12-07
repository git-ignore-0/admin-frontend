import type { AdminLocale } from "@/lib/admin-i18n";
import { parseCommerceQuantity, type CommerceSaleMode } from "@/lib/commerce-quantity";
import type { ManualStockWriteOffKind, StockWriteOffInput } from "@/lib/types";

export const STOCK_WRITE_OFF_REASON_MAX = 500;

export type StockWriteOffDraft = {
  kind: ManualStockWriteOffKind;
  quantity: string;
  quantityLocale?: AdminLocale;
  quantityRejected?: boolean;
  reason: string;
};

export type StockWriteOffErrors = Partial<{
  quantity: "required" | "invalid" | "exceeds";
  reason: "required" | "too_long";
}>;

/** Client checks mirror Core; Core still decides reservations and batch state. */
export function validateStockWriteOff(
  draft: StockWriteOffDraft,
  {
    saleMode,
    locale,
    remaining,
    idempotencyKey,
  }: { saleMode: CommerceSaleMode; locale: AdminLocale; remaining: number; idempotencyKey: string },
): { value: StockWriteOffInput | null; errors: StockWriteOffErrors } {
  const errors: StockWriteOffErrors = {};
  const quantity = draft.quantityRejected
    ? { error: "invalid" as const, value: undefined }
    : parseCommerceQuantity(draft.quantity, {
        saleMode,
        locale: draft.quantityLocale ?? locale,
      });
  if (!draft.quantity.trim()) errors.quantity = "required";
  else if (quantity.value === undefined) errors.quantity = "invalid";
  else if (quantity.value > remaining) errors.quantity = "exceeds";
  const reason = draft.reason.trim();
  if (!reason) errors.reason = "required";
  else if (Array.from(reason).length > STOCK_WRITE_OFF_REASON_MAX) errors.reason = "too_long";
  return {
    value:
      Object.keys(errors).length || quantity.value === undefined
        ? null
        : { kind: draft.kind, quantity: quantity.value, reason, idempotency_key: idempotencyKey },
    errors,
  };
}
