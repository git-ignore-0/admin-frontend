import { describe, expect, it } from "vitest";

import {
  blankStoreOrderDraft,
  blankStoreOrderGuest,
  changeStoreOrderBuyer,
  changeStoreOrderStatus,
  defaultStoreOrderPlacedAt,
  giveStoreOrderAccount,
  storeOrderDeliveryMinimum,
  storeOrderFeeAreaKey,
  storeOrderTakesCoupon,
  validateStoreOrderDraft,
  type StoreOrderDraft,
} from "@/lib/store-order-draft";

const product = {
  id: "11111111-1111-4111-8111-111111111111",
  status: "active" as const,
  retail_price_vnd: "45000",
};
const discontinued = {
  ...product,
  id: "44444444-4444-4444-8444-444444444444",
  status: "discontinued" as const,
};
const userId = "22222222-2222-4222-8222-222222222222";
const farmId = "33333333-3333-4333-8333-333333333333";
const guest = {
  recipient_name: "  Nguyễn An  ",
  phone_number: "0901234567",
  province_code: "66",
  ward_code: "22015",
  address: " 12 Nguyễn Huệ ",
};
// 2027-01-01 00:00 in Vietnam.
const now = new Date("2026-12-31T17:00:00Z");
const line = { product, quantity: "2", unitPrice: "34000", farmId };

function draft(overrides: Partial<StoreOrderDraft> = {}): StoreOrderDraft {
  return {
    ...blankStoreOrderDraft(now),
    deliveryDate: "01/01/2027",
    buyerType: "guest",
    guest,
    shippingFee: "7000",
    lines: [line],
    ...overrides,
  };
}

describe("default order date", () => {
  it("is today at 09:00 Vietnam time, or the current minute while that is still ahead", () => {
    expect(defaultStoreOrderPlacedAt(new Date("2027-01-01T03:00:00Z"))).toEqual({
      date: "01/01/2027",
      time: "09:00",
    });
    expect(defaultStoreOrderPlacedAt(new Date("2027-01-01T01:59:00Z"))).toEqual({
      date: "01/01/2027",
      time: "08:59",
    });
    expect(defaultStoreOrderPlacedAt(now)).toEqual({ date: "01/01/2027", time: "00:00" });
  });

  it("starts as an awaiting-delivery order with the default date for both order and delivery", () => {
    expect(blankStoreOrderDraft(now)).toMatchObject({
      status: "preparing",
      placedAt: { date: "01/01/2027", time: "00:00" },
      deliveredAt: { date: "01/01/2027", time: "00:00" },
      adminNote: "",
      customerNote: "",
    });
  });
});

describe("delivery date of a waiting order", () => {
  it("is never before today or before the day the order was placed", () => {
    expect(storeOrderDeliveryMinimum(draft({ status: "preparing" }), now)).toBe("2027-01-01");
    const past = draft({
      status: "preparing",
      placedAt: { date: "25/12/2026", time: "09:00" },
    });
    expect(storeOrderDeliveryMinimum(past, now)).toBe("2027-01-01");
    for (const [deliveryDate, accepted] of [
      ["31/12/2026", false],
      ["01/01/2027", true],
      ["15/03/2027", true],
      ["31/02/2027", false],
    ] as const) {
      const result = validateStoreOrderDraft(past, "vi", now);
      expect(result.errors.deliveryDate).toBeUndefined();
      expect(validateStoreOrderDraft({ ...past, deliveryDate }, "vi", now).input !== null).toBe(
        accepted,
      );
    }
  });
});

