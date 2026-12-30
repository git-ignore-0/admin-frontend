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
  type StoreOrderQuoteInput,
} from "@/lib/admin-store-order-api";
import { STORE_ADMIN_NOTE_MAX_LENGTH } from "@/lib/store-order-action";
import { zonedDateTimeInputToIso } from "@/lib/zoned-date-time";
import { formatVietnamPhone, normalizeEditablePhone, type EditablePhone } from "@/lib/phone-number";
import { parseNonNegativeBigInteger, parsePositiveInteger } from "@/lib/numeric-input";
import type { StoreProduct } from "@/lib/types";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export { MAX_ORDER_AMOUNT, MAX_ORDER_LINES, MAX_ORDER_QUANTITY };
export type OrderBuyerType = "user" | "guest";
type DraftProduct = Pick<
  StoreProduct,
  "id" | "status" | "retail_price_vnd" | "sale_mode" | "min_order_quantity" | "max_order_quantity"
>;

export const MAX_CUSTOMER_NOTE_LENGTH = 120;
const TIME_ZONE = "Asia/Ho_Chi_Minh";
export type StoreOrderDraft<P extends DraftProduct = DraftProduct> = {
  status: StoreOrderInitialStatus;
  placedAt: AdminDateTimeValue;
  /** Waiting orders only. */
  deliveryDate: string;
  /** Delivered orders only. */
  deliveredAt: AdminDateTimeValue;
  adminNote: string;
  /** What the buyer asked for. Core keeps it unchanged once the order exists. */
  customerNote: string;
  /** Waiting orders of a system user only: the code Core checks as at the website checkout. */
  couponCode: string;
  /** System users only: spend as many of the buyer's coins as the order takes. */
  useCoins: boolean;
  buyerType: OrderBuyerType;
  userId: string | null;
  guest: StoreOrderGuest;
  guestPhoneEntry: EditablePhone["entry"];
  /** Guest orders only: keep these details in the saved list once the order exists. */
  saveGuestContact: boolean;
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
    /** Waiting orders of a system user only: pay with the buyer's CSA points. */
    useQuota?: boolean;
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

export function blankStoreOrderGuest(): StoreOrderGuest {
  return { recipient_name: "", phone_number: "", province_code: "", ward_code: "", address: "" };
}

export function blankStoreOrderDraft<P extends DraftProduct = DraftProduct>(
  now = new Date(),
): StoreOrderDraft<P> {
  const placedAt = defaultStoreOrderPlacedAt(now);
  return {
    status: "preparing",
    placedAt,
    deliveryDate: "",
    deliveredAt: placedAt,
    adminNote: "",
    customerNote: "",
    couponCode: "",
    useCoins: false,
    buyerType: "user",
    userId: null,
    guest: blankStoreOrderGuest(),
    guestPhoneEntry: "ready",
    saveGuestContact: false,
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
    couponCode: status === "delivered" ? "" : draft.couponCode,
    lines:
      status === "delivered"
        ? withoutStoreOrderPoints(draft.lines).map((line) => ({
            ...line,
            farmId: "",
            rejectedFarmId: undefined,
          }))
        : draft.lines,
  };
}

/** The order note, the code, the coins and the points belong to one buyer, so a different buyer starts without them. */
export function changeStoreOrderBuyer<P extends DraftProduct>(
  draft: StoreOrderDraft<P>,
  buyer: Partial<Pick<StoreOrderDraft, "userId" | "buyerType">>,
): StoreOrderDraft<P> {
  return {
    ...draft,
    ...buyer,
    saveGuestContact: false,
    customerNote: "",
    couponCode: "",
    useCoins: false,
    lines: withoutStoreOrderPoints(draft.lines),
  };
}

/** The buyer and delivery area a shipping fee was typed for. */
export function storeOrderFeeAreaKey(
  buyerType: OrderBuyerType,
  userId: string | null,
  provinceCode: string,
  wardCode: string,
) {
  return `${buyerType}:${userId ?? ""}:${provinceCode}:${wardCode}`;
}

/** The guest now has an account: the same person buys, so the order keeps their note and fee. */
export function giveStoreOrderAccount<P extends DraftProduct>(
  draft: StoreOrderDraft<P>,
  userId: string,
): StoreOrderDraft<P> {
  const { province_code: province, ward_code: ward } = draft.guest;
  const typedFee =
    draft.shippingFeeAreaKey === storeOrderFeeAreaKey("guest", draft.userId, province, ward);
  return {
    ...changeStoreOrderBuyer(draft, { buyerType: "user", userId }),
    customerNote: draft.customerNote,
    guest: blankStoreOrderGuest(),
    guestPhoneEntry: "ready",
    shippingFeeAreaKey: typedFee ? storeOrderFeeAreaKey("user", userId, province, ward) : undefined,
  };
}

/** Points belong to one buyer's waiting order, so a change of either unticks every line. */
export function withoutStoreOrderPoints<L extends { useQuota?: boolean }>(lines: L[]) {
  return lines.map((line) => ({ ...line, useQuota: undefined }));
}

/** The buyer whose CSA points the order may use. */
export function storeOrderPointsBuyer(
  draft: Pick<StoreOrderDraft, "status" | "buyerType" | "userId">,
) {
  return draft.status !== "delivered" && draft.buyerType === "user" ? draft.userId : null;
}

/** Core takes a discount code on a waiting order of a system user, as it does for points. */
export function storeOrderTakesCoupon(
  draft: Pick<StoreOrderDraft, "status" | "buyerType" | "userId">,
) {
  return storeOrderPointsBuyer(draft) !== null;
}

/** The earliest delivery day of a waiting order, as `YYYY-MM-DD`. */
export function storeOrderDeliveryMinimum(
  draft: Pick<StoreOrderDraft, "status" | "placedAt">,
  now = new Date(),
) {
  const today = adminTodayIso(now);
  const placed = adminDateTimeToIso(draft.placedAt);
  const placedDay = placed ? adminTodayIso(new Date(placed)) : today;
  return placedDay > today ? placedDay : today;
}

function validStoreOrderDeliveryDate(
  draft: Pick<StoreOrderDraft, "status" | "placedAt" | "deliveryDate">,
  now = new Date(),
) {
  const day = adminDateInputToIso(draft.deliveryDate);
  return day && day >= storeOrderDeliveryMinimum(draft, now) ? day : null;
}

export type GuestIssues = Partial<Record<keyof StoreOrderGuest, "required" | "invalid">>;
type LineIssues = { quantity?: boolean; unitPrice?: boolean; farm?: boolean; product?: boolean };
type DraftIssues = {
  placedAt?: boolean;
  deliveryDate?: boolean;
  deliveredAt?: boolean;
  adminNote?: boolean;
  customerNote?: boolean;
  products?: boolean;
  user?: boolean;
  shippingFee?: boolean;
  total?: boolean;
  guest: GuestIssues;
  lines: Record<string, LineIssues>;
};

/** A stored guest as the guest fields hold it: the phone number is typed in domestic form. */
export function editableStoreOrderGuest({
  recipient_name,
  phone_number,
  province_code,
  ward_code,
  address,
}: StoreOrderGuest): StoreOrderGuest {
  return {
    recipient_name,
    phone_number: formatVietnamPhone(phone_number) ?? phone_number,
    province_code,
    ward_code,
    address,
  };
}

export function storeOrderGuestPayload(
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

/** Core counts characters, not UTF-16 units, so an emoji is one. */
export function storeOrderNoteLength(note: string) {
  return Array.from(note).length;
}

function storeOrderNoteTooLong(note: string, max: number) {
  return storeOrderNoteLength(note) > max;
}

export function validateStoreOrderDraft(
  draft: StoreOrderDraft,
  locale: AdminLocale,
  now = new Date(),
  /** Units per Product the Backend says points pay, for the amounts shown. */
  covered?: ReadonlyMap<string, number>,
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
  if (storeOrderNoteTooLong(adminNote, STORE_ADMIN_NOTE_MAX_LENGTH)) errors.adminNote = true;
  const customerNote = draft.customerNote.trim();
  if (storeOrderNoteTooLong(customerNote, MAX_CUSTOMER_NOTE_LENGTH)) errors.customerNote = true;

  const guest =
    draft.buyerType === "guest"
      ? storeOrderGuestPayload(draft.guest, errors.guest, draft.guestPhoneEntry)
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

  const pointsBuyer = storeOrderPointsBuyer(draft);
  const couponCode = storeOrderTakesCoupon(draft) ? draft.couponCode.trim() : "";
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
    useQuota,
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
    // Until the Backend answers for a ticked line, what is left to pay is unknown.
    const inPoints = pointsBuyer && useQuota ? covered?.get(product.id) : 0;
    perLine.set(
      product.id,
      count !== undefined && amount !== null && inPoints !== undefined
        ? commerceLineSubtotalVnd(product.sale_mode, Math.max(count - inPoints, 0), amount)
        : null,
    );
    if (count !== undefined) {
      const line = {
        product_id: product.id,
        quantity: count,
        ...(product.sale_mode && { sale_mode: product.sale_mode }),
        ...(pointsBuyer && { use_quota: Boolean(useQuota) }),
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
      ...(delivered ? { delivered_at: deliveredIso! } : { delivery_date: deliveryDate! }),
      ...(adminNote && { admin_note: adminNote }),
      ...(customerNote && { customer_note: customerNote }),
      ...(couponCode && { coupon_code: couponCode }),
      ...(draft.useCoins && buyer.buyer_user_id && { use_coins: true as const }),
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
    !errors.adminNote &&
    !errors.customerNote &&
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
      ? {
          locale,
          ...(pointsBuyer && { buyer_user_id: pointsBuyer }),
          lines: withCommerceLineModes(suggestionLines),
        }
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
