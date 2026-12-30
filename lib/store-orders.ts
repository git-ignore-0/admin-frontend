import { formatAdminDate } from "@/lib/admin-date";
import { requirePaginatedList } from "@/lib/api-response";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { api, apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse, isApiObject } from "@/lib/client-error";
import type { AdminLocale } from "@/lib/admin-i18n";
import {
  type CommerceSaleMode,
  commerceLineSubtotalVnd,
  commerceOrderLimit,
  commercePriceBasis,
  formatWeightKg,
  isCommerceSaleMode,
  parseCommerceQuantity,
  weightDraftText,
} from "@/lib/commerce-quantity";
import { csaRoundStatuses } from "@/lib/csa-rounds";
import { storeOrderSorts } from "@/lib/types";
import type {
  PaginationMeta,
  StoreOrder,
  StoreOrderAction,
  StoreEditLine,
  StorePrepareLine,
  StoreOrderSource,
  StoreOrderSort,
  StoreOrderStatus,
  StorePaymentStatus,
  StoreReturnLine,
  StoreReturnPreview,
  StoreSourceLine,
} from "@/lib/types";

export const storeOrderListRevisionKey = ["store-orders-list-revision"] as const;

export type StoreOrderQuery = {
  userId?: string;
  page?: number;
  pageSize?: number;
  search?: string;
  status?: StoreOrderStatus | "";
  paymentStatus?: StorePaymentStatus | "";
  source?: StoreOrderSource | "";
  overdue?: boolean;
  sort?: StoreOrderSort;
};

export const storeOrderSources: StoreOrderSource[] = ["customer", "admin", "csa_round"];

export const storeOrderStatuses: StoreOrderStatus[] = [
  "pending_review",
  "preparing",
  "pending_delivery",
  "shipping",
  "delivered",
  "completed",
  "cancelled",
  "returned",
];

export function buildStoreOrderQuery(query: StoreOrderQuery) {
  const params = new URLSearchParams({
    page: String(query.page ?? 1),
    page_size: String(query.pageSize ?? 20),
  });
  const search = query.search?.trim();
  if (search) params.set("search", search);
  if (query.status) params.set("status", query.status);
  if (query.paymentStatus) params.set("payment_status", query.paymentStatus);
  if (query.source) params.set("source", query.source);
  if (query.overdue) params.set("overdue", "true");
  if (query.sort) params.set("sort", query.sort);
  if (query.userId !== undefined) params.set("user_id", query.userId);
  return params.toString();
}

const paymentStatuses: StorePaymentStatus[] = [
  "not_required",
  "unconfirmed",
  "received",
  "refunded",
];
/** What an Admin can record; coins are recorded by Core. */
export const storePaymentMethods = ["cash", "bank_transfer"] as const;

export type StoreOrderListContext = {
  // undefined means unfiltered; null means a filter was present but invalid.
  userId: string | null | undefined;
  search: string;
  status: StoreOrderStatus | "";
  paymentStatus: StorePaymentStatus | "";
  source: StoreOrderSource | "";
  overdue: boolean;
  sort: StoreOrderSort;
  page: number;
};

export function readStoreOrderListContext(
  params: Pick<URLSearchParams, "get" | "getAll">,
): StoreOrderListContext {
  const owners = params.getAll("user_id");
  const rawPage = params.get("page") ?? "";
  const page = /^[1-9]\d*$/u.test(rawPage) ? Number(rawPage) : 1;
  return {
    userId: !owners.length
      ? undefined
      : owners.length === 1 && UUID_PATH_SEGMENT.test(owners[0])
        ? owners[0].toLowerCase()
        : null,
    search: (params.get("search") ?? "").trim(),
    status: storeOrderStatuses.find((value) => params.get("status") === value) ?? "",
    paymentStatus: paymentStatuses.find((value) => params.get("payment_status") === value) ?? "",
    source: storeOrderSources.find((value) => params.get("source") === value) ?? "",
    overdue: params.get("overdue") === "true",
    sort: storeOrderSorts.find((value) => params.get("sort") === value) ?? "created_desc",
    page: page <= 10_000 ? page : 1,
  };
}

export function storeOrderListHref(context: Partial<StoreOrderListContext>, orderId?: string) {
  const params = new URLSearchParams();
  if (context.userId !== undefined) params.set("user_id", context.userId ?? "");
  if (context.search) params.set("search", context.search);
  if (context.status) params.set("status", context.status);
  if (context.paymentStatus) params.set("payment_status", context.paymentStatus);
  if (context.source) params.set("source", context.source);
  if (context.overdue) params.set("overdue", "true");
  if (context.sort && context.sort !== "created_desc") params.set("sort", context.sort);
  if (context.page && context.page > 1) params.set("page", String(context.page));
  const path = orderId ? `/store-orders/${encodeURIComponent(orderId)}` : "/store-orders";
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
export function duplicateStoreOrderHref(orderId: string) {
  return `/store-orders/new?duplicate=${encodeURIComponent(orderId)}`;
}

const selectionStates = [
  "selecting",
  "locked",
  "reselecting",
  "confirmed",
  "cancelled",
  "delivered",
];

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATH_SEGMENT.test(value);
}