describe("recorded order input", () => {
  it("sends one buyer, the Farm and the typed prices of an awaiting-delivery order", () => {
    const result = validateStoreOrderDraft(draft({ adminNote: " Khách quen " }), "vi", now);
    expect(result.input).toEqual({
      kind: "recorded",
      initial_status: "preparing",
      placed_at: "2026-12-31T17:00:00.000Z",
      delivery_date: "2027-01-01",
      admin_note: "Khách quen",
      shipping_fee_vnd: "7000",
      locale: "vi",
      include_line_snapshot: true,
      guest: {
        ...guest,
        recipient_name: "Nguyễn An",
        phone_number: "+84901234567",
        address: "12 Nguyễn Huệ",
      },
      lines: [{ product_id: product.id, quantity: 2, unit_price_vnd: "34000", farm_id: farmId }],
    });
    expect(result.total).toBe(75000n);
  });

  it("sends the delivered time, but no Farm or delivery date, when delivered", () => {
    const delivered = validateStoreOrderDraft(
      draft({
        status: "delivered",
        buyerType: "user",
        userId,
        placedAt: { date: "30/12/2026", time: "09:00" },
        deliveredAt: { date: "31/12/2026", time: "10:30" },
      }),
      "en",
      now,
    );
    expect(delivered.input).toEqual({
      kind: "recorded",
      initial_status: "delivered",
      placed_at: "2026-12-30T02:00:00.000Z",
      delivered_at: "2026-12-31T03:30:00.000Z",
      shipping_fee_vnd: "7000",
      locale: "en",
      include_line_snapshot: true,
      buyer_user_id: userId,
      lines: [{ product_id: product.id, quantity: 2, unit_price_vnd: "34000" }],
    });
  });

  it("asks for Farms with only the Products and quantities", () => {
    const result = validateStoreOrderDraft(
      draft({
        userId: null,
        deliveryDate: "",
        shippingFee: "",
        lines: [{ product, quantity: "2", unitPrice: "", farmId: "" }],
      }),
      "vi",
      now,
    );
    expect(result.input).toBeNull();
    expect(result.farmOptionsInput).toEqual({
      locale: "vi",
      lines: [{ product_id: product.id, quantity: 2 }],
    });
  });

  it("asks for no Farm for a delivered order or an unreadable quantity", () => {
    const lines = [{ product, quantity: "2", unitPrice: "", farmId: "" }];
    expect(
      validateStoreOrderDraft(draft({ status: "delivered", lines }), "vi", now).farmOptionsInput,
    ).toBeNull();
    expect(
      validateStoreOrderDraft(draft({ lines: [{ ...lines[0], quantity: "" }] }), "vi", now)
        .farmOptionsInput,
    ).toBeNull();
  });

  it("requires a Farm for a waiting order only", () => {
    const withoutFarm = { ...line, farmId: "" };
    const waiting = validateStoreOrderDraft(draft({ lines: [withoutFarm] }), "vi", now);
    expect(waiting.input).toBeNull();
    expect(waiting.errors.lines[product.id].farm).toBe(true);
    expect(
      validateStoreOrderDraft(draft({ status: "delivered", lines: [withoutFarm] }), "vi", now)
        .input,
    ).not.toBeNull();
  });

  it("allows a discontinued product only on a delivered order", () => {
    const old = { ...line, product: discontinued };
    const waiting = validateStoreOrderDraft(draft({ lines: [old] }), "vi", now);
    expect(waiting.input).toBeNull();
    expect(waiting.errors.lines[discontinued.id].product).toBe(true);
    expect(
      validateStoreOrderDraft(draft({ status: "delivered", lines: [old] }), "vi", now).input,
    ).not.toBeNull();
  });

  it("keeps what was typed when the starting status changes, and drops the Farm for delivered", () => {
    const typed = draft({ adminNote: "Ghi chú", shippingFee: "5000" });
    const delivered = changeStoreOrderStatus(typed, "delivered");
    expect(delivered).toMatchObject({
      status: "delivered",
      adminNote: "Ghi chú",
      shippingFee: "5000",
      deliveryDate: "01/01/2027",
      guest,
      lines: [{ quantity: "2", unitPrice: "34000", farmId: "" }],
    });
    expect(changeStoreOrderStatus(delivered, "preparing").lines[0].unitPrice).toBe("34000");
    expect(changeStoreOrderStatus(typed, "preparing")).toBe(typed);
  });
});

