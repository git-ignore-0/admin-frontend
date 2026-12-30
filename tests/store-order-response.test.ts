import { afterEach, expect, it, vi } from "vitest";
import { api, apiEnvelope } from "@/lib/client-api";
import { getStoreOrder, getStoreOrderShareToken, mutateStoreOrder } from "@/lib/store-orders";
import {
  adminDeliveredStoreOrderFixture,
  discountedOrderFields,
  sourceLineFixture,
  storeOrderFixture,
} from "./store-orders-fixture";

vi.mock("@/lib/client-api", () => ({ api: vi.fn(), apiEnvelope: vi.fn() }));

const order = storeOrderFixture({ id: "01234567-abcd-4abc-8abc-0123456789ab" });
const other = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const cancelPayload = {
  idempotency_key: "00000000-0000-4000-8000-000000000001",
  reason: "Hết hàng",
};

function cancelResponse(data: unknown) {
  return {
    data,
    meta: {
      action_receipt: {
        order_id: order.id,
        action: "cancel",
        idempotency_key: cancelPayload.idempotency_key,
      },
    },
  };
}

afterEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(apiEnvelope).mockReset();
});

it("rejects v2 order lines without a sale mode and still recognizes the write receipt", async () => {
  vi.mocked(api).mockResolvedValueOnce({
    ...order,
    lines: order.lines.map((line) => ({
      ...line,
      sale_mode: undefined,
      price_basis_quantity: undefined,
    })),
    source_inventory: {
      ...order.source_inventory,
      lines: order.source_inventory?.lines.map((line) => ({
        ...line,
        sale_mode: undefined,
      })),
    },
  });
  await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
  const legacy = {
    ...order,
    lines: order.lines.map((line) => ({
      ...line,
      sale_mode: undefined,
      price_basis_quantity: undefined,
    })),
  };
  vi.mocked(apiEnvelope).mockResolvedValueOnce(cancelResponse(legacy));
  await expect(mutateStoreOrder(order.id, "cancel", cancelPayload)).resolves.toBeNull();
});

it("accepts a line prepared above the ordered quantity", async () => {
  const data = {
    ...order,
    lines: [
      {
        ...order.lines[0],
        quantity: 4,
        cash_quantity: 4,
        cash_subtotal_vnd: "120000",
      },
    ],
    subtotal_vnd: "120000",
    total_vnd: "135000",
    amount_due_vnd: "135000",
    source_inventory: {
      ...order.source_inventory!,
      lines: order.source_inventory!.lines.map((line) => ({ ...line, required_quantity: 4 })),
    },
  };
  vi.mocked(api).mockResolvedValueOnce(data);
  await expect(getStoreOrder(order.id)).resolves.toBe(data);
});

it("accepts a line removed and a line added while preparing", async () => {
  const [line] = order.lines;
  const data = storeOrderFixture({
    id: order.id,
    status: "preparing",
    lines: [
      { ...line, quantity: 0, cash_quantity: 0, cash_subtotal_vnd: "0" },
      {
        ...line,
        id: other,
        product_id: "44444444-4444-4444-8444-444444444444",
        ordered_quantity: 0,
        ordered_cash_quantity: 0,
        ordered_cash_subtotal_vnd: "0",
      },
    ],
  });
  expect(data.source_inventory?.lines.map((row) => row.line_id)).toEqual([other]);
  vi.mocked(api).mockResolvedValueOnce(data);
  await expect(getStoreOrder(order.id)).resolves.toBe(data);
});

it("accepts partial invoice translations on a detail response", async () => {
  const data = {
    ...order,
    lines: [{ ...order.lines[0], names: { vi: "Rau muống" }, unit_labels: {} }],
  };
  vi.mocked(api).mockResolvedValueOnce(data);
  await expect(getStoreOrder(order.id)).resolves.toBe(data);
});

it("normalizes the requested order UUID and verifies the response against it", async () => {
  vi.mocked(api).mockResolvedValueOnce({ ...order, id: order.id.toUpperCase() });
  expect((await getStoreOrder(order.id.toUpperCase())).id.toLowerCase()).toBe(order.id);
  expect(vi.mocked(api).mock.calls[0][0]).toBe(`admin/store-orders/${order.id}`);
  vi.mocked(api).mockResolvedValueOnce({ ...order, id: other });
  await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
});

