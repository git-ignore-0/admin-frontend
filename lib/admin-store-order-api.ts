import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import { commerceCommandVersion, COMMERCE_CONTRACT_HEADER } from "@/lib/commerce-contract";
import {
  commerceLineSubtotalVnd,
  commerceOrderLimit,
  commercePriceBasis,
  type CommerceSaleMode,
} from "@/lib/commerce-quantity";
import type { AdminLocale } from "@/lib/admin-i18n";
import { MAX_ORDER_LINES, PROVINCE_CODE, UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { api, apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse, isApiObject } from "@/lib/client-error";
import { requireCreationReceipt } from "@/lib/creation-receipt";
import { isStoreOrderCoupon } from "@/lib/store-orders";
import type { StoreOrderCoupon } from "@/lib/types";
import { parseNonNegativeBigInteger } from "@/lib/numeric-input";
import { normalizeVietnamPhone } from "@/lib/phone-number";

export { MAX_ORDER_LINES };
export { MAX_ORDER_QUANTITY } from "@/lib/commerce-quantity";
export const MAX_ORDER_AMOUNT = BigInt(Number.MAX_SAFE_INTEGER);

/** The state an Admin-created order starts in; it then follows the normal lifecycle. */
export const storeOrderInitialStatuses = ["preparing", "delivered"] as const;
export type StoreOrderInitialStatus = (typeof storeOrderInitialStatuses)[number];
/** Which Products the catalog lists: orderable now (`new`) or also discontinued (`historical`). */
export type StoreOrderProductKind = "new" | "historical";

export function storeOrderProductKind(status: StoreOrderInitialStatus): StoreOrderProductKind {
  return status === "delivered" ? "historical" : "new";
}

export type StoreOrderGuest = {
  recipient_name: string;
  phone_number: string;
  province_code: string;
  ward_code: string;
  address: string;
};

type StoreOrderMoneyInput = string | number;

type StoreOrderLineInput = {
  product_id: string;
  quantity: number;
  sale_mode?: CommerceSaleMode;
  /** Left out in a suggestion request, so the Backend proposes the catalog price. */
  unit_price_vnd?: StoreOrderMoneyInput;
  /** Waiting orders only: the Farm the stock is taken from. */
  farm_id?: string;
  /** Waiting orders of a system user only: pay what the package covers in CSA points. */
  use_quota?: boolean;
};

/** Returned for the lines that sent `use_quota`. */
export type StoreOrderLinePoints = {
  quota_eligible?: boolean;
  quota_quantity?: number;
  quota_units?: number;
};

export type StoreOrderQuoteInput = {
  kind: "recorded";
  initial_status: StoreOrderInitialStatus;
  /** ISO timestamp with an explicit offset. */
  placed_at: string;
  /** Delivered orders only. */
  delivered_at?: string;
  /** Waiting orders only; a delivered order uses the day of `delivered_at`. */
  delivery_date?: string;
  admin_note?: string;
  /** What the buyer asked for; Core keeps it unchanged and the buyer can read it. */
  customer_note?: string;
  /** Waiting orders of a system user only; Core checks it as it does at the website checkout. */
  coupon_code?: string;
  /** System users only: spend as many of their coins as the total takes. */
  use_coins?: true;
  shipping_fee_vnd?: StoreOrderMoneyInput;
  locale?: AdminLocale;
  include_line_snapshot: true;
  lines: StoreOrderLineInput[];
} & ({ buyer_user_id: string; guest?: never } | { buyer_user_id?: never; guest: StoreOrderGuest });

export type StoreOrderCreateInput = StoreOrderQuoteInput & {
  confirmation: string;
  idempotency_key: string;
  /** Guest orders only; Core saves the guest in the same transaction. */
  save_guest_contact?: true;
};

type StoreOrderQuoteFarm = {
  farm_id: string;
  farm_name: string;
  available_quantity: number;
};

type StoreOrderQuoteLine = {
  product_id: string;
  quantity: number;
  sale_mode?: CommerceSaleMode;
  price_basis_quantity?: number;
  name: string;
  sku: string;
  unit_size: string;
  unit_label: string;
  /** Null for a discontinued Product until the Admin enters a price. */
  unit_price_vnd: string | null;
  subtotal_vnd: string | null;
  suggested_unit_price_vnd: string | null;
  farm_id: string | null;
  farms: StoreOrderQuoteFarm[];
  suggested_farm_id: string | null;
} & StoreOrderLinePoints;

export type StoreOrderQuote = {
  initial_status: StoreOrderInitialStatus;
  placed_at: string;
  delivered_at: string | null;
  delivery_date: string;
  shipping_address: StoreOrderGuest;
  shipping_address_version: string | null;
  shipping_discount_reason: null;
  subtotal_vnd: string | null;
  coupon: StoreOrderCoupon | null;
  discount_amount_vnd: string;
  shipping_fee_vnd: string | null;
  suggested_shipping_fee_vnd: string | null;
  total_vnd: string | null;
  /** Only when the request asked for coins; null while the total is unknown. */
  coins_used?: string | null;
  lines: StoreOrderQuoteLine[];
  confirmation: string;
};

const storeOrdersPath = "admin/store-orders";

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATH_SEGMENT.test(value);
}