function hasStoreOrderCreation(value: unknown) {
  return (
    value === undefined ||
    (isApiObject(value) && (value.actor_id === null || isUuid(value.actor_id)))
  );
}

function hasStoreOrderSummary(order: StoreOrder) {
  return (
    isApiObject(order) &&
    typeof order.id === "string" &&
    typeof order.reference_code === "string" &&
    hasStoreOrderCreation(order.creation) &&
    storeOrderSources.includes(order.source) &&
    Array.isArray(order.allowed_actions) &&
    order.allowed_actions.every((action) => typeof action === "string") &&
    storeOrderStatuses.includes(order.status) &&
    paymentStatuses.includes(order.payment_status) &&
    typeof order.total_vnd === "string" &&
    typeof order.is_overdue === "boolean" &&
    typeof order.created_at === "string" &&
    typeof order.placed_at === "string" &&
    (order.payment_method === null ||
      order.payment_method === "coins" ||
      storePaymentMethods.includes(order.payment_method)) &&
    typeof order.server_time === "string" &&
    isApiObject(order.shipping_address) &&
    typeof order.shipping_address.recipient_name === "string" &&
    typeof order.shipping_address.phone_number === "string" &&
    (order.csa === undefined || (isApiObject(order.csa) && isApiObject(order.csa.round)))
  );
}

export async function listStoreOrders(query: StoreOrderQuery = {}, signal?: AbortSignal) {
  if (query.userId !== undefined && !UUID_PATH_SEGMENT.test(query.userId)) {
    throw invalidApiResponse();
  }
  const payload = requirePaginatedList(
    await apiEnvelope<StoreOrder[], PaginationMeta>(
      `admin/store-orders?${buildStoreOrderQuery(query)}`,
      { signal },
    ),
    undefined,
    query.page ?? 1,
  );
  if (!payload.data.every((order) => hasStoreOrderSummary(order) && hasOrderLines(order.lines)))
    throw invalidApiResponse();
  return payload;
}

