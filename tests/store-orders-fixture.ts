import { vi } from "vitest";

import type { api as clientApi } from "@/lib/client-api";
import type { StoreOrder, StoreSourceFarm } from "@/lib/types";

export function sourceLineFixture(
  line: StoreOrder["lines"][number],
  farms: StoreSourceFarm[] = [],
  suggested: string | null = null,
  assigned: string | null = suggested,
) {
  return {
    line_id: line.id,
    product_id: line.product_id,
    required_quantity: line.quantity,
    ...(line.sale_mode && { sale_mode: line.sale_mode }),
    assigned_farm_id: assigned,
    suggested_farm_id: suggested,
    farms,
  };
}

export function adminDeliveredStoreOrderFixture(overrides: Partial<StoreOrder> = {}): StoreOrder {
  const order = storeOrderFixture({
    status: "delivered",
    payment_status: "unconfirmed",
    source: "admin",
    creation: { actor_id: null },
    placed_at: "2026-10-27T09:00:00Z",
    confirmed_at: "2026-10-27T09:00:00Z",
    delivered_at: "2026-10-29T09:00:00Z",
    delivery_date: "2026-10-29",
    ...overrides,
  });
  return {
    ...order,
    source_inventory: {
      refresh_required_before_prepare: false,
      lines: order.lines.filter((line) => line.quantity > 0).map((line) => sourceLineFixture(line)),
      product_reservations: [],
      candidates: [],
    },
  };
}

// UI fixtures queue explicit snapshots/errors on one transport spy. POSTs wrap
// that snapshot with the successful receipt for the submitted test intent.
export function createStoreOrderApiMock() {
  const api = vi.fn<(...args: Parameters<typeof clientApi>) => Promise<unknown>>();
  const apiEnvelope = async (...args: Parameters<typeof clientApi>) => {
    const [path, init] = args;
    // A preview is not a write: the queued snapshot is its whole envelope.
    if (path.endsWith("/edit-lines/preview")) return api(...args);
    // Core previews a return as plain data; tests queue the data itself.
    if (path.endsWith("/return/preview")) return { data: await api(...args) };
    const match = /^admin\/store-orders\/([^/]+)\/(return\/[^/]+|[^/]+)$/.exec(path);
    if (!match || init?.method !== "POST") throw new Error(`Unexpected request: ${path}`);
    const [, order_id, action] = match;
    const { idempotency_key } = JSON.parse(String(init.body));
    return {
      data: await api(...args),
      meta: {
        action_receipt: {
          order_id,
          action:
            action === "delivery-date"
              ? "change_delivery_date"
              : action.startsWith("return/")
                ? `${action.slice("return/".length)}_return`
                : action.replaceAll("-", "_"),
          idempotency_key,
        },
      },
    };
  };
  return { api, apiEnvelope };
}