function isHexDigest(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
}

function isShippingAddress(value: unknown): value is StoreOrderGuest {
  return (
    isApiObject(value) &&
    Object.keys(value).length === 5 &&
    typeof value.recipient_name === "string" &&
    Boolean(value.recipient_name.trim()) &&
    typeof value.phone_number === "string" &&
    normalizeVietnamPhone(value.phone_number) === value.phone_number &&
    typeof value.province_code === "string" &&
    PROVINCE_CODE.test(value.province_code) &&
    typeof value.ward_code === "string" &&
    /^[0-9]{5}$/u.test(value.ward_code) &&
    typeof value.address === "string" &&
    Boolean(value.address.trim())
  );
}

function matchesGuestAddress(actual: StoreOrderGuest, requested: StoreOrderGuest) {
  return (
    actual.recipient_name === requested.recipient_name.trim() &&
    actual.phone_number === normalizeVietnamPhone(requested.phone_number) &&
    actual.province_code === requested.province_code.trim() &&
    actual.ward_code === requested.ward_code.trim() &&
    actual.address === requested.address.trim()
  );
}

function requireQuoteAmount(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^(0|[1-9][0-9]{0,15})$/u.test(value) ||
    BigInt(value) > MAX_ORDER_AMOUNT
  ) {
    throw invalidApiResponse();
  }
  return value;
}

function requireOptionalQuoteAmount(value: unknown) {
  return value === null ? null : requireQuoteAmount(value);
}

function matchesRequestedAmount(response: string, requested: StoreOrderMoneyInput) {
  const parsed = parseNonNegativeBigInteger(String(requested)).value;
  return parsed !== undefined && BigInt(response) === parsed;
}

function sameInstant(response: unknown, requested: string) {
  return (
    typeof response === "string" &&
    Number.isFinite(Date.parse(response)) &&
    Date.parse(response) === Date.parse(requested)
  );
}

function requireQuoteFarms(value: unknown, delivered: boolean) {
  if (!Array.isArray(value) || (delivered && value.length > 0)) throw invalidApiResponse();
  const seen = new Set<string>();
  return value.map((farm): StoreOrderQuoteFarm => {
    if (
      !isApiObject(farm) ||
      Object.keys(farm).length !== 3 ||
      !isUuid(farm.farm_id) ||
      seen.has(farm.farm_id.toLowerCase()) ||
      typeof farm.farm_name !== "string" ||
      !farm.farm_name.trim() ||
      typeof farm.available_quantity !== "number" ||
      !Number.isSafeInteger(farm.available_quantity) ||
      farm.available_quantity < 0
    ) {
      throw invalidApiResponse();
    }
    seen.add(farm.farm_id.toLowerCase());
    return {
      farm_id: farm.farm_id,
      farm_name: farm.farm_name,
      available_quantity: farm.available_quantity,
    };
  });
}

function requireLinePoints(
  value: Record<string, unknown>,
  requested: { quantity: number; use_quota?: boolean },
): StoreOrderLinePoints {
  if (requested.use_quota === undefined) return {};
  const { quota_eligible, quota_quantity, quota_units } = value;
  if (
    typeof quota_eligible !== "boolean" ||
    typeof quota_quantity !== "number" ||
    !Number.isInteger(quota_quantity) ||
    quota_quantity < 0 ||
    quota_quantity > (requested.use_quota ? requested.quantity : 0) ||
    typeof quota_units !== "number" ||
    !Number.isFinite(quota_units) ||
    quota_units < 0 ||
    (quota_quantity === 0) !== (quota_units === 0)
  ) {
    throw invalidApiResponse();
  }
  return { quota_eligible, quota_quantity, quota_units };
}

/** Keys the Backend adds to a line that sent `use_quota`. */
function linePointKeys({ use_quota }: { use_quota?: boolean }) {
  return use_quota === undefined ? 0 : 3;
}

