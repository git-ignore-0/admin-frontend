import { withCommerceLineModes } from "@/lib/commerce-contract";
import {
  commerceLineSubtotalVnd,
  formatWeightKg,
  parseCommerceQuantity,
} from "@/lib/commerce-quantity";
import { adminDateInputToIso, adminTodayIso } from "@/lib/admin-date";
import {
  adminDateTimeToIso,
  isoToAdminDateTime,
  type AdminDateTimeValue,
} from "@/lib/admin-date-time";
import type { AdminLocale } from "@/lib/admin-i18n";
import {
  MAX_ORDER_AMOUNT,
  MAX_ORDER_LINES,
  MAX_ORDER_QUANTITY,
  type StoreOrderFarmOptionsInput,
  type StoreOrderGuest,
  type StoreOrderInitialStatus,
  type StoreOrderPaymentMethod,
  type StoreOrderQuoteInput,
} from "@/lib/admin-store-order-api";
import { formatZonedDateTimeInput, zonedDateTimeInputToIso } from "@/lib/zoned-date-time";
import { normalizeEditablePhone, type EditablePhone } from "@/lib/phone-number";
import { parseNonNegativeBigInteger, parsePositiveInteger } from "@/lib/numeric-input";
import type { StoreProduct } from "@/lib/types";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export { MAX_ORDER_AMOUNT, MAX_ORDER_LINES, MAX_ORDER_QUANTITY };
export type OrderBuyerType = "user" | "guest";
type DraftProduct = Pick<
  StoreProduct,
  "id" | "status" | "retail_price_vnd" | "sale_mode" | "min_order_quantity" | "max_order_quantity"
>;

export const MAX_ADMIN_NOTE_LENGTH = 2000;
const TIME_ZONE = "Asia/Ho_Chi_Minh";
/** From this local time a payment-pending order can no longer be settled and delivered today. */
const SAME_DAY_CUTOFF = "23:30";

export type StoreOrderDraft<P extends DraftProduct = DraftProduct> = {
  status: StoreOrderInitialStatus;
  placedAt: AdminDateTimeValue;
  /** Waiting orders only. */
  deliveryDate: string;
  /** Delivered orders only. */
  deliveredAt: AdminDateTimeValue;
  paymentMethod: StoreOrderPaymentMethod;
  adminNote: string;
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
    /** Waiting orders only; empty until the Admin or the suggestion fills it. */
    farmId: string;
    /** A previously selected Farm that cannot fill the requested quantity. */
    rejectedFarmId?: string;
  }[];
  shippingFee: string;
  shippingFeeRejected?: boolean;
  /** Recipient and delivery area for which the Admin edited the fee. */
  shippingFeeAreaKey?: string;
};

/** Today at 09:00 Vietnam time, or the current minute when that is still ahead. */
export function defaultStoreOrderPlacedAt(now = new Date()): AdminDateTimeValue {
  const nineAm = zonedDateTimeInputToIso(`${adminTodayIso(now)}T09:00`, TIME_ZONE);
  return isoToAdminDateTime(now.getTime() < Date.parse(nineAm) ? now.toISOString() : nineAm);
}

export function blankStoreOrderDraft<P extends DraftProduct = DraftProduct>(
  now = new Date(),
): StoreOrderDraft<P> {
  const placedAt = defaultStoreOrderPlacedAt(now);
  return {
    status: "payment_pending",
    placedAt,
    deliveryDate: "",
    deliveredAt: placedAt,
    paymentMethod: "bank_transfer",
    adminNote: "",
    buyerType: "user",
    userId: null,
    guest: { recipient_name: "", phone_number: "", province_code: "", ward_code: "", address: "" },
    guestPhoneEntry: "ready",
    lines: [],
    shippingFee: "",
  };
}