describe("order and delivered times", () => {
  it("rejects an order time after now and an unreadable one", () => {
    for (const placedAt of [
      { date: "01/01/2027", time: "00:01" },
      { date: "02/01/2027", time: "09:00" },
      { date: "01/01/2027", time: "" },
      { date: "", time: "09:00" },
    ]) {
      const result = validateStoreOrderDraft(draft({ placedAt }), "vi", now);
      expect(result.input).toBeNull();
      expect(result.errors.placedAt).toBe(true);
    }
  });

  it("keeps the delivered time between the order time and now", () => {
    const delivered = draft({
      status: "delivered",
      placedAt: { date: "30/12/2026", time: "09:00" },
    });
    for (const [deliveredAt, accepted] of [
      [{ date: "30/12/2026", time: "09:00" }, true],
      [{ date: "31/12/2026", time: "23:59" }, true],
      [{ date: "30/12/2026", time: "08:59" }, false],
      [{ date: "01/01/2027", time: "00:01" }, false],
      [{ date: "01/01/2027", time: "" }, false],
    ] as const) {
      const result = validateStoreOrderDraft({ ...delivered, deliveredAt }, "vi", now);
      expect(result.input !== null).toBe(accepted);
      expect(Boolean(result.errors.deliveredAt)).toBe(!accepted);
    }
  });

  it("sends the trimmed order note only when it has text", () => {
    const note = (customerNote: string) =>
      validateStoreOrderDraft(draft({ customerNote }), "vi", now).input;
    expect(note(" Giao sau 17h.\nChia 2 túi. ")).toMatchObject({
      customer_note: "Giao sau 17h.\nChia 2 túi.",
    });
    expect(note(" \n ")).not.toHaveProperty("customer_note");
    expect(note("")).not.toHaveProperty("customer_note");
  });

  it("limits the order note to 120 characters, counting an emoji once", () => {
    const check = (customerNote: string) =>
      validateStoreOrderDraft(draft({ customerNote }), "vi", now);
    expect(check("😀".repeat(120)).input).not.toBeNull();
    expect(check("😀".repeat(121)).errors.customerNote).toBe(true);
    expect(check("😀".repeat(121)).input).toBeNull();
  });

  it("keeps the order note when the starting status changes", () => {
    const typed = draft({ customerNote: "Giao sau 17h" });
    expect(changeStoreOrderStatus(typed, "delivered").customerNote).toBe("Giao sau 17h");
  });

  it("drops the order note and points when another buyer is chosen, and keeps the internal note", () => {
    const typed = draft({
      customerNote: "Giao sau 17h",
      adminNote: "Đã gọi",
      userId,
      buyerType: "user",
      lines: [{ ...line, useQuota: true }],
    });
    const other = changeStoreOrderBuyer(typed, { userId: null });
    expect(other).toMatchObject({ customerNote: "", adminNote: "Đã gọi", userId: null });
    expect(other.lines[0].useQuota).toBeUndefined();
    expect(changeStoreOrderBuyer(typed, { buyerType: "guest" }).customerNote).toBe("");
  });

  describe("discount code", () => {
    const member = { buyerType: "user", userId, couponCode: " sale10 " } as const;
    const code = (overrides: Partial<StoreOrderDraft>) =>
      validateStoreOrderDraft(draft({ ...member, ...overrides }), "vi", now).input;

    it("is sent trimmed for a waiting order of a system user", () => {
      expect(code({})).toMatchObject({ coupon_code: "sale10" });
      expect(code({ couponCode: "  " })).not.toHaveProperty("coupon_code");
    });

    it("is never sent for a guest or a delivered order", () => {
      expect(code({ buyerType: "guest", userId: null })).not.toHaveProperty("coupon_code");
      expect(code({ status: "delivered", lines: [{ ...line, farmId: "" }] })).not.toHaveProperty(
        "coupon_code",
      );
    });

    it("goes when the order is delivered or has another buyer", () => {
      const typed = draft({ ...member, couponCode: "SALE10" });
      expect(changeStoreOrderStatus(typed, "delivered").couponCode).toBe("");
      expect(changeStoreOrderBuyer(typed, { userId: null }).couponCode).toBe("");
      expect(changeStoreOrderBuyer(typed, { buyerType: "guest" }).couponCode).toBe("");
    });

    it("takes a code for waiting orders of a system user only", () => {
      expect(storeOrderTakesCoupon({ ...member, status: "preparing" })).toBe(true);
      expect(storeOrderTakesCoupon({ ...member, status: "delivered" })).toBe(false);
      expect(storeOrderTakesCoupon({ status: "preparing", buyerType: "user", userId: null })).toBe(
        false,
      );
      expect(storeOrderTakesCoupon({ status: "preparing", buyerType: "guest", userId })).toBe(
        false,
      );
    });
  });

  it("limits the internal note", () => {
    expect(
      validateStoreOrderDraft(draft({ adminNote: "a".repeat(501) }), "vi", now).errors.adminNote,
    ).toBe(true);
    expect(
      validateStoreOrderDraft(draft({ adminNote: "a".repeat(500) }), "vi", now).input,
    ).not.toBeNull();
  });
});