export function storeOrderFixture(overrides: Partial<StoreOrder> = {}): StoreOrder {
  const item: StoreOrder = {
    id: "11111111-1111-4111-8111-111111111111",
    reference_code: "NFV-STORE-001",
    status: "pending_review",
    payment_status: "unconfirmed",
    locale: "vi",
    lines: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        product_id: "33333333-3333-4333-8333-333333333333",
        sale_mode: "unit",
        price_basis_quantity: 1,
        sku: "RAU-01",
        name: "Rau muống",
        unit_size: "0.5",
        unit_label: "kg",
        unit_price_vnd: "30000",
        quantity: 3,
        quota_group_id: null,
        quota_cost: null,
        quota_quantity: 0,
        quota_units: 0,
        cash_quantity: 3,
        cash_subtotal_vnd: "90000",
        ordered_quantity: 3,
        ordered_quota_quantity: 0,
        ordered_cash_quantity: 3,
        ordered_cash_subtotal_vnd: "90000",
      },
    ],
    shipping_address: {
      recipient_name: "Nguyễn An",
      phone_number: "+84901234567",
      province_code: "79",
      ward_code: "26734",
      address: "1 Đường Vườn",
    },
    subtotal_vnd: "90000",
    ordered_subtotal_vnd: "90000",
    shipping_fee_vnd: "15000",
    shipping_discount_reason: null,
    total_vnd: "105000",
    ordered_total_vnd: "105000",
    coins_used: "0",
    amount_due_vnd: "105000",
    coupon: null,
    discount_amount_vnd: "0",
    ordered_discount_amount_vnd: "0",
    server_time: "2026-10-31T10:00:00Z",
    is_overdue: false,
    confirmed_at: null,
    confirmed_by: null,
    prepared_at: null,
    prepared_by: null,
    shipping_at: null,
    shipping_by: null,
    payment_received_at: null,
    payment_received_by: null,
    delivered_at: null,
    delivered_by: null,
    cancelled_at: null,
    cancelled_by: null,
    cancellation_reason: null,
    reconciliation_note: "",
    placed_at: "2026-10-31T09:55:00Z",
    payment_method: null,
    source: "customer",
    allowed_actions: [],
    created_at: "2026-10-31T09:55:00Z",
    updated_at: "2026-10-31T10:00:00Z",
    allocation_suggestion: [],
    source_inventory: {
      refresh_required_before_prepare: true,
      lines: [],
      product_reservations: [],
      candidates: [],
    },
    allocations: [],
    ...overrides,
  };
  if (!Object.hasOwn(overrides, "amount_due_vnd"))
    item.amount_due_vnd = (BigInt(item.total_vnd) - BigInt(item.coins_used)).toString();
  if (!Object.hasOwn(overrides, "allowed_actions")) item.allowed_actions = allowedActions(item);
  if (item.source_inventory && !Object.hasOwn(overrides, "source_inventory"))
    // Core lists only the lines still to prepare, not those removed while preparing.
    item.source_inventory.lines = item.lines
      .filter((line) => line.quantity > 0)
      .map((line) => {
        const farmId = "77777777-7777-4777-8777-777777777777";
        const eligible = item.status === "preparing";
        return sourceLineFixture(
          line,
          [
            {
              farm_id: farmId,
              farm_name: "Trang trại A",
              available_quantity: line.quantity,
              eligible,
            },
          ],
          eligible ? farmId : null,
        );
      });
  return item;
}

// Mirrors the action table of Core so fixtures list what the order could do next.
const actionStatuses: Record<string, StoreOrder["status"][]> = {
  confirm: ["pending_review"],
  prepare: ["preparing"],
  start_delivery: ["pending_delivery"],
  deliver: ["shipping"],
  record_payment: ["delivered"],
  cancel: ["pending_review", "preparing", "pending_delivery", "shipping"],
  change_delivery_date: ["pending_review", "preparing", "pending_delivery"],
};

function allowedActions(order: StoreOrder) {
  return Object.entries(actionStatuses)
    .filter(([action, statuses]) => {
      if (!statuses.includes(order.status)) return false;
      if (action === "change_delivery_date") return order.source !== "csa_round";
      if (action === "confirm" && order.csa)
        return ["locked", "confirmed"].includes(order.csa.selection.state);
      return true;
    })
    .map(([action]) => action)
    .concat(order.source === "admin" ? ["delete"] : []);
}

/** The fixture's 105.000đ, part of it paid in coins. */
export const coinOrderFields = { coins_used: "25000", amount_due_vnd: "80000" };

/** 10% off the fixture's 90.000đ of goods, ordered and not yet changed. */
export const discountedOrderFields = {
  coupon: {
    code: "SALE10",
    discount_type: "percent" as const,
    discount_value: "10.00",
    maximum_discount_amount: null,
  },
  discount_amount_vnd: "9000",
  ordered_discount_amount_vnd: "9000",
  total_vnd: "96000",
  amount_due_vnd: "96000",
  ordered_total_vnd: "96000",
};