function requireQuoteLine(
  value: unknown,
  requested: StoreOrderQuoteInput["lines"][number],
  delivered: boolean,
): StoreOrderQuoteLine {
  const mode = requested.sale_mode;
  const basis = commercePriceBasis(mode);
  if (
    !isApiObject(value) ||
    Object.keys(value).length !== (mode ? 14 : 12) + linePointKeys(requested) ||
    value.sale_mode !== mode ||
    value.price_basis_quantity !== (mode ? basis : undefined)
  ) {
    throw invalidApiResponse();
  }
  const { product_id, quantity, name, sku, unit_size, unit_label } = value;
  if (
    typeof name !== "string" ||
    !name.trim() ||
    typeof sku !== "string" ||
    !sku.trim() ||
    typeof unit_size !== "string" ||
    !/^\d+\.\d{3}$/u.test(unit_size) ||
    typeof unit_label !== "string" ||
    !unit_label.trim() ||
    !isUuid(product_id) ||
    product_id.toLowerCase() !== requested.product_id.toLowerCase() ||
    typeof quantity !== "number" ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > commerceOrderLimit(mode) ||
    quantity !== requested.quantity
  ) {
    throw invalidApiResponse();
  }
  const unit_price_vnd = requireOptionalQuoteAmount(value.unit_price_vnd);
  const subtotal_vnd = requireOptionalQuoteAmount(value.subtotal_vnd);
  const suggested_unit_price_vnd = requireOptionalQuoteAmount(value.suggested_unit_price_vnd);
  const price = requested.unit_price_vnd;
  const points = requireLinePoints(value, requested);
  const cashQuantity = quantity - (points.quota_quantity ?? 0);
  if (
    (unit_price_vnd === null) !== (subtotal_vnd === null) ||
    (unit_price_vnd !== null &&
      commerceLineSubtotalVnd(mode, cashQuantity, BigInt(unit_price_vnd)) !==
        BigInt(subtotal_vnd!)) ||
    (price === undefined
      ? unit_price_vnd !== suggested_unit_price_vnd
      : unit_price_vnd === null || !matchesRequestedAmount(unit_price_vnd, price))
  ) {
    throw invalidApiResponse();
  }
  const farms = requireQuoteFarms(value.farms, delivered);
  const farmIds = new Set(farms.map(({ farm_id }) => farm_id.toLowerCase()));
  const { farm_id, suggested_farm_id } = value;
  if (
    (farm_id === null) !== (requested.farm_id === undefined) ||
    (farm_id !== null &&
      (!isUuid(farm_id) || farm_id.toLowerCase() !== requested.farm_id?.toLowerCase())) ||
    (suggested_farm_id !== null &&
      (!isUuid(suggested_farm_id) || !farmIds.has(suggested_farm_id.toLowerCase())))
  ) {
    throw invalidApiResponse();
  }
  return {
    product_id,
    ...(mode && { sale_mode: mode, price_basis_quantity: basis }),
    name,
    sku,
    unit_size,
    unit_label,
    quantity,
    unit_price_vnd,
    subtotal_vnd,
    suggested_unit_price_vnd,
    farm_id: farm_id as string | null,
    farms,
    suggested_farm_id: suggested_farm_id as string | null,
    ...points,
  };
}

/** A quote carries the terms of the requested code, or none when no code was sent. */
function matchesRequestedCoupon(coupon: unknown, code: string | undefined) {
  return code === undefined
    ? coupon === null
    : isStoreOrderCoupon(coupon) && coupon.code.toUpperCase() === code.toUpperCase();
}