describe("buyer, prices and totals", () => {
  it.each([
    "+84901234567",
    "84901234567",
    "0901234567 ",
    "090123456x",
    "0612345678",
    "09012345678",
  ])("rejects a guest phone draft outside the domestic mobile format %j", (phone_number) => {
    const result = validateStoreOrderDraft(draft({ guest: { ...guest, phone_number } }), "vi", now);
    expect(result.input).toBeNull();
    expect(result.errors.guest.phone_number).toBe("invalid");
  });

  it.each(["rejected", "composing"] as const)(
    "does not quote a previously valid guest number while its entry is %s",
    (guestPhoneEntry) => {
      const result = validateStoreOrderDraft(draft({ guestPhoneEntry }), "vi", now);
      expect(result.input).toBeNull();
      expect(result.errors.guest.phone_number).toBe("invalid");
    },
  );

  it("requires an explicit price and delivery fee and enforces exact totals", () => {
    const base = draft({ shippingFee: "1" });
    expect(
      validateStoreOrderDraft({ ...base, lines: [{ ...line, unitPrice: "" }] }, "vi", now).errors
        .lines[product.id].unitPrice,
    ).toBe(true);
    expect(
      validateStoreOrderDraft({ ...base, shippingFee: "" }, "vi", now).errors.shippingFee,
    ).toBe(true);
    const edge = { ...line, quantity: "1", unitPrice: "9007199254740990" };
    expect(validateStoreOrderDraft({ ...base, lines: [edge] }, "vi", now).total).toBe(
      9007199254740991n,
    );
    expect(
      validateStoreOrderDraft(
        { ...base, lines: [{ ...edge, unitPrice: "9007199254740991" }] },
        "vi",
        now,
      ).errors.total,
    ).toBe(true);
    expect(
      validateStoreOrderDraft({ ...base, lines: [{ ...edge, quantity: "1.0" }] }, "vi", now).errors
        .lines[product.id].quantity,
    ).toBe(true);
  });

  it("accepts an order with nothing to pay", () => {
    const free = { lines: [{ ...line, unitPrice: "0" }], shippingFee: "0" };
    expect(validateStoreOrderDraft(draft(free), "vi", now).input).not.toBeNull();
  });

  it("rejects duplicate product IDs without rewriting a selected line", () => {
    expect(validateStoreOrderDraft(draft({ lines: [line, line] }), "vi", now).errors.products).toBe(
      true,
    );
  });

  it("does not quote or total invalid amounts and quantities", () => {
    const valid = draft();
    for (const change of [
      { lines: [{ ...line, quantity: "0" }] },
      { lines: [{ ...line, unitPrice: "-1" }] },
      { shippingFee: "" },
      { lines: [{ ...line, quantity: "2\n" }] },
      { shippingFee: "7000\n" },
    ]) {
      const result = validateStoreOrderDraft({ ...valid, ...change }, "vi", now);
      expect(result.input).toBeNull();
      expect(result.total).toBeNull();
    }
    expect(validateStoreOrderDraft(valid, "vi", now).total).toBe(75000n);
  });
});