it.each([
  ["order identity", { id: other }],
  ["server clock", { server_time: "invalid" }],
  ["payment state", { payment_status: "invalid" }],
  ["customer address", { shipping_address: { ...order.shipping_address, address: null } }],
  ["line", { lines: [{ ...order.lines[0], quantity: "3" }] }],
  ["product translation", { lines: [{ ...order.lines[0], names: { vi: {} } }] }],
  ["unknown invoice locale", { lines: [{ ...order.lines[0], names: { fr: "Tomate" } }] }],
  ["null invoice names", { lines: [{ ...order.lines[0], names: null }] }],
  ["unit translation", { lines: [{ ...order.lines[0], unit_labels: { en: 123 } }] }],
  ["unit label array", { lines: [{ ...order.lines[0], unit_labels: [] }] }],
  ["allocation", { allocations: [{ id: "bad" }] }],
  ["suggestion", { allocation_suggestion: [{ line_id: other, batch_id: other, quantity: 1 }] }],
  ["inventory", { source_inventory: { ...order.source_inventory, candidates: [null] } }],
  ["omitted admin inventory", { source_inventory: undefined }],
  ["source", { source: "web" }],
  ["creation actor", { creation: { actor_id: "bad" } }],
  ["missing creation actor", { creation: {} }],
  ["CSA", { csa: { round: {}, selection: {} } }],
])(
  "rejects an invalid %s while recognizing a separately valid write receipt",
  async (_, corrupt) => {
    const data = { ...order, ...corrupt };
    vi.mocked(api).mockResolvedValue(data);
    vi.mocked(apiEnvelope).mockResolvedValue(cancelResponse(data));
    await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
    await expect(mutateStoreOrder(order.id, "cancel", cancelPayload)).resolves.toBeNull();
  },
);

it.each([
  ["placement date", { placed_at: undefined }],
  ["payment method", { payment_method: "card" }],
  ["missing payment method", { payment_method: undefined }],
  ["source", { source: "robot" }],
])("rejects an order with an invalid %s", async (_, override) => {
  const projection = { ...adminDeliveredStoreOrderFixture({ id: order.id }), ...override };
  vi.mocked(api).mockResolvedValueOnce(projection);
  await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
});

it("accepts an Admin-created delivered order before its payment is recorded", async () => {
  const delivered = adminDeliveredStoreOrderFixture({ id: order.id });
  vi.mocked(api).mockResolvedValueOnce(delivered);
  await expect(getStoreOrder(order.id)).resolves.toMatchObject({
    source: "admin",
    status: "delivered",
    payment_method: null,
  });
});

it("does not recognize a write with the wrong receipt key", async () => {
  const response = cancelResponse(order);
  response.meta.action_receipt.idempotency_key = other;
  vi.mocked(apiEnvelope).mockResolvedValue(response);
  await expect(mutateStoreOrder(order.id, "cancel", cancelPayload)).rejects.toThrow(
    "invalid_response",
  );
});

it.each([1] as const)("accepts a detail and its valid mutation response", async () => {
  const row = { ...order };
  const cancelled = { ...row, status: "cancelled", cancelled_at: "2026-10-31T10:01:00Z" };
  vi.mocked(api).mockResolvedValue(row);
  vi.mocked(apiEnvelope).mockResolvedValue(cancelResponse(cancelled));
  expect(await getStoreOrder(row.id)).toBe(row);
  expect(await mutateStoreOrder(row.id, "cancel", cancelPayload)).toBe(cancelled);
});

const farmId = "00000000-0000-4000-8000-000000000037";
const farm = { farm_id: farmId, farm_name: "Farm A", available_quantity: 3, eligible: true };
const source = sourceLineFixture(order.lines[0], [farm], farmId, other);