function requireQuote(value: unknown, requested: StoreOrderQuoteInput): StoreOrderQuote {
  if (!isApiObject(value) || Object.keys(value).length !== (requested.use_coins ? 16 : 15))
    throw invalidApiResponse();
  const {
    delivery_date,
    shipping_address,
    shipping_address_version,
    shipping_discount_reason,
    confirmation,
    delivered_at,
  } = value;
  const delivered = requested.initial_status === "delivered";
  const hasBuyerAccount = requested.buyer_user_id !== undefined;
  if (
    value.initial_status !== requested.initial_status ||
    !sameInstant(value.placed_at, requested.placed_at) ||
    (delivered
      ? requested.delivered_at === undefined || !sameInstant(delivered_at, requested.delivered_at)
      : delivered_at !== null) ||
    typeof delivery_date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(delivery_date) ||
    (requested.delivery_date !== undefined && delivery_date !== requested.delivery_date) ||
    !isShippingAddress(shipping_address) ||
    (requested.guest !== undefined && !matchesGuestAddress(shipping_address, requested.guest)) ||
    (shipping_address_version !== null && !isHexDigest(shipping_address_version)) ||
    (shipping_address_version !== null) !== hasBuyerAccount ||
    shipping_discount_reason !== null ||
    !matchesRequestedCoupon(value.coupon, requested.coupon_code) ||
    !isHexDigest(confirmation) ||
    !Array.isArray(value.lines) ||
    value.lines.length !== requested.lines.length ||
    value.lines.length < 1 ||
    value.lines.length > MAX_ORDER_LINES
  ) {
    throw invalidApiResponse();
  }
  const subtotal_vnd = requireOptionalQuoteAmount(value.subtotal_vnd);
  const shipping_fee_vnd = requireOptionalQuoteAmount(value.shipping_fee_vnd);
  const suggested_shipping_fee_vnd = requireOptionalQuoteAmount(value.suggested_shipping_fee_vnd);
  const total_vnd = requireOptionalQuoteAmount(value.total_vnd);
  const discount_amount_vnd = requireQuoteAmount(value.discount_amount_vnd);
  const coins_used = requested.use_coins && requireOptionalQuoteAmount(value.coins_used);
  if (
    coins_used !== undefined &&
    ((coins_used === null) !== (total_vnd === null) ||
      (coins_used !== null && BigInt(coins_used) > BigInt(total_vnd!)))
  ) {
    throw invalidApiResponse();
  }
  const fee = requested.shipping_fee_vnd;
  if (
    fee === undefined
      ? shipping_fee_vnd !== suggested_shipping_fee_vnd
      : shipping_fee_vnd === null || !matchesRequestedAmount(shipping_fee_vnd, fee)
  ) {
    throw invalidApiResponse();
  }
  const lines = value.lines.map((line, index) =>
    requireQuoteLine(line, requested.lines[index], delivered),
  );
  const distinctProducts = new Set(lines.map(({ product_id }) => product_id.toLowerCase()));
  const priced = lines.every((line) => line.subtotal_vnd !== null);
  const subtotal = priced
    ? lines.reduce((sum, line) => sum + BigInt(line.subtotal_vnd!), 0n)
    : null;
  if (
    distinctProducts.size !== lines.length ||
    (subtotal === null) !== (subtotal_vnd === null) ||
    (subtotal !== null && BigInt(subtotal_vnd!) !== subtotal) ||
    (subtotal_vnd === null || shipping_fee_vnd === null) !== (total_vnd === null) ||
    (value.coupon === null && BigInt(discount_amount_vnd) !== 0n) ||
    (subtotal_vnd !== null && BigInt(discount_amount_vnd) > BigInt(subtotal_vnd)) ||
    (total_vnd !== null &&
      BigInt(total_vnd) !==
        BigInt(subtotal_vnd!) - BigInt(discount_amount_vnd) + BigInt(shipping_fee_vnd!))
  ) {
    throw invalidApiResponse();
  }
  return {
    initial_status: requested.initial_status,
    placed_at: value.placed_at as string,
    delivered_at: (delivered_at as string | null) ?? null,
    delivery_date,
    shipping_address,
    shipping_address_version,
    shipping_discount_reason: null,
    subtotal_vnd,
    coupon: value.coupon as StoreOrderCoupon | null,
    discount_amount_vnd,
    shipping_fee_vnd,
    suggested_shipping_fee_vnd,
    total_vnd,
    ...(coins_used !== undefined && { coins_used }),
    lines,
    confirmation,
  };
}

function storeOrderCommandHeaders(payload: StoreOrderQuoteInput) {
  return { [COMMERCE_CONTRACT_HEADER]: commerceCommandVersion(payload.lines) };
}

export const storeOrderFarmOptionsKey = ["store-order-create", "farm-options"] as const;

export type StoreOrderFarmOptionsInput = {
  locale: AdminLocale;
  /** Whose CSA points the lines sending `use_quota` ask about. */
  buyer_user_id?: string;
  lines: {
    product_id: string;
    quantity: number;
    sale_mode?: CommerceSaleMode;
    use_quota?: boolean;
  }[];
};

export type StoreOrderFarmOptions = {
  lines: ({
    product_id: string;
    farms: StoreOrderQuoteFarm[];
    suggested_farm_id: string | null;
  } & StoreOrderLinePoints)[];
};

