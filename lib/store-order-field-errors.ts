import type { StoreOrderGuest } from "@/lib/admin-store-order-api";
import type { keepUnchangedOrderErrors } from "@/lib/store-order-create-errors";
import type { validateStoreOrderDraft } from "@/lib/store-order-draft";

/** Words under the field, or `true` to only colour it (the words are in the warning). */
export type FieldError = string | true;
export type LineFieldErrors = Partial<
  Record<"product" | "quantity" | "unitPrice" | "farm", FieldError>
>;
export type BuyerFieldErrors = Partial<Record<keyof StoreOrderGuest | "user", FieldError>>;

type Refused = ReturnType<typeof keepUnchangedOrderErrors>;
type Mistakes = ReturnType<typeof validateStoreOrderDraft>["errors"];

/** The copy a field error may show; the caller owns the language. */
export type FieldErrorCopy = {
  guestRequired: string;
  guestInvalid: string;
  phoneRequired: string;
  buyerRequired: string;
  shippingAreaUnsupported: string;
  date: string;
  placedAt: string;
  deliveredAt: string;
  adminNote: string;
  customerNote: string;
  coupon: string;
  products: string;
};

const guestChecked = ["recipient_name", "province_code", "ward_code", "address"] as const;

/**
 * Tells each field how to show what is wrong with it. What the Admin got wrong before sending
 * (`mistakes`) keeps its words under the field. What Core refused (`refused`) only colours the
 * field, and its words are gathered once in `messages` for the warning above the form.
 */
/** The words for a guest field the Admin left empty or filled in wrongly. */
export function guestMistakeText(
  mistake: "required" | "invalid",
  copy: { guestRequired: string; guestInvalid: string },
) {
  return mistake === "required" ? copy.guestRequired : copy.guestInvalid;
}

export function splitOrderFieldErrors({
  refused,
  mistakes,
  showMistakes,
  suggestionLines,
  areaRejected,
  buyerRefused,
  copy,
}: {
  refused: Refused;
  mistakes: Mistakes;
  showMistakes: boolean;
  /** Farm suggestions that failed: they keep their words by the row, no warning tells them. */
  suggestionLines: Record<string, LineFieldErrors>;
  areaRejected: boolean;
  buyerRefused: boolean;
  copy: FieldErrorCopy;
}) {
  const messages = new Set<string>();
  /** Red if Core refused it; its words are the flag itself when Core gave them. */
  const red = (
    flag: string | boolean | undefined,
    message = typeof flag === "string" ? flag : "",
  ) => {
    if (!flag) return undefined;
    messages.add(message);
    return true as const;
  };
  /** Words if the Admin got it wrong, else red if Core refused it. */
  const field = (mistake: unknown, refusal: boolean, message: string) =>
    showMistakes && mistake ? message : red(refusal, message);

  const buyer: BuyerFieldErrors = {};
  for (const [key, message] of Object.entries(refused.buyer)) {
    buyer[key as keyof BuyerFieldErrors] = red(message);
  }
  if (areaRejected) buyer.ward_code ??= copy.shippingAreaUnsupported;
  if (buyerRefused) buyer.user ??= true;
  if (showMistakes) {
    for (const key of guestChecked) {
      const mistake = mistakes.guest[key];
      if (mistake && !buyer[key]) buyer[key] = guestMistakeText(mistake, copy);
    }
    if (mistakes.guest.phone_number === "required") buyer.phone_number ??= copy.phoneRequired;
    if (mistakes.user) buyer.user ??= copy.buyerRequired;
  }

  const lines: Record<string, LineFieldErrors> = {};
  for (const [id, row] of Object.entries(refused.lines)) {
    lines[id] = {
      product: row.product,
      quantity: red(row.quantity),
      unitPrice: red(row.unitPrice),
      farm: red(row.farm),
    };
  }
  for (const [id, error] of Object.entries(suggestionLines)) {
    lines[id] = { ...lines[id], ...error };
  }

  return {
    buyer,
    lines,
    status: red(refused.status, copy.guestInvalid),
    // Dates are only judged once the Admin has tried to send.
    deliveryDate: showMistakes ? field(mistakes.deliveryDate, refused.date, copy.date) : undefined,
    placedAt: showMistakes ? field(mistakes.placedAt, refused.placedAt, copy.placedAt) : undefined,
    deliveredAt: showMistakes
      ? field(mistakes.deliveredAt, refused.deliveredAt, copy.deliveredAt)
      : undefined,
    adminNote: field(mistakes.adminNote, refused.note, copy.adminNote),
    customerNote: field(mistakes.customerNote, refused.customerNote, copy.customerNote),
    coupon: red(refused.coupon, copy.coupon),
    shipping: red(refused.shipping),
    products: red(refused.products, copy.products),
    messages: [...messages],
  };
}