function stringFields(value: Record<string, unknown>, fields: string[]) {
  return fields.every((field) => typeof value[field] === "string");
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function optionalText(value: unknown) {
  return value === undefined || value === null || typeof value === "string";
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isVnd(value: unknown): value is string {
  return typeof value === "string" && /^\d+$/u.test(value);
}

/** The terms an order keeps of its discount code. */
export function isStoreOrderCoupon(coupon: unknown): coupon is NonNullable<StoreOrder["coupon"]> {
  return (
    isApiObject(coupon) &&
    typeof coupon.code === "string" &&
    coupon.code !== "" &&
    (coupon.discount_type === "percent" || coupon.discount_type === "fixed") &&
    typeof coupon.discount_value === "string" &&
    /^\d+(\.\d{1,2})?$/u.test(coupon.discount_value) &&
    (coupon.maximum_discount_amount === null || isVnd(coupon.maximum_discount_amount))
  );
}

function hasOrderDiscount(order: StoreOrder) {
  const coupon: unknown = order.coupon;
  return (
    isVnd(order.discount_amount_vnd) &&
    isVnd(order.ordered_discount_amount_vnd) &&
    [
      [order.subtotal_vnd, order.discount_amount_vnd, order.total_vnd],
      [order.ordered_subtotal_vnd, order.ordered_discount_amount_vnd, order.ordered_total_vnd],
    ].every(
      ([subtotal, discount, total]) =>
        BigInt(discount) <= BigInt(subtotal) &&
        (coupon !== null || BigInt(discount) === 0n) &&
        BigInt(total) === BigInt(subtotal) - BigInt(discount) + BigInt(order.shipping_fee_vnd),
    ) &&
    (coupon === null || isStoreOrderCoupon(coupon))
  );
}

function isOptionalInvoiceTranslation(value: unknown) {
  return (
    value === undefined ||
    (isApiObject(value) &&
      Object.entries(value).every(
        ([locale, text]) => (locale === "vi" || locale === "en") && typeof text === "string",
      ))
  );
}

function hasOrderLine(value: unknown): value is StoreOrder["lines"][number] {
  return (
    isApiObject(value) &&
    isUuid(value.id) &&
    isUuid(value.product_id) &&
    isOptionalInvoiceTranslation(value.names) &&
    isOptionalInvoiceTranslation(value.unit_labels) &&
    stringFields(value, [
      "sku",
      "name",
      "unit_size",
      "unit_label",
      "unit_price_vnd",
      "cash_subtotal_vnd",
    ]) &&
    // 0 marks a line removed while preparing; 0 ordered marks a Product added then.
    count(value.quantity) &&
    count(value.quota_quantity) &&
    count(value.cash_quantity) &&
    count(value.ordered_quantity) &&
    count(value.ordered_quota_quantity) &&
    count(value.ordered_cash_quantity) &&
    isVnd(value.ordered_cash_subtotal_vnd) &&
    value.ordered_cash_quantity + value.ordered_quota_quantity === value.ordered_quantity &&
    (value.quota_group_id === null || isUuid(value.quota_group_id)) &&
    (value.quota_cost === null ||
      (typeof value.quota_cost === "number" && Number.isFinite(value.quota_cost))) &&
    typeof value.quota_units === "number" &&
    Number.isFinite(value.quota_units) &&
    isCommerceSaleMode(value.sale_mode) &&
    value.price_basis_quantity === commercePriceBasis(value.sale_mode) &&
    isVnd(value.unit_price_vnd) &&
    isVnd(value.cash_subtotal_vnd) &&
    value.cash_quantity + value.quota_quantity === value.quantity &&
    BigInt(value.cash_subtotal_vnd) ===
      commerceLineSubtotalVnd(value.sale_mode, value.cash_quantity, BigInt(value.unit_price_vnd)) &&
    (value.sale_mode !== "weight" ||
      (value.quota_quantity === 0 && value.quota_group_id === null && value.quota_units === 0))
  );
}

function hasOrderLines(value: unknown) {
  return Array.isArray(value) && value.every(hasOrderLine);
}

function hasOrderCSA(value: unknown, orderId: string) {
  if (!isApiObject(value) || !isApiObject(value.round) || !isApiObject(value.selection))
    return false;
  const { round, selection } = value;
  return (
    isUuid(round.id) &&
    stringFields(round, ["name", "opens_at", "closes_at", "delivery_date", "server_time"]) &&
    csaRoundStatuses.some((status) => status === round.status) &&
    isUuid(selection.id) &&
    isUuid(selection.membership_id) &&
    isUuid(selection.round_id) &&
    selection.round_id.toLowerCase() === round.id.toLowerCase() &&
    isUuid(selection.order_id) &&
    selection.order_id.toLowerCase() === orderId &&
    selectionStates.some((status) => status === selection.state) &&
    count(selection.revision) &&
    optionalText(selection.reopen_until) &&
    typeof selection.server_time === "string" &&
    Array.isArray(selection.lines) &&
    selection.lines.every(
      (line: unknown) =>
        isApiObject(line) &&
        isUuid(line.product_id) &&
        count(line.quantity) &&
        line.quantity > 0 &&
        stringFields(line, ["name", "unit_size", "unit_label", "quota_cost"]),
    )
  );
}

function hasSourceLines(value: unknown, orderLines: StoreOrder["lines"]) {
  // A line removed while preparing has nothing left to source.
  const active = orderLines.filter((line) => line.quantity > 0);
  if (!Array.isArray(value) || value.length !== active.length) return false;
  const lines = new Map(active.map((line) => [line.id.toLowerCase(), line]));
  if (lines.size !== active.length) return false;
  return value.every((row: unknown) => {
    if (
      !isApiObject(row) ||
      !isUuid(row.line_id) ||
      !isUuid(row.product_id) ||
      !count(row.required_quantity) ||
      row.required_quantity < 1 ||
      (row.assigned_farm_id !== null && !isUuid(row.assigned_farm_id)) ||
      (row.suggested_farm_id !== null && !isUuid(row.suggested_farm_id)) ||
      !Array.isArray(row.farms)
    )
      return false;
    const id = row.line_id.toLowerCase();
    const line = lines.get(id);
    if (
      !line ||
      line.product_id.toLowerCase() !== row.product_id.toLowerCase() ||
      line.quantity !== row.required_quantity ||
      line.sale_mode !== row.sale_mode
    )
      return false;
    lines.delete(id);
    const farms = new Set<string>();
    const suggested = row.suggested_farm_id?.toLowerCase();
    let suggestionValid = suggested === undefined;
    const options: unknown[] = row.farms;
    for (const farm of options) {
      if (
        !isApiObject(farm) ||
        !isUuid(farm.farm_id) ||
        typeof farm.farm_name !== "string" ||
        !count(farm.available_quantity) ||
        typeof farm.eligible !== "boolean" ||
        (farm.eligible && farm.available_quantity < line.quantity)
      )
        return false;
      const farmId = farm.farm_id.toLowerCase();
      if (farms.has(farmId)) return false;
      farms.add(farmId);
      if (suggested === farmId && farm.eligible) suggestionValid = true;
    }
    return suggestionValid;
  });
}

/** The QR exists only while money is due, and must ask exactly for that money. */
function hasPaymentQr(order: StoreOrder) {
  const qr = order.payment_qr;
  if (qr === undefined || qr === null) return true;
  const text = (value: unknown) => typeof value === "string" && value.trim() !== "";
  const due = Number(order.amount_due_vnd);
  return (
    order.payment_status === "unconfirmed" &&
    isApiObject(qr) &&
    text(qr.bank_bin) &&
    text(qr.bank_name) &&
    text(qr.account_number) &&
    text(qr.account_name) &&
    text(qr.transfer_content) &&
    qr.amount_vnd === due &&
    isApiObject(qr.qr_payload) &&
    qr.qr_payload.acqId === qr.bank_bin &&
    qr.qr_payload.accountNo === qr.account_number &&
    qr.qr_payload.accountName === qr.account_name &&
    qr.qr_payload.amount === due &&
    qr.qr_payload.addInfo === qr.transfer_content
  );
}

function hasCoins(order: StoreOrder) {
  return (
    isVnd(order.coins_used) &&
    isVnd(order.amount_due_vnd) &&
    BigInt(order.coins_used) + BigInt(order.amount_due_vnd) === BigInt(order.total_vnd)
  );
}

/** The money still to collect on an order part-paid in coins, null when there is none to ask for. */
export function storeCoinOrderDue(order: StoreOrder) {
  return order.coins_used !== "0" &&
    order.payment_status === "unconfirmed" &&
    order.status !== "cancelled"
    ? order.amount_due_vnd
    : null;
}

/** What the order's coins become at another total: they never pay above it, and take no more. */
export function storeCoinsAtTotal(order: Pick<StoreOrder, "coins_used">, total: bigint) {
  const used = BigInt(order.coins_used);
  const kept = used < total ? used : total;
  return { due: total - kept, returned: used - kept };
}

/** True when nothing was paid back by hand. */
export function isRefundedInCoins(
  order: Pick<StoreOrder, "payment_status" | "payment_method" | "return_request">,
) {
  return (
    order.payment_status === "refunded" &&
    (order.payment_method === "coins" || Number(order.return_request?.refund_coins ?? 0) > 0)
  );
}

function hasReturnRequest(value: unknown) {
  return (
    value === undefined ||
    value === null ||
    (isApiObject(value) &&
      ["pending", "approved", "rejected"].includes(String(value.status)) &&
      stringFields(value, ["reason", "created_at"]) &&
      optionalText(value.rejection_reason) &&
      optionalText(value.decided_at) &&
      isVnd(value.refund_vnd) &&
      isVnd(value.refund_coins) &&
      Array.isArray(value.lines) &&
      value.lines.every(
        (row) =>
          isApiObject(row) &&
          isUuid(row.line_id) &&
          count(row.requested_quantity) &&
          (row.approved_quantity === null || count(row.approved_quantity)) &&
          (row.refund_vnd === null || isVnd(row.refund_vnd)),
      ) &&
      Array.isArray(value.images) &&
      value.images.every((image) => isApiObject(image) && typeof image.url === "string"))
  );
}

function requireStoreOrderDetail(order: StoreOrder, orderId: string): StoreOrder {
  if (
    !hasStoreOrderSummary(order) ||
    !isUuid(order.id) ||
    order.id.toLowerCase() !== orderId ||
    (order.buyer_user_id != null && !isUuid(order.buyer_user_id)) ||
    (order.locale !== "vi" && order.locale !== "en") ||
    !isTimestamp(order.server_time) ||
    (order.allowed_actions.includes("edit_note") &&
      (typeof order.admin_note !== "string" || !isTimestamp(order.updated_at))) ||
    (order.allowed_actions.includes("edit_lines") && !isTimestamp(order.updated_at)) ||
    !stringFields(order.shipping_address, ["province_code", "ward_code", "address"]) ||
    ![
      order.subtotal_vnd,
      order.ordered_subtotal_vnd,
      order.shipping_fee_vnd,
      order.total_vnd,
      order.ordered_total_vnd,
    ].every(isVnd) ||
    !hasOrderDiscount(order) ||
    !hasCoins(order) ||
    ![
      "delivery_date",
      "shipping_discount_reason",
      "confirmed_at",
      "prepared_at",
      "shipping_at",
      "payment_received_at",
      "delivered_at",
      "cancelled_at",
      "reconciliation_note",
      "cancellation_reason",
    ].every((field) => optionalText((order as Record<string, unknown>)[field])) ||
    (order.shipping_benefit != null &&
      (!isApiObject(order.shipping_benefit) ||
        !isUuid(order.shipping_benefit.round_id) ||
        !isUuid(order.shipping_benefit.csa_order_id) ||
        !optionalText(order.shipping_benefit.delivery_date) ||
        !optionalText(order.shipping_benefit.delivery_at))) ||
    (order.csa !== undefined && !hasOrderCSA(order.csa, orderId)) ||
    !hasPaymentQr(order) ||
    !hasReturnRequest(order.return_request) ||
    !hasOrderLines(order.lines)
  )
    throw invalidApiResponse();

  const lines = new Map(order.lines.map((line) => [line.id, line]));
  const products = new Set(order.lines.map((line) => line.product_id));
  function stockRow(value: unknown): value is Record<string, unknown> {
    return (
      isApiObject(value) &&
      isUuid(value.line_id) &&
      lines.has(value.line_id) &&
      isUuid(value.batch_id)
    );
  }
  function batchRow(value: unknown): value is Record<string, unknown> {
    return (
      stockRow(value) &&
      isUuid(value.product_id) &&
      value.product_id === lines.get(String(value.line_id))?.product_id &&
      isUuid(value.farm_id) &&
      stringFields(value, ["farm_name", "start_date", "end_date"])
    );
  }
  const { allocation_suggestion: suggestion, source_inventory: inventory, allocations } = order;
  if (
    !Array.isArray(suggestion) ||
    !suggestion.every((row) => stockRow(row) && count(row.quantity) && row.quantity > 0) ||
    !Array.isArray(allocations) ||
    !allocations.every(
      (row) =>
        batchRow(row) &&
        isUuid(row.id) &&
        row.sale_mode === lines.get(row.line_id)?.sale_mode &&
        count(row.quantity) &&
        row.quantity > 0,
    ) ||
    !isApiObject(inventory) ||
    typeof inventory.refresh_required_before_prepare !== "boolean" ||
    !hasSourceLines(inventory.lines, order.lines) ||
    !Array.isArray(inventory.candidates) ||
    !inventory.candidates.every((row) => batchRow(row) && count(row.available_quantity)) ||
    !Array.isArray(inventory.product_reservations) ||
    !inventory.product_reservations.every(
      (row) =>
        isApiObject(row) &&
        isUuid(row.product_id) &&
        products.has(row.product_id) &&
        count(row.reserved_quantity) &&
        count(row.this_order_quantity) &&
        count(row.other_orders_quantity),
    )
  )
    throw invalidApiResponse();
  return order;
}

type StoreOrderRequestOptions = { shouldRedirectToLogin?: () => boolean };

export async function getStoreOrder(
  id: string,
  signal?: AbortSignal,
  options?: StoreOrderRequestOptions & { prefill?: boolean },
) {
  if (!isUuid(id)) throw invalidApiResponse();
  const orderId = id.toLowerCase();
  const path = `admin/store-orders/${orderId}${options?.prefill ? "?prefill=1" : ""}`;
  const init = signal ? { signal } : undefined;
  const order = options
    ? await api<StoreOrder>(path, init, options)
    : init
      ? await api<StoreOrder>(path, init)
      : await api<StoreOrder>(path);
  return requireStoreOrderDetail(order, orderId);
}

export async function getStoreOrderShareToken(
  id: string,
  signal?: AbortSignal,
  options?: StoreOrderRequestOptions,
) {
  if (!isUuid(id)) throw invalidApiResponse();
  const data = await api<unknown>(
    `admin/store-orders/${id.toLowerCase()}/share`,
    { method: "POST", body: "{}", signal },
    options,
  );
  const token = isApiObject(data) ? data.share_token : undefined;
  if (typeof token !== "string" || token.length !== 64 || !/^[a-f0-9]{64}$/.test(token)) {
    throw invalidApiResponse();
  }
  return token;
}

export function isStoreOrderDetailLocation(orderId: string) {
  return window.location.pathname.toLowerCase() === `/store-orders/${orderId.toLowerCase()}`;
}

/**
 * Soft-deletes an Admin-created order. Core then answers 404 for it everywhere, so a
 * missing order is also a deleted one: a replay after an unknown outcome settles here.
 */
export async function deleteStoreOrder(
  id: string,
  idempotencyKey: string,
  signal?: AbortSignal,
  options?: StoreOrderRequestOptions,
) {
  if (!isUuid(id) || !isUuid(idempotencyKey)) throw invalidApiResponse();
  const orderId = id.toLowerCase();
  try {
    const { data, meta } = await apiEnvelope<unknown>(
      `admin/store-orders/${orderId}/delete`,
      { method: "POST", body: JSON.stringify({ idempotency_key: idempotencyKey }), signal },
      { ...options, allowMissingData: true },
    );
    const receipt = isApiObject(meta) ? meta.action_receipt : undefined;
    if (
      !isApiObject(data) ||
      data.deleted !== true ||
      !isApiObject(receipt) ||
      !isUuid(receipt.order_id) ||
      receipt.order_id.toLowerCase() !== orderId ||
      receipt.action !== "delete" ||
      !isUuid(receipt.idempotency_key) ||
      receipt.idempotency_key.toLowerCase() !== idempotencyKey.toLowerCase()
    )
      throw invalidApiResponse();
  } catch (error) {
    if (!isStoreOrderMissing(error)) throw error;
  }
  return "deleted" as const;
}

export function isStoreOrderMissing(error: unknown) {
  const { status, message } = (error ?? {}) as { status?: number; message?: string };
  return status === 404 && message === "store_order_not_found";
}

const storeOrderActionPaths: Record<StoreOrderAction, string> = {
  confirm: "confirm",
  prepare: "prepare",
  start_delivery: "start-delivery",
  deliver: "deliver",
  record_payment: "record-payment",
  cancel: "cancel",
  change_delivery_date: "delivery-date",
  edit_note: "edit-note",
  approve_return: "return/approve",
  reject_return: "return/reject",
  edit_lines: "edit-lines",
};

/** Every Admin action of the lifecycle, in the order the buttons appear. */
const storeOrderActions = Object.keys(storeOrderActionPaths) as StoreOrderAction[];

export async function mutateStoreOrder(
  id: string,
  action: StoreOrderAction,
  payload: Record<string, unknown>,
  options?: StoreOrderRequestOptions,
) {
  const key = payload.idempotency_key;
  if (!isUuid(id) || !isUuid(key)) throw invalidApiResponse();
  const orderId = id.toLowerCase();
  const path = `admin/store-orders/${orderId}/${storeOrderActionPaths[action]}`;
  const init = {
    method: "POST",
    body: JSON.stringify(payload),
  };
  const { data, meta } = await apiEnvelope<StoreOrder>(path, init, {
    ...options,
    allowMissingData: true,
  });
  const receipt = isApiObject(meta) ? meta.action_receipt : undefined;
  if (
    !isApiObject(receipt) ||
    !isUuid(receipt.order_id) ||
    receipt.order_id.toLowerCase() !== orderId ||
    receipt.action !== action ||
    !isUuid(receipt.idempotency_key) ||
    receipt.idempotency_key.toLowerCase() !== key.toLowerCase()
  ) {
    throw invalidApiResponse();
  }
  if (!data) return null;
  try {
    return requireStoreOrderDetail(data, orderId);
  } catch (error) {
    if (error instanceof Error && error.message === "invalid_response") return null;
    throw error;
  }
}

/** What `edit_lines` would make of the order, computed by Core and never saved. */
export async function previewStoreLineEdit(
  id: string,
  body: { expected_updated_at: string; lines: readonly StoreEditLine[] },
  signal?: AbortSignal,
  options?: StoreOrderRequestOptions,
) {
  if (!isUuid(id)) throw invalidApiResponse();
  const orderId = id.toLowerCase();
  const { data, meta } = await apiEnvelope<StoreOrder>(
    `admin/store-orders/${orderId}/edit-lines/preview`,
    { method: "POST", body: JSON.stringify(body), signal },
    options,
  );
  const eligible = isApiObject(meta) ? meta.quota_eligible_product_ids : undefined;
  if (!Array.isArray(eligible) || !eligible.every(isUuid)) throw invalidApiResponse();
  return {
    order: requireStoreOrderDetail(data, orderId),
    /** The Products a line added now could pay for with CSA points. */
    quotaEligible: new Set(eligible.map((productId) => productId.toLowerCase())),
  };
}

/** What taking these lines back would refund, computed by Core and never saved. */
export async function previewStoreReturn(
  id: string,
  lines: readonly StoreReturnLine[],
  signal?: AbortSignal,
) {
  if (!isUuid(id)) throw invalidApiResponse();
  const { data } = await apiEnvelope<StoreReturnPreview>(
    `admin/store-orders/${id.toLowerCase()}/return/preview`,
    { method: "POST", body: JSON.stringify({ lines }), signal },
  );
  if (
    !isApiObject(data) ||
    !isVnd(data.refund_vnd) ||
    (data.refund_method !== "coins" && data.refund_method !== "manual") ||
    !count(data.referral_points) ||
    !Array.isArray(data.lines) ||
    data.lines.length !== lines.length ||
    !lines.every(({ line_id, quantity }) =>
      data.lines.some(
        (row) =>
          isApiObject(row) &&
          row.line_id === line_id &&
          row.quantity === quantity &&
          isVnd(row.refund_vnd) &&
          typeof row.takes_stock === "boolean" &&
          typeof row.can_restock === "boolean",
      ),
    )
  )
    throw invalidApiResponse();
  return data;
}

export type StoreOrderConfirmation = {
  action: StoreOrderAction;
  /** The delivery date a `change_delivery_date` request asked for. */
  deliveryDate?: string;
};

/** An action receipt confirms the write even when this projection needs a fresh read. */
export function reflectsStoreOrderAction(
  order: StoreOrder,
  { action, deliveryDate }: StoreOrderConfirmation,
) {
  switch (action) {
    case "confirm":
      return isTimestamp(order.confirmed_at);
    case "prepare":
      return isTimestamp(order.prepared_at);
    case "start_delivery":
      return isTimestamp(order.shipping_at);
    case "deliver":
      return isTimestamp(order.delivered_at);
    case "record_payment":
      return isTimestamp(order.payment_received_at);
    case "cancel":
      return isTimestamp(order.cancelled_at);
    case "edit_note":
      // The matching receipt proves the save. A later edit may already have replaced it.
      return typeof order.admin_note === "string";
    case "edit_lines":
      return true;
    case "change_delivery_date":
      return order.delivery_date === deliveryDate;
    case "approve_return":
      return order.return_request?.status === "approved";
    case "reject_return":
      return order.return_request?.status === "rejected";
  }
}

export { formatCommerceMoney as formatStoreMoney } from "@/lib/commerce-quantity";

/**
 * The invoice needs the final quantities, so it opens once the order is prepared. An
 * order cancelled before that never had them.
 */
export function canPrintStoreInvoice(order: Pick<StoreOrder, "status" | "prepared_at">) {
  if (order.status === "cancelled") return isTimestamp(order.prepared_at);
  return order.status !== "pending_review" && order.status !== "preparing";
}

/** What Core says the Admin may do next; the CMS never infers it from the status. */
export function getStoreOrderActions(order: Pick<StoreOrder, "allowed_actions">) {
  return storeOrderActions.filter((action) => order.allowed_actions.includes(action));
}

export function getStoreOrderPrimaryAction(
  actions: readonly StoreOrderAction[],
): StoreOrderAction | null {
  // Payment can be recorded alongside other steps, so it leads only when nothing else is left.
  const priority: StoreOrderAction[] = [
    "confirm",
    "prepare",
    "start_delivery",
    "deliver",
    "record_payment",
  ];
  return priority.find((action) => actions.includes(action)) ?? null;
}

/** The Farm and quantity the Admin sets for each line while preparing the order. */
export type StorePrepareDraft = ReadonlyMap<
  string,
  { farmId: string | null; quantity: string; locale: AdminLocale }
>;

export function reconcileStorePrepareDraft(
  order: StoreOrder,
  locale: AdminLocale,
  previous?: StorePrepareDraft,
): StorePrepareDraft {
  return new Map(
    (order.source_inventory?.lines ?? []).map(({ line_id, suggested_farm_id }) => {
      const id = line_id.toLowerCase();
      const line = order.lines.find((item) => item.id.toLowerCase() === id);
      const suggested = suggested_farm_id?.toLowerCase() ?? null;
      const kept = previous?.get(id);
      return [
        id,
        // Only a Farm already set is kept: Core suggests none until the order is confirmed.
        kept
          ? { ...kept, farmId: kept.farmId ?? suggested }
          : {
              farmId: suggested,
              quantity: line ? storeQuantityText(line.quantity, line.sale_mode, locale) : "",
              locale,
            },
      ];
    }),
  );
}

/** A quantity as the Admin types it: kilograms for a weighed Product. */
export function storeQuantityText(
  quantity: number,
  saleMode: CommerceSaleMode | undefined,
  locale: AdminLocale,
) {
  return saleMode === "weight" ? formatWeightKg(quantity, locale, false) : String(quantity);
}

type FarmSelectionError = "chooseFarm" | "noEligibleFarm" | "farmIneligible" | "farmUnavailable";
type QuantityError = "outOfRange";

/**
 * Checks what the Admin entered against the order. A line may be prepared for fewer or
 * more than ordered, and the Farm must hold the quantity prepared, not the quantity
 * ordered, so a short Farm becomes usable once the line is lowered. Where the order takes
 * `edit_lines`, quantities are saved first, so the saved quantity is what gets prepared.
 */
export function inspectStorePrepareDraft(
  order: StoreOrder,
  draft: StorePrepareDraft,
  locale: AdminLocale,
) {
  const inventory = new Map(
    (order.source_inventory?.lines ?? []).map((line) => [line.line_id.toLowerCase(), line]),
  );
  const selections = new Map<
    string,
    {
      value: string | null;
      line: StoreSourceLine;
      quantity: number | null;
      quantityError?: QuantityError;
      error?: FarmSelectionError;
    }
  >();
  const lines: StorePrepareLine[] = [];
  const active = order.lines.filter((line) => line.quantity > 0);
  const saved = order.allowed_actions.includes("edit_lines");
  for (const orderLine of active) {
    const key = orderLine.id.toLowerCase();
    const source = inventory.get(key);
    const entry = draft.get(key);
    if (!source || !entry) continue;
    const quantity = saved ? orderLine.quantity : parsePrepareQuantity(entry, orderLine, locale);
    const needed = quantity ?? orderLine.quantity;
    const line = {
      ...source,
      farms: source.farms.map((farm) => ({ ...farm, eligible: farm.available_quantity >= needed })),
    };
    const farm = line.farms.find((option) => option.farm_id.toLowerCase() === entry.farmId);
    const error = entry.farmId
      ? !farm
        ? "farmUnavailable"
        : !farm.eligible
          ? "farmIneligible"
          : undefined
      : line.farms.some((option) => option.eligible)
        ? "chooseFarm"
        : "noEligibleFarm";
    const quantityError = quantity === null ? "outOfRange" : undefined;
    selections.set(key, { value: entry.farmId, line, quantity, quantityError, error });
    if (farm && !error && quantity !== null)
      lines.push({ line_id: orderLine.id, quantity, farm_id: farm.farm_id });
  }
  const valid =
    active.length > 0 &&
    active.length <= 100 &&
    lines.length === active.length &&
    selections.size === active.length &&
    draft.size === selections.size;
  return { selections, lines: valid ? lines : null };
}

/**
 * 1 (or a weighed Product's `min`) up to Core's line cap: the Admin may lower or raise a
 * line, never empty it. Stock binds.
 */
export function parsePrepareQuantity(
  entry: { quantity: string; locale: AdminLocale },
  line: Pick<StoreOrder["lines"][number], "sale_mode">,
  locale: AdminLocale,
  min = 1,
) {
  const max = commerceOrderLimit(line.sale_mode);
  if (line.sale_mode !== "weight") return parseStoreQuantity(entry.quantity, 1, max);
  const raw = weightDraftText(entry.quantity, entry.locale, locale);
  return parseCommerceQuantity(raw, { saleMode: "weight", locale, min, max }).value ?? null;
}

export const MAX_STORE_QUANTITY = 999999;

const nonAsciiDigit = /[^0-9]/u;
const maxStoreQuantityDigits = String(MAX_STORE_QUANTITY).length;

export function parseStoreQuantity(raw: string, min: number, max = MAX_STORE_QUANTITY) {
  if (!raw || raw.length > maxStoreQuantityDigits || nonAsciiDigit.test(raw)) return null;
  const quantity = Number(raw);
  return Number.isSafeInteger(quantity) &&
    quantity >= min &&
    quantity <= Math.min(max, MAX_STORE_QUANTITY)
    ? quantity
    : null;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, stableValue(item)]),
  );
}