it.each([
  ["missing", undefined],
  ["non-array", {}],
  ["missing line", []],
  ["duplicate line", [source, source]],
  ["foreign line", [{ ...source, line_id: other }]],
  ["invalid line UUID", [{ ...source, line_id: "bad" }]],
  ["mismatched product", [{ ...source, product_id: other }]],
  ["mismatched quantity", [{ ...source, required_quantity: 2 }]],
  ["unsafe quantity", [{ ...source, required_quantity: Number.MAX_SAFE_INTEGER + 1 }]],
  ["invalid assignment", [{ ...source, assigned_farm_id: 1 }]],
  ["invalid suggestion", [{ ...source, suggested_farm_id: "bad" }]],
  ["missing suggested farm", [{ ...source, suggested_farm_id: other }]],
  ["non-array farms", [{ ...source, farms: null }]],
  ["duplicate farm", [{ ...source, farms: [farm, farm] }]],
  ["invalid farm UUID", [{ ...source, farms: [{ ...farm, farm_id: 1 }] }]],
  ["invalid farm name", [{ ...source, farms: [{ ...farm, farm_name: 42 }] }]],
  ["invalid capability", [{ ...source, farms: [{ ...farm, eligible: "true" }] }]],
  ["invalid capacity", [{ ...source, farms: [{ ...farm, available_quantity: -1 }] }]],
  ["fractional capacity", [{ ...source, farms: [{ ...farm, available_quantity: 3.5 }] }]],
  [
    "unsafe capacity",
    [{ ...source, farms: [{ ...farm, available_quantity: Number.MAX_SAFE_INTEGER + 1 }] }],
  ],
  ["eligible without capacity", [{ ...source, farms: [{ ...farm, available_quantity: 2 }] }]],
  ["ineligible suggestion", [{ ...source, farms: [{ ...farm, eligible: false }] }]],
])("rejects new inventory with %s and still recognizes a valid receipt", async (_, lines) => {
  const data = { ...order, source_inventory: { ...order.source_inventory, lines } };
  vi.mocked(api).mockResolvedValueOnce(data);
  vi.mocked(apiEnvelope).mockResolvedValueOnce(cancelResponse(data));
  await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
  await expect(mutateStoreOrder(order.id, "cancel", cancelPayload)).resolves.toBeNull();
});

it.each([3_000_000_000, Number.MAX_SAFE_INTEGER])(
  "accepts a consistent Farm projection with aggregate stock %i",
  async (available_quantity) => {
    const [line] = order.lines;
    const data = {
      ...order,
      source_inventory: {
        ...order.source_inventory,
        lines: [{ ...source, farms: [{ ...farm, available_quantity }] }],
        product_reservations: [
          {
            product_id: line.product_id,
            reserved_quantity: available_quantity,
            this_order_quantity: line.quantity,
            other_orders_quantity: available_quantity - line.quantity,
          },
        ],
      },
    };
    vi.mocked(api).mockResolvedValueOnce(data);
    await expect(getStoreOrder(order.id)).resolves.toBe(data);
  },
);

it("accepts an assigned Farm absent from the options, same-name Farms, and empty options", async () => {
  const second = { ...order.lines[0], id: "00000000-0000-4000-8000-000000000038" };
  const data = {
    ...order,
    lines: [...order.lines, second],
    source_inventory: {
      ...order.source_inventory,
      lines: [
        { ...source, farms: [farm, { ...farm, farm_id: second.id, eligible: false }] },
        sourceLineFixture(second),
      ],
    },
  };
  vi.mocked(api).mockResolvedValueOnce(data);
  await expect(getStoreOrder(order.id)).resolves.toBe(data);
  vi.mocked(api).mockResolvedValueOnce({ ...data, lines: [data.lines[0], data.lines[0]] });
  await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
});

it("requests a Share token for the normalized order and preserves request guards", async () => {
  const token = "a8".repeat(32);
  const { signal } = new AbortController();
  const options = { shouldRedirectToLogin: () => false };
  vi.mocked(api).mockResolvedValueOnce({ share_token: token });

  await expect(getStoreOrderShareToken(order.id.toUpperCase(), signal, options)).resolves.toBe(
    token,
  );
  expect(api).toHaveBeenCalledExactlyOnceWith(
    `admin/store-orders/${order.id}/share`,
    { method: "POST", body: "{}", signal },
    options,
  );
});

it("rejects an invalid Share order UUID before issuing a request", async () => {
  await expect(getStoreOrderShareToken("not-a-uuid")).rejects.toThrow("invalid_response");
  expect(api).not.toHaveBeenCalled();
});

it.each([
  null,
  {},
  { share_token: 123 },
  { share_token: "a".repeat(63) },
  {
    share_token: "A".repeat(64),
  },
  { share_token: "g".repeat(64) },
  { share_token: "a".repeat(63) + "\n" },
  { share_token: "a".repeat(64) + "\n" },
])("rejects malformed Share response %#", async (data) => {
  vi.mocked(api).mockResolvedValueOnce(data);
  await expect(getStoreOrderShareToken(order.id)).rejects.toThrow("invalid_response");
});

