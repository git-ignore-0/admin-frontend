import type {
  StoreOrderAction,
  StorePaymentMethod,
  StoreReturnAllocationChoice,
  StoreEditLine,
  StorePrepareLine,
} from "@/lib/types";
import type { StoreOrderConfirmation } from "@/lib/store-orders";
import type { storeOrdersCopy } from "@/lib/store-orders-copy";

export type StoreOrderActionPayload = {
  reason?: string;
  note?: string;
  admin_note?: string;
  expected_updated_at?: string;
  payment_method?: StorePaymentMethod;
  refund_confirmed?: boolean;
  lines?: StorePrepareLine[] | StoreEditLine[];
  delivery_date?: string;
  allocations?: StoreReturnAllocationChoice[];
};

export type StoreOrderIntent = {
  orderId: string;
  action: StoreOrderAction;
  payload: StoreOrderActionPayload & { idempotency_key: string };
  confirmation: StoreOrderConfirmation;
};

export const STORE_REASON_MAX_LENGTH = 1000;
export const STORE_NOTE_MAX_LENGTH = 2000;
export const STORE_ADMIN_NOTE_MAX_LENGTH = 500;

export function trimActionText(value: string) {
  // Keep the existing UI trim and account for whitespace stripped by DRF.
  return value
    .trim()
    .replace(/^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu, "");
}

export function actionTextError(
  value: string,
  max: number,
  copy: ReturnType<typeof storeOrdersCopy>,
  requiredMessage?: string,
) {
  const text = trimActionText(value);
  if (text.includes("\0") || /\p{Cs}/u.test(text)) return copy.actionTextInvalid;
  if (!text) return requiredMessage;
  if (Array.from(text).length > max) {
    return copy.actionTextTooLong.replace("{max}", String(max));
  }
}