export class IdempotencyKeyStore {
  private current = new Map<string, { fingerprint: string; key: string }>();

  constructor(private readonly createKey: () => string = () => crypto.randomUUID()) {}

  forPayload(action: StoreOrderAction, payload: unknown) {
    const fingerprint = JSON.stringify(stableValue(payload));
    const existing = this.current.get(action);
    if (existing?.fingerprint === fingerprint) return existing.key;
    const key = this.createKey();
    this.current.set(action, { fingerprint, key });
    return key;
  }

  clear(action: StoreOrderAction) {
    this.current.delete(action);
  }
}

export function formatStoreDeliveryDate(order: Pick<StoreOrder, "delivery_date">) {
  return formatAdminDate(order.delivery_date);
}

export function formatStoreShippingBenefitDate(order: Pick<StoreOrder, "shipping_benefit">) {
  const benefit = order.shipping_benefit;
  return formatAdminDate(benefit?.delivery_date ?? benefit?.delivery_at);
}

/** What a code takes off these goods, by Core's rule: half up, capped, never above the goods. */
export function storeDiscountVnd(coupon: StoreOrder["coupon"], subtotal: bigint) {
  if (!coupon) return 0n;
  const [whole, fraction = ""] = coupon.discount_value.split(".");
  const hundredths = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  let discount = hundredths / 100n;
  if (coupon.discount_type === "percent") {
    discount = (subtotal * hundredths + 5000n) / 10000n;
    const maximum = coupon.maximum_discount_amount;
    if (maximum !== null && discount > BigInt(maximum)) discount = BigInt(maximum);
  }
  return discount < subtotal ? discount : subtotal;
}