export function newStoreOrderProductLine<P extends DraftProduct>(
  product: P,
  status: StoreOrderInitialStatus,
  locale: AdminLocale,
): StoreOrderDraft<P>["lines"][number] {
  const byWeight = product.sale_mode === "weight";
  return {
    product,
    quantity:
      byWeight && status !== "delivered"
        ? formatWeightKg(product.min_order_quantity ?? 100, locale, false)
        : "1",
    ...(byWeight && { quantityLocale: locale }),
    unitPrice: product.status === "active" ? product.retail_price_vnd : "",
    farmId: "",
  };
}

/** Switching the starting status keeps everything the Admin typed except what no longer applies. */
export function changeStoreOrderStatus<P extends DraftProduct>(
  draft: StoreOrderDraft<P>,
  status: StoreOrderInitialStatus,
): StoreOrderDraft<P> {
  if (draft.status === status) return draft;
  return {
    ...draft,
    status,
    lines:
      status === "delivered"
        ? draft.lines.map((line) => ({ ...line, farmId: "", rejectedFarmId: undefined }))
        : draft.lines,
  };
}

function addDays(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** True when a payment-pending order created now cannot be delivered today. */
export function storeOrderSameDayCutoffApplies(status: StoreOrderInitialStatus, now: Date) {
  return (
    status === "payment_pending" &&
    formatZonedDateTimeInput(now.toISOString(), TIME_ZONE).slice(11) >= SAME_DAY_CUTOFF
  );
}

/** The earliest delivery day of a waiting order, as `YYYY-MM-DD`. */
export function storeOrderDeliveryMinimum(
  draft: Pick<StoreOrderDraft, "status" | "placedAt">,
  now = new Date(),
) {
  const today = adminTodayIso(now);
  const placed = adminDateTimeToIso(draft.placedAt);
  const placedDay = placed ? adminTodayIso(new Date(placed)) : today;
  const first = placedDay > today ? placedDay : today;
  return storeOrderSameDayCutoffApplies(draft.status, now) ? addDays(first, 1) : first;
}

function validStoreOrderDeliveryDate(
  draft: Pick<StoreOrderDraft, "status" | "placedAt" | "deliveryDate">,
  now = new Date(),
) {
  const day = adminDateInputToIso(draft.deliveryDate);
  return day && day >= storeOrderDeliveryMinimum(draft, now) ? day : null;
}

type GuestIssues = Partial<Record<keyof StoreOrderGuest, "required" | "invalid">>;
type LineIssues = { quantity?: boolean; unitPrice?: boolean; farm?: boolean; product?: boolean };
type DraftIssues = {
  placedAt?: boolean;
  deliveryDate?: boolean;
  deliveredAt?: boolean;
  adminNote?: boolean;
  zeroTotal?: boolean;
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
  const delivered = draft.status === "delivered";
  const placedIso = adminDateTimeToIso(draft.placedAt);
  if (!placedIso || Date.parse(placedIso) > now.getTime()) errors.placedAt = true;

  let deliveryDate: string | null = null;
  let deliveredIso: string | null = null;
  if (delivered) {
    deliveredIso = adminDateTimeToIso(draft.deliveredAt);
    if (
      !deliveredIso ||
      Date.parse(deliveredIso) > now.getTime() ||
      (placedIso && Date.parse(deliveredIso) < Date.parse(placedIso))
    )
      errors.deliveredAt = true;
  } else {
    deliveryDate = validStoreOrderDeliveryDate(draft, now);
    if (!deliveryDate) errors.deliveryDate = true;
  }
  const adminNote = draft.adminNote.trim();
  if (Array.from(adminNote).length > MAX_ADMIN_NOTE_LENGTH) errors.adminNote = true;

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
  const suggestionLines = [];
  const orderLines = [];
  for (const {
    product,
    quantity,
    quantityLocale,
    quantityRejected,
    unitPrice,
    unitPriceRejected,
    farmId,
  } of draft.lines) {
    const issue: LineIssues = {};
    const byWeight = product.sale_mode === "weight";
    // A delivered order records what happened, so it is not held to the current purchase range.
    const minimum = delivered ? 1 : (product.min_order_quantity ?? 1);
    const count = byWeight
      ? parseCommerceQuantity(quantityRejected ? "" : quantity, {
          saleMode: "weight",
          locale: quantityLocale ?? locale,
          min: minimum,
        }).value
      : parseStoreOrderQuantity(quantityRejected ? "" : quantity);
    const amount = unitPriceRejected ? null : parseStoreOrderAmount(unitPrice);
    if (count === undefined) issue.quantity = true;
    if (amount === null) issue.unitPrice = true;
    if (!delivered && !UUID_PATTERN.test(farmId)) issue.farm = true;
    // A discontinued product can only be on an order that is already delivered.
    if (!delivered && product.status !== "active") issue.product = true;
    if (Object.keys(issue).length) errors.lines[product.id] = issue;
    perLine.set(
      product.id,
      count !== undefined && amount !== null
        ? commerceLineSubtotalVnd(product.sale_mode, count, amount)
        : null,
    );
    if (count !== undefined) {
      const line = {
        product_id: product.id,
        quantity: count,
        ...(product.sale_mode && { sale_mode: product.sale_mode }),
      };
      suggestionLines.push(line);
      if (amount !== null && !issue.product && (delivered || !issue.farm)) {
        orderLines.push({
          ...line,
          unit_price_vnd: amount.toString(),
          ...(!delivered && { farm_id: farmId }),
        });
      }
    }
  }

  let subtotal: bigint | null = draft.lines.length ? 0n : null;
  for (const amount of perLine.values())
    subtotal = subtotal === null || amount === null ? null : subtotal + amount;
  const fee = draft.shippingFeeRejected ? null : parseStoreOrderAmount(draft.shippingFee);
  if (fee === null) errors.shippingFee = true;
  const total = fee === null || subtotal === null ? null : subtotal + fee;
  if (
    (subtotal !== null && subtotal > MAX_ORDER_AMOUNT) ||
    (total !== null && total > MAX_ORDER_AMOUNT)
  )
    errors.total = true;
  // A payment-pending order with nothing to pay would never be settled.
  if (draft.status === "payment_pending" && total === 0n) errors.zeroTotal = true;

  function build(lines: StoreOrderQuoteInput["lines"], withFee: bigint | null) {
    if (
      !placedIso ||
      errors.placedAt ||
      errors.deliveredAt ||
      !buyer ||
      errors.products ||
      (!delivered && !deliveryDate)
    )
      return null;
    if (delivered && !deliveredIso) return null;
    const input = {
      ...buyer,
      kind: "recorded",
      initial_status: draft.status,
      placed_at: placedIso,
      ...(delivered
        ? { delivered_at: deliveredIso!, payment_method: draft.paymentMethod }
        : { delivery_date: deliveryDate! }),
      ...(adminNote && { admin_note: adminNote }),
      ...(withFee !== null && { shipping_fee_vnd: withFee.toString() }),
      locale,
      include_line_snapshot: true,
      lines: withCommerceLineModes(lines),
    } satisfies StoreOrderQuoteInput;
    return input as StoreOrderQuoteInput;
  }

  const complete =
    !errors.shippingFee &&
    !errors.total &&
    !errors.zeroTotal &&
    !errors.adminNote &&
    !errors.placedAt &&
    Object.keys(errors.lines).length === 0 &&
    suggestionLines.length === draft.lines.length &&
    orderLines.length === draft.lines.length;
  const input = complete ? build(orderLines, fee) : null;
  // Farms depend only on the Products and quantities: Core sells from today's batches,
  // whoever the buyer and whatever the delivery date.
  const farmOptionsInput: StoreOrderFarmOptionsInput | null =
    !delivered &&
    !errors.products &&
    suggestionLines.length === draft.lines.length &&
    draft.lines.every(({ product }) => product.status === "active")
      ? { locale, lines: withCommerceLineModes(suggestionLines) }
      : null;
  return { input, farmOptionsInput, errors, perLine, subtotal, fee, total };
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