function requireFarmOptions(value: unknown, input: StoreOrderFarmOptionsInput) {
  if (!isApiObject(value) || !Array.isArray(value.lines)) throw invalidApiResponse();
  if (value.lines.length !== input.lines.length) throw invalidApiResponse();
  const lines = value.lines.map((line, index) => {
    if (
      !isApiObject(line) ||
      Object.keys(line).length !== 3 + linePointKeys(input.lines[index]) ||
      typeof line.product_id !== "string" ||
      line.product_id.toLowerCase() !== input.lines[index].product_id.toLowerCase()
    )
      throw invalidApiResponse();
    const farms = requireQuoteFarms(line.farms, false);
    const suggested = line.suggested_farm_id;
    if (
      suggested !== null &&
      (!isUuid(suggested) ||
        !farms.some((farm) => farm.farm_id.toLowerCase() === suggested.toLowerCase()))
    )
      throw invalidApiResponse();
    return {
      product_id: input.lines[index].product_id,
      farms,
      suggested_farm_id: suggested,
      ...requireLinePoints(line, input.lines[index]),
    };
  });
  return { lines } satisfies StoreOrderFarmOptions;
}

/** Farms whose batches selling today can fill each line; needs only Products and quantities. */
export async function getAdminStoreOrderFarmOptions(
  input: StoreOrderFarmOptionsInput,
  signal?: AbortSignal,
) {
  const data = await api<unknown>(`${storeOrdersPath}/farm-options`, {
    method: "POST",
    headers: { [COMMERCE_CONTRACT_HEADER]: commerceCommandVersion(input.lines) },
    body: JSON.stringify(input),
    signal,
  });
  return requireFarmOptions(data, input);
}

export async function quoteAdminStoreOrder(payload: StoreOrderQuoteInput, signal?: AbortSignal) {
  const quote = await api<unknown>(`${storeOrdersPath}/quote`, {
    method: "POST",
    headers: storeOrderCommandHeaders(payload),
    body: JSON.stringify(payload),
    signal,
  });
  return requireQuote(quote, payload);
}

function orderFromReceipt(data: unknown, meta: unknown, key: string) {
  const id = requireCreationReceipt(meta, key, "create_store_order");
  if (isApiObject(data) && isUuid(data.id) && data.id.toLowerCase() !== id.toLowerCase()) {
    throw invalidApiResponse();
  }
  // The detail route reloads the order using the confirmed resource ID.
  return { id };
}

export async function createAdminStoreOrder(
  payload: StoreOrderCreateInput,
  shouldRedirectToLogin?: () => boolean,
) {
  const { data, meta } = await apiEnvelope<unknown>(
    storeOrdersPath,
    { method: "POST", headers: storeOrderCommandHeaders(payload), body: JSON.stringify(payload) },
    { allowMissingData: true, shouldRedirectToLogin },
  );
  return orderFromReceipt(data, meta, payload.idempotency_key);
}

type StoreOrderCreationResolution = { id: string } | { closed: true };

function resolutionFromReceipt(
  data: unknown,
  meta: unknown,
  key: string,
  changed: () => void,
): StoreOrderCreationResolution {
  if (isApiObject(data) && data.closed === true) {
    const receipt = isApiObject(meta) ? meta.action_receipt : undefined;
    if (
      !isApiObject(receipt) ||
      receipt.action !== "create_store_order" ||
      !isUuid(receipt.idempotency_key) ||
      receipt.idempotency_key.toLowerCase() !== key.toLowerCase() ||
      receipt.resource_id !== null
    )
      throw invalidApiResponse();
    return { closed: true };
  }
  const order = orderFromReceipt(data, meta, key);
  changed();
  return order;
}

export async function closeAdminStoreOrderCreation(
  key: string,
  shouldRedirectToLogin?: () => boolean,
) {
  if (!isUuid(key)) throw invalidApiResponse();
  const changed = captureDashboardChange();
  const { data, meta } = await apiEnvelope<unknown>(
    `${storeOrdersPath}/close-creation`,
    { method: "POST", body: JSON.stringify({ idempotency_key: key }) },
    { allowMissingData: true, shouldRedirectToLogin },
  );
  return resolutionFromReceipt(data, meta, key, changed);
}

export async function recoverAdminStoreOrder(
  key: string,
  signal?: AbortSignal,
  shouldRedirectToLogin?: () => boolean,
) {
  if (!isUuid(key)) throw invalidApiResponse();
  const changed = captureDashboardChange();
  const query = new URLSearchParams({ creation_key: key });
  const { data, meta } = await apiEnvelope<unknown>(
    `${storeOrdersPath}?${query}`,
    { signal },
    { allowMissingData: true, shouldRedirectToLogin },
  );
  return resolutionFromReceipt(data, meta, key, changed);
}
