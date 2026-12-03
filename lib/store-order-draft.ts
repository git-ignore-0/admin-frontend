import { withCommerceLineModes } from "@/lib/commerce-contract";
import { commerceLineSubtotalVnd, parseCommerceQuantity } from "@/lib/commerce-quantity";
import { adminDateInputToIso, adminTodayIso } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import {
  MAX_ORDER_AMOUNT,
  MAX_ORDER_LINES,
  MAX_ORDER_QUANTITY,
  type StoreOrderGuest,
  type StoreOrderKind,
  type StoreOrderQuoteInput,
} from "@/lib/admin-store-order-api";
import { normalizeEditablePhone, type EditablePhone } from "@/lib/phone-number";
import { parseNonNegativeBigInteger, parsePositiveInteger } from "@/lib/numeric-input";
import type { StoreProduct } from "@/lib/types";

export { MAX_ORDER_AMOUNT, MAX_ORDER_LINES, MAX_ORDER_QUANTITY };
export type OrderBuyerType = "user" | "guest";
type DraftProduct = Pick<
  StoreProduct,
  "id" | "retail_price_vnd" | "sale_mode" | "min_order_quantity" | "max_order_quantity"
>;

export type StoreOrderDraft<P extends DraftProduct = DraftProduct> = {
  kind: StoreOrderKind;
  deliveryDate: string;
  buyerType: OrderBuyerType;
  userId: string | null;
  guest: StoreOrderGuest;
  guestPhoneEntry: EditablePhone["entry"];
  lines: {
    product: P;
    quantity: string;
    quantityLocale?: AdminLocale;
    quantityRejected?: boolean;
    unitPrice: string;
    unitPriceRejected?: boolean;
  }[];
  shippingFee: string;
  shippingFeeRejected?: boolean;
};

export function blankStoreOrderDraft<P extends DraftProduct = DraftProduct>(): StoreOrderDraft<P> {
  return {
    kind: "new",
    deliveryDate: "",
    buyerType: "user",
    userId: null,
    guest: { recipient_name: "", phone_number: "", province_code: "", ward_code: "", address: "" },
    guestPhoneEntry: "ready",
    lines: [],
    shippingFee: "0",
  };
}

export function storeOrderDateRange(kind: StoreOrderKind, now = new Date()) {
  const today = adminTodayIso(now);
  const edge = new Date(`${today}T00:00:00Z`);
  edge.setUTCDate(edge.getUTCDate() + (kind === "new" ? 7 : -1));
  const max = edge.toISOString().slice(0, 10);
  return kind === "new" ? { min: today, max } : { max };
}

export function validStoreOrderDate(value: string, range: ReturnType<typeof storeOrderDateRange>) {
  const day = adminDateInputToIso(value);
  return day && (!range.min || day >= range.min) && day <= range.max ? day : null;
}

type GuestIssues = Partial<Record<keyof StoreOrderGuest, "required" | "invalid">>;
type LineIssues = { quantity?: boolean; unitPrice?: boolean };
type DraftIssues = {
  deliveryDate?: boolean;
  products?: boolean;
  user?: boolean;
  shippingFee?: boolean;
  total?: boolean;
  guest: GuestIssues;
  lines: Record<string, LineIssues>;
};

function guestPayload(
  draft: StoreOrderGuest,
  errors: GuestIssues,
  phoneEntry: EditablePhone["entry"],
): StoreOrderGuest | null {
  const phone = normalizeEditablePhone({ value: draft.phone_number, entry: phoneEntry });
  const guest = {
    recipient_name: draft.recipient_name.trim(),
    phone_number: phone ?? "",
    province_code: draft.province_code,
    ward_code: draft.ward_code,
    address: draft.address.trim(),
  };
  for (const key of ["recipient_name", "province_code", "ward_code", "address"] as const) {
    if (!draft[key].trim()) errors[key] = "required";
  }
  if (phone === null) {
    errors.phone_number = !draft.phone_number && phoneEntry === "ready" ? "required" : "invalid";
  }
  if (Array.from(guest.recipient_name).length > 200) errors.recipient_name = "invalid";
  if (!/^\d{2}$/.test(guest.province_code) && guest.province_code) errors.province_code = "invalid";
  if (!/^\d{5}$/.test(guest.ward_code) && guest.ward_code) errors.ward_code = "invalid";
  if (Array.from(guest.address).length > 500) errors.address = "invalid";
  return Object.keys(errors).length ? null : guest;
}

export function parseStoreOrderAmount(raw: string) {
  if (/[^0-9]/u.test(raw)) return null;
  const parsed = parseNonNegativeBigInteger(raw);
  return parsed.value !== undefined && parsed.value <= MAX_ORDER_AMOUNT ? parsed.value : null;
}

