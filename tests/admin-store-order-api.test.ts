import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createAdminStoreOrder,
  quoteAdminStoreOrder,
  recoverAdminStoreOrder,
  type StoreOrderQuoteInput,
} from "@/lib/admin-store-order-api";

const buyer = "22222222-2222-4222-8222-222222222222";
const product = "11111111-1111-4111-8111-111111111111";
const key = "33333333-3333-4333-8333-333333333333";
const order = "44444444-4444-4444-8444-444444444444";
const confirmation = "a".repeat(64);
const guest = {
  recipient_name: "Người nhận",
  phone_number: "+84901234567",
  province_code: "66",
  ward_code: "22015",
  address: "12 Nguyễn Huệ",
};
const farm = "55555555-5555-4555-8555-555555555555";
const placedAt = "2026-11-25T09:00:00+07:00";
const input = {
  kind: "recorded",
  initial_status: "preparing",
  buyer_user_id: buyer,
  placed_at: placedAt,
  delivery_date: "2026-11-28",
  lines: [{ product_id: product, quantity: 2 }],
  locale: "en",
  include_line_snapshot: true,
} satisfies StoreOrderQuoteInput;
const line = {
  product_id: product,
  name: "Quoted Tomato",
  sku: "TOMATO-CURRENT",
  unit_size: "1.000",
  unit_label: "kg",
  quantity: 2,
  unit_price_vnd: "45000",
  subtotal_vnd: "90000",
  suggested_unit_price_vnd: "45000",
  farm_id: null,
  farms: [{ farm_id: farm, farm_name: "Farm A", available_quantity: 10 }],
  suggested_farm_id: farm,
};
const quote = {
  initial_status: "preparing",
  placed_at: "2026-11-25T09:00:00+07:00",
  delivered_at: null,
  delivery_date: "2026-11-28",
  shipping_address: guest,
  shipping_address_version: "b".repeat(64),
  shipping_discount_reason: null,
  subtotal_vnd: "90000",
  coupon: null,
  discount_amount_vnd: "0",
  shipping_fee_vnd: "30000",
  suggested_shipping_fee_vnd: "30000",
  total_vnd: "120000",
  lines: [line],
  confirmation,
};
const delivered = {
  ...input,
  initial_status: "delivered",
  delivery_date: undefined,
  delivered_at: "2026-11-27T10:30:00+07:00",
  lines: [{ product_id: product, quantity: 2, unit_price_vnd: "40000" }],
  shipping_fee_vnd: "25000",
} satisfies StoreOrderQuoteInput;
const deliveredQuote = {
  ...quote,
  initial_status: "delivered",
  delivered_at: "2026-11-27T10:30:00+07:00",
  delivery_date: "2026-11-27",
  subtotal_vnd: "80000",
  shipping_fee_vnd: "25000",
  total_vnd: "105000",
  lines: [
    {
      ...line,
      unit_price_vnd: "40000",
      subtotal_vnd: "80000",
      farms: [],
      suggested_farm_id: null,
    },
  ],
};
const receipt = { action: "create_store_order", idempotency_key: key, resource_id: order };
const createInput = { ...input, confirmation, idempotency_key: key };