/**
 * The totals an order would have once prepared, mirroring Core: quota-covered units are
 * kept and the cash part is reduced first. Core recalculates and has the final word.
 */
export function previewStorePreparedTotals(
  order: Pick<StoreOrder, "lines" | "shipping_fee_vnd" | "coupon">,
  lines: readonly (Pick<StorePrepareLine, "line_id" | "quantity"> | StoreEditLine)[],
) {
  const quantities = new Map(
    lines.flatMap((line) =>
      "line_id" in line ? [[line.line_id.toLowerCase(), line.quantity]] : [],
    ),
  );
  const rows = order.lines.map((line) => {
    const quantity = quantities.get(line.id.toLowerCase()) ?? line.quantity;
    // Core keeps the points of the saved line, which a line added while preparing may have.
    const quota = Math.min(line.quota_quantity, quantity);
    const cash = commerceLineSubtotalVnd(
      line.sale_mode,
      quantity - quota,
      BigInt(line.unit_price_vnd),
    );
    return { line, quantity, cash };
  });
  const subtotal = rows.reduce((total, row) => total + row.cash, 0n);
  const discount = storeDiscountVnd(order.coupon, subtotal);
  return {
    rows,
    subtotal,
    discount,
    total: subtotal - discount + BigInt(order.shipping_fee_vnd),
  };
}