export function parseStoreOrderQuantity(raw: string) {
  if (/[^0-9]/u.test(raw)) return undefined;
  return parsePositiveInteger(raw, { max: MAX_ORDER_QUANTITY }).value;
}

export function validateStoreOrderDraft(
  draft: StoreOrderDraft,
  locale: AdminLocale,
  now = new Date(),
) {
  const errors: DraftIssues = { guest: {}, lines: {} };
  const deliveryDate = validStoreOrderDate(
    draft.deliveryDate,
    storeOrderDateRange(draft.kind, now),
  );
  if (!deliveryDate) errors.deliveryDate = true;

  const historical = draft.kind === "historical";
  const guest =
    draft.buyerType === "guest"
      ? guestPayload(draft.guest, errors.guest, draft.guestPhoneEntry)
      : null;
  const buyer = guest
    ? { guest }
    : draft.buyerType === "user" && draft.userId
      ? { buyer_user_id: draft.userId }
      : null;
  if (draft.buyerType === "user" && !buyer) errors.user = true;

  if (
    !draft.lines.length ||
    draft.lines.length > MAX_ORDER_LINES ||
    new Set(draft.lines.map((line) => line.product.id)).size !== draft.lines.length
  )
    errors.products = true;

  const perLine = new Map<string, bigint | null>();
  const exceededAvailability = new Map<string, number>();
  const lines = [];
  const historicalLines = [];
  for (const {
    product,
    quantity,
    quantityLocale,
    quantityRejected,
    unitPrice,
    unitPriceRejected,
  } of draft.lines) {
    const issue: LineIssues = {};
    const byWeight = product.sale_mode === "weight";
    const minimum = historical ? 1 : (product.min_order_quantity ?? 1);
    const enteredQuantity = quantityRejected ? "" : quantity;
    const count = byWeight
      ? parseCommerceQuantity(enteredQuantity, {
          saleMode: "weight",
          locale: quantityLocale ?? locale,
          min: minimum,
        }).value
      : parseStoreOrderQuantity(enteredQuantity);
    // Keep the amount quotable when the last known one-farm capacity is stale.
    const maximum = product.max_order_quantity;
    if (!historical && maximum !== undefined && count !== undefined && count > maximum) {
      exceededAvailability.set(product.id, maximum);
    }
    const amount =
      historical && unitPriceRejected
        ? null
        : parseStoreOrderAmount(historical ? unitPrice : product.retail_price_vnd);
    if (count === undefined) issue.quantity = true;
    if (amount === null && historical) issue.unitPrice = true;
    if (Object.keys(issue).length) errors.lines[product.id] = issue;
    const subtotal =
      count !== undefined && amount !== null
        ? commerceLineSubtotalVnd(product.sale_mode, count, amount)
        : null;
    perLine.set(product.id, subtotal);
    if (count !== undefined) {
      const line = {
        product_id: product.id,
        quantity: count,
        ...(product.sale_mode && { sale_mode: product.sale_mode }),
      };
      lines.push(line);
      if (amount !== null)
        historicalLines.push({
          ...line,
          unit_price_vnd: amount.toString(),
        });
    }
  }

  let subtotal: bigint | null = draft.lines.length ? 0n : null;
  for (const amount of perLine.values())
    subtotal = subtotal === null || amount === null ? null : subtotal + amount;
  const fee =
    historical && !draft.shippingFeeRejected ? parseStoreOrderAmount(draft.shippingFee) : null;
  if (historical && fee === null) errors.shippingFee = true;
  const total = fee === null || subtotal === null ? null : subtotal + fee;
  if (
    (subtotal !== null && subtotal > MAX_ORDER_AMOUNT) ||
    (total !== null && total > MAX_ORDER_AMOUNT)
  )
    errors.total = true;

  let input: StoreOrderQuoteInput | null = null;
  if (
    deliveryDate &&
    buyer &&
    !errors.products &&
    !errors.total &&
    Object.keys(errors.lines).length === 0
  ) {
    const common = {
      ...buyer,
      delivery_date: deliveryDate,
      locale,
      include_line_snapshot: true,
    } as const;
    if (!historical) input = { ...common, kind: "new", lines: withCommerceLineModes(lines) };
    else if (fee !== null) {
      input = {
        ...common,
        kind: "historical",
        lines: withCommerceLineModes(historicalLines),
        shipping_fee_vnd: fee.toString(),
      };
    }
  }
  return { input, errors, perLine, exceededAvailability, subtotal, fee, total };
}

export function storeOrderProductName(
  product: Pick<StoreProduct, "sku" | "translations">,
  locale: AdminLocale,
) {
  return (
    product.translations.find((entry) => entry.locale === locale)?.name.trim() ||
    product.translations.find((entry) => entry.name.trim())?.name.trim() ||
    product.sku
  );
}