function respond(payload: unknown, status = 200) {
  const fetch = vi.fn().mockImplementation(async () => Response.json(payload, { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe("Admin Store order quote contract", () => {
  it("posts the exact quote body via the same-origin BFF", async () => {
    const fetch = respond({ data: quote });
    const signal = new AbortController().signal;

    await expect(quoteAdminStoreOrder(input, signal)).resolves.toEqual(quote);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, request] = fetch.mock.calls[0];
    expect(url).toBe("/api/backend/admin/store-orders/quote");
    expect(request.method).toBe("POST");
    expect(request.signal).toBe(signal);
    expect(JSON.parse(request.body)).toEqual(input);
    expect(JSON.parse(request.body).include_line_snapshot).toBe(true);
    expect(new Headers(request.headers).get("x-nfv-admin-request")).toBe("1");
  });

  describe("with the buyer's coins", () => {
    const withCoins = { ...input, use_coins: true } satisfies StoreOrderQuoteInput;

    it("asks for them and reads how many the order would use", async () => {
      const fetch = respond({ data: { ...quote, coins_used: "50000" } });
      await expect(quoteAdminStoreOrder(withCoins)).resolves.toMatchObject({
        coins_used: "50000",
        total_vnd: "120000",
      });
      expect(JSON.parse(fetch.mock.calls[0][1].body).use_coins).toBe(true);
    });

    it.each([
      ["no count although asked", {}],
      ["more than the total", { coins_used: "120001" }],
      ["no count beside a total", { coins_used: null }],
      ["a malformed count", { coins_used: 5 }],
    ])("rejects %s", async (_, coins) => {
      respond({ data: { ...quote, ...coins } });
      await expect(quoteAdminStoreOrder(withCoins)).rejects.toThrow("invalid_response");
    });

    it("rejects a count nobody asked for", async () => {
      respond({ data: { ...quote, coins_used: "0" } });
      await expect(quoteAdminStoreOrder(input)).rejects.toThrow("invalid_response");
    });
  });

  describe("with a discount code", () => {
    const coupon = {
      code: "SALE10",
      discount_type: "percent",
      discount_value: "10.00",
      maximum_discount_amount: null,
    };
    const discounted = { ...quote, coupon, discount_amount_vnd: "9000", total_vnd: "111000" };
    const withCode = { ...input, coupon_code: "sale10" } satisfies StoreOrderQuoteInput;

    it("sends the code and keeps the terms and the discounted total", async () => {
      const fetch = respond({ data: discounted });
      await expect(quoteAdminStoreOrder(withCode)).resolves.toMatchObject({
        coupon,
        discount_amount_vnd: "9000",
        total_vnd: "111000",
      });
      expect(JSON.parse(fetch.mock.calls[0][1].body).coupon_code).toBe("sale10");
    });

    it.each([
      ["a total that ignores the discount", { total_vnd: "120000" }],
      ["a discount above the goods", { discount_amount_vnd: "90001", total_vnd: "29999" }],
      ["a different code", { coupon: { ...coupon, code: "OTHER" } }],
      ["no terms for the requested code", { coupon: null }],
    ])("rejects %s", async (_name, change) => {
      respond({ data: { ...discounted, ...change } });
      await expect(quoteAdminStoreOrder(withCode)).rejects.toThrow("invalid_response");
    });

    it.each([
      ["terms nobody asked for", { coupon }],
      ["a discount nobody asked for", { discount_amount_vnd: "1000", total_vnd: "119000" }],
    ])("rejects %s", async (_name, change) => {
      respond({ data: { ...quote, ...change } });
      await expect(quoteAdminStoreOrder(input)).rejects.toThrow("invalid_response");
    });
  });

  it("accepts the same instant written in another UTC offset", async () => {
    respond({ data: { ...quote, placed_at: "2026-11-25T02:00:00+00:00" } });
    await expect(quoteAdminStoreOrder(input)).resolves.toMatchObject({
      placed_at: "2026-11-25T02:00:00+00:00",
    });
  });

  it("verifies a delivered quote with a cash payment and no farms", async () => {
    respond({ data: deliveredQuote });
    await expect(quoteAdminStoreOrder(delivered)).resolves.toEqual(deliveredQuote);
  });

  it("keeps a suggestion request without prices or farms and returns the proposals", async () => {
    const request = { ...input, lines: [{ product_id: product, quantity: 2 }] };
    const suggestion = {
      ...quote,
      lines: [{ ...line, farm_id: null }],
    };
    const fetch = respond({ data: suggestion });
    const result = await quoteAdminStoreOrder(request);
    expect(JSON.parse(fetch.mock.calls[0][1].body).lines).toEqual(request.lines);
    expect(result.lines[0]).toMatchObject({
      unit_price_vnd: "45000",
      suggested_unit_price_vnd: "45000",
      suggested_farm_id: farm,
      farm_id: null,
    });
  });

  it("returns null prices for a discontinued Product until the Admin enters one", async () => {
    const unpriced = {
      ...deliveredQuote,
      subtotal_vnd: null,
      total_vnd: null,
      lines: [
        {
          ...deliveredQuote.lines[0],
          unit_price_vnd: null,
          subtotal_vnd: null,
          suggested_unit_price_vnd: null,
        },
      ],
    };
    respond({ data: unpriced });
    await expect(
      quoteAdminStoreOrder({ ...delivered, lines: [{ product_id: product, quantity: 2 }] }),
    ).resolves.toMatchObject({ subtotal_vnd: null, total_vnd: null });
  });

  it("returns a null total while the shipping fee is unknown", async () => {
    const unknownFee = {
      ...quote,
      shipping_fee_vnd: null,
      suggested_shipping_fee_vnd: null,
      total_vnd: null,
    };
    respond({ data: unknownFee });
    await expect(quoteAdminStoreOrder(input)).resolves.toMatchObject({ total_vnd: null });
  });

  it("requests v2 and verifies a mixed quote with half-up rounding", async () => {
    const request = {
      ...input,
      lines: [
        { product_id: product, quantity: 2, sale_mode: "unit" },
        { product_id: key, quantity: 535, sale_mode: "weight" },
      ],
    } satisfies StoreOrderQuoteInput;
    const unitLine = {
      ...line,
      unit_price_vnd: "25000",
      subtotal_vnd: "50000",
      suggested_unit_price_vnd: "25000",
      sale_mode: "unit",
      price_basis_quantity: 1,
    };
    const weightLine = {
      ...line,
      product_id: key,
      quantity: 535,
      name: "Pork",
      unit_price_vnd: "180500",
      subtotal_vnd: "96568",
      suggested_unit_price_vnd: "180500",
      sale_mode: "weight",
      price_basis_quantity: 1000,
    };
    const data = {
      ...quote,
      subtotal_vnd: "146568",
      total_vnd: "176568",
      lines: [unitLine, weightLine],
    };
    const fetch = respond({ data });
    await expect(quoteAdminStoreOrder(request)).resolves.toEqual(data);
    expect(new Headers(fetch.mock.calls[0][1].headers).get("X-NFV-Commerce-Contract")).toBe("2");
    expect(JSON.parse(fetch.mock.calls[0][1].body).lines).toEqual(request.lines);

    for (const invalid of [
      { ...weightLine, price_basis_quantity: 1 },
      { ...weightLine, sale_mode: "unit" },
      { ...weightLine, subtotal_vnd: "96567" },
    ]) {
      respond({ data: { ...data, lines: [unitLine, invalid] } });
      await expect(quoteAdminStoreOrder(request)).rejects.toThrow("invalid_response");
    }
  });

  it("retains the exact maximum amount the Admin typed", async () => {
    const request = {
      ...delivered,
      shipping_fee_vnd: "0001",
      lines: [{ product_id: product, quantity: 1, unit_price_vnd: "9007199254740990" }],
    } satisfies StoreOrderQuoteInput;
    const maximum = {
      ...deliveredQuote,
      subtotal_vnd: "9007199254740990",
      shipping_fee_vnd: "1",
      total_vnd: "9007199254740991",
      lines: [
        {
          ...deliveredQuote.lines[0],
          quantity: 1,
          unit_price_vnd: "9007199254740990",
          subtotal_vnd: "9007199254740990",
        },
      ],
    };
    respond({ data: maximum });
    await expect(quoteAdminStoreOrder(request)).resolves.toEqual(maximum);

    respond({ data: { ...maximum, shipping_fee_vnd: "0", total_vnd: "9007199254740990" } });
    await expect(quoteAdminStoreOrder(request)).rejects.toThrow("invalid_response");
  });

  it.each([
    { delivery_date: "2026-11-29" },
    { initial_status: "delivered" },
    { placed_at: "2026-11-25T10:00:00+07:00" },
    { delivered_at: "2026-11-27T10:30:00+07:00" },
    { confirmation: "unsigned" },
    { shipping_address_version: null },
    { shipping_address: { ...guest, address: "" } },
    { shipping_address: { ...guest, access_token: "unexpected" } },
    { shipping_discount_reason: "csa_companion_delivery" },
    { guest_access_token: "unexpected" },
    { total_vnd: "-120000" },
    { total_vnd: "9007199254740992" },
    { total_vnd: null },
    { subtotal_vnd: "91000", total_vnd: "121000" },
    { shipping_fee_vnd: 30000 },
    { shipping_fee_vnd: "1", total_vnd: "90001" },
    { lines: [] },
    { lines: [line, line] },
    { lines: [{ ...line, product_id: buyer }] },
    { lines: [{ ...line, quantity: 1 }] },
    { lines: [{ ...line, unit_price_vnd: "1", subtotal_vnd: "2" }] },
    { lines: [{ ...line, unit_price_vnd: null, subtotal_vnd: null }] },
    { lines: [{ ...line, farm_id: farm }] },
    { lines: [{ ...line, suggested_farm_id: buyer }] },
    { lines: [{ ...line, available_quantity: 10 }] },
    { lines: [{ ...line, farms: [{ ...line.farms[0], farm_name: "" }] }] },
  ])("rejects a malformed or mismatched successful quote response %j", async (overrides) => {
    respond({ data: { ...quote, ...overrides } });

    await expect(quoteAdminStoreOrder(input)).rejects.toThrow("invalid_response");
  });

  it("rejects farms on a delivered quote and a requested farm the quote did not keep", async () => {
    respond({
      data: { ...deliveredQuote, lines: [{ ...deliveredQuote.lines[0], farms: line.farms }] },
    });
    await expect(quoteAdminStoreOrder(delivered)).rejects.toThrow("invalid_response");

    const request = {
      ...input,
      lines: [{ product_id: product, quantity: 2, unit_price_vnd: "45000", farm_id: farm }],
    };
    respond({ data: quote });
    await expect(quoteAdminStoreOrder(request)).rejects.toThrow("invalid_response");
  });
});

describe("Admin Store order CSA points", () => {
  const withPoints = { ...input, lines: [{ ...input.lines[0], use_quota: true }] };
  const quoted = {
    ...quote,
    subtotal_vnd: "45000",
    total_vnd: "75000",
    lines: [
      {
        ...line,
        quota_eligible: true,
        quota_quantity: 1,
        quota_units: 2,
        subtotal_vnd: "45000",
      },
    ],
  };

  it("accepts a line charged only for the units left to pay", async () => {
    respond({ data: quoted });
    await expect(quoteAdminStoreOrder(withPoints)).resolves.toEqual(quoted);
  });

  it.each([
    { quota_quantity: 3 },
    { quota_quantity: 0 },
    { quota_units: -2 },
    { quota_eligible: "yes" },
  ])("rejects inconsistent points: %o", async (change) => {
    respond({ data: { ...quoted, lines: [{ ...quoted.lines[0], ...change }] } });
    await expect(quoteAdminStoreOrder(withPoints)).rejects.toThrow();
  });
});

describe("Admin Store order creation receipt", () => {
  it.each([201, 200])(
    "posts the confirmed input and uses a verified receipt for HTTP %s",
    async (status) => {
      const fetch = respond(
        {
          data: { id: order, lines: "unreadable" },
          meta: { action_receipt: receipt, idempotent_replay: status === 200 },
        },
        status,
      );

      await expect(createAdminStoreOrder(createInput)).resolves.toEqual({ id: order });
      expect(fetch).toHaveBeenCalledOnce();
      const [url, request] = fetch.mock.calls[0];
      expect(url).toBe("/api/backend/admin/store-orders");
      expect(request.method).toBe("POST");
      expect(JSON.parse(request.body)).toEqual(createInput);
    },
  );

  it("recovers the receipt by UUID even if the order projection is missing", async () => {
    const fetch = respond({ meta: { action_receipt: receipt, idempotent_replay: true } });
    const signal = new AbortController().signal;

    await expect(recoverAdminStoreOrder(key, signal)).resolves.toEqual({ id: order });
    expect(fetch).toHaveBeenCalledWith(
      `/api/backend/admin/store-orders?creation_key=${key}`,
      expect.objectContaining({ signal }),
    );
    expect(fetch.mock.calls[0][1].method).toBeUndefined();
  });

  it.each([
    { data: { id: order } },
    { meta: { action_receipt: { ...receipt, action: "create_product" } } },
    { meta: { action_receipt: { ...receipt, idempotency_key: buyer } } },
    { meta: { action_receipt: { ...receipt, resource_id: "bad" } } },
    { data: { id: buyer }, meta: { action_receipt: receipt } },
  ])("rejects an unverified receipt or a different usable projection ID %j", async (payload) => {
    respond(payload);

    await expect(createAdminStoreOrder(createInput)).rejects.toThrow("invalid_response");
    await expect(recoverAdminStoreOrder(key)).rejects.toThrow("invalid_response");
  });

  it("preserves receipt lookup failures and does not submit another mutation", async () => {
    const fetch = respond({ errors: [{ code: "create_receipt_not_found" }] }, 404);

    await expect(recoverAdminStoreOrder(key)).rejects.toMatchObject({
      message: "create_receipt_not_found",
      status: 404,
    });
    expect(fetch).toHaveBeenCalledOnce();
  });
});

it("rejects a guest quote whose structured address belongs to a different draft", async () => {
  const request = { ...input, buyer_user_id: undefined, guest };
  respond({
    data: {
      ...quote,
      shipping_address: { ...guest, address: "Another address" },
      shipping_address_version: null,
    },
  });
  await expect(quoteAdminStoreOrder(request)).rejects.toThrow("invalid_response");
});