it("passes Share HTTP errors through the existing client contract", async () => {
  const error = Object.assign(new Error("forbidden"), { status: 403 });
  vi.mocked(api).mockRejectedValueOnce(error);
  await expect(getStoreOrderShareToken(order.id)).rejects.toBe(error);
});

it("accepts a payment QR only while the payment is unconfirmed and matches the order total", async () => {
  const total = Number(order.total_vnd);
  const qr = {
    bank_bin: "970436",
    bank_name: "Vietcombank",
    account_number: "123456789",
    account_name: "NATURAL FARMING VIETNAM",
    amount_vnd: total,
    transfer_content: "SO261209AB12CD34",
    qr_payload: {
      acqId: "970436",
      accountNo: "123456789",
      accountName: "NATURAL FARMING VIETNAM",
      amount: total,
      addInfo: "SO261209AB12CD34",
    },
  };
  vi.mocked(api).mockResolvedValueOnce({ ...order, payment_qr: qr });
  await expect(getStoreOrder(order.id)).resolves.toMatchObject({ payment_qr: qr });

  for (const bad of [
    { ...order, payment_status: "received", payment_qr: qr },
    { ...order, payment_qr: { ...qr, amount_vnd: total + 1 } },
    { ...order, payment_qr: { ...qr, qr_payload: { ...qr.qr_payload, addInfo: "OTHER" } } },
    { ...order, payment_qr: { ...qr, bank_name: "" } },
  ]) {
    vi.mocked(api).mockResolvedValueOnce(bad);
    await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
  }
});

it("accepts an order discounted by a code", async () => {
  vi.mocked(api).mockResolvedValueOnce({ ...order, ...discountedOrderFields });
  await expect(getStoreOrder(order.id)).resolves.toMatchObject({ discount_amount_vnd: "9000" });
});

it.each([
  { coupon: null },
  { total_vnd: "105000" },
  { ordered_total_vnd: "105000" },
  { discount_amount_vnd: "90001", total_vnd: "14999" },
  { ordered_discount_amount_vnd: "90001", ordered_total_vnd: "14999" },
  { discount_amount_vnd: undefined },
  { ordered_discount_amount_vnd: 9000 },
  { coupon: undefined },
  { coupon: { ...discountedOrderFields.coupon, discount_type: "other" } },
  { coupon: { ...discountedOrderFields.coupon, discount_value: "ten" } },
])("rejects a malformed discount %o", async (bad) => {
  vi.mocked(api).mockResolvedValueOnce({ ...order, ...discountedOrderFields, ...bad });
  await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
});

it("reads coins only when they add up with the money due", async () => {
  const paid = { ...order, payment_status: "received", payment_method: "coins" };
  const covered = { coins_used: order.total_vnd, amount_due_vnd: "0" };
  vi.mocked(api).mockResolvedValueOnce({ ...paid, ...covered });
  await expect(getStoreOrder(order.id)).resolves.toMatchObject({ payment_method: "coins" });

  for (const bad of [
    { coins_used: "1" },
    { coins_used: "-1", amount_due_vnd: (BigInt(order.total_vnd) + 1n).toString() },
    { coins_used: undefined },
    { amount_due_vnd: undefined },
  ]) {
    vi.mocked(api).mockResolvedValueOnce({ ...order, ...bad });
    await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
  }
});

it("matches the payment QR against the money due, not the total", async () => {
  const qr = (amount: number) => ({
    bank_bin: "970436",
    bank_name: "Vietcombank",
    account_number: "123456789",
    account_name: "NATURAL FARMING VIETNAM",
    amount_vnd: amount,
    transfer_content: "SO261209AB12CD34",
    qr_payload: {
      acqId: "970436",
      accountNo: "123456789",
      accountName: "NATURAL FARMING VIETNAM",
      amount,
      addInfo: "SO261209AB12CD34",
    },
  });
  const total = Number(order.total_vnd);
  const part = { ...order, coins_used: "1000", amount_due_vnd: String(total - 1000) };
  vi.mocked(api).mockResolvedValueOnce({ ...part, payment_qr: qr(total - 1000) });
  await expect(getStoreOrder(order.id)).resolves.toMatchObject({ coins_used: "1000" });
  vi.mocked(api).mockResolvedValueOnce({ ...part, payment_qr: qr(total) });
  await expect(getStoreOrder(order.id)).rejects.toThrow("invalid_response");
});