it("forgets the save-to-list tick when the buyer changes", () => {
  const draft = { ...blankStoreOrderDraft(), saveGuestContact: true };
  expect(changeStoreOrderBuyer(draft, { buyerType: "user" }).saveGuestContact).toBe(false);
});

describe("giving a guest an account", () => {
  const guestArea = storeOrderFeeAreaKey("guest", null, guest.province_code, guest.ward_code);

  it("keeps the order and its typed fee, and empties the guest fields", () => {
    const typed = draft({
      saveGuestContact: true,
      guestPhoneEntry: "rejected",
      customerNote: "Giao sau 17h",
      adminNote: "Đã gọi",
      shippingFeeAreaKey: guestArea,
    });
    expect(giveStoreOrderAccount(typed, userId)).toEqual({
      ...typed,
      buyerType: "user",
      userId,
      guest: blankStoreOrderGuest(),
      guestPhoneEntry: "ready",
      saveGuestContact: false,
      shippingFeeAreaKey: storeOrderFeeAreaKey(
        "user",
        userId,
        guest.province_code,
        guest.ward_code,
      ),
    });
  });

  it("keeps the typed fee when an account was chosen before the guest", () => {
    const previous = "55555555-5555-4555-8555-555555555555";
    const area = [guest.province_code, guest.ward_code] as const;
    const typed = draft({
      userId: previous,
      shippingFeeAreaKey: storeOrderFeeAreaKey("guest", previous, ...area),
    });
    expect(giveStoreOrderAccount(typed, userId).shippingFeeAreaKey).toBe(
      storeOrderFeeAreaKey("user", userId, ...area),
    );
  });

  it.each([undefined, storeOrderFeeAreaKey("guest", null, "01", "00004")])(
    "does not carry a fee that was not typed for this area (%s)",
    (shippingFeeAreaKey) => {
      const next = giveStoreOrderAccount(draft({ shippingFeeAreaKey }), userId);
      expect(next.shippingFeeAreaKey).toBeUndefined();
    },
  );
});

describe("the buyer's coins", () => {
  const member = { buyerType: "user", userId, useCoins: true } as const;
  const sent = (overrides: Partial<StoreOrderDraft>) =>
    validateStoreOrderDraft(draft({ ...member, ...overrides }), "vi", now).input;

  it("are used only when the Admin ticks them for a system user, whatever the status", () => {
    expect(blankStoreOrderDraft(now).useCoins).toBe(false);
    expect(sent({})).toMatchObject({ use_coins: true });
    expect(
      sent({ status: "delivered", placedAt: { date: "31/12/2026", time: "09:00" } }),
    ).toMatchObject({ use_coins: true });
    expect(sent({ useCoins: false })).not.toHaveProperty("use_coins");
    expect(sent({ buyerType: "guest", userId: null })).not.toHaveProperty("use_coins");
  });

  it("belong to one buyer, so another buyer starts without them", () => {
    const ticked = draft(member);
    expect(changeStoreOrderBuyer(ticked, { userId: null }).useCoins).toBe(false);
    expect(changeStoreOrderBuyer(ticked, { buyerType: "guest" }).useCoins).toBe(false);
    expect(giveStoreOrderAccount(ticked, userId).useCoins).toBe(false);
    expect(changeStoreOrderStatus(ticked, "delivered").useCoins).toBe(true);
  });
});
