import { describe, expect, it } from "vitest";

import { splitOrderFieldErrors, type FieldErrorCopy } from "@/lib/store-order-field-errors";

type Input = Parameters<typeof splitOrderFieldErrors>[0];
type Refused = Input["refused"];
type Mistakes = Input["mistakes"];

const copy: FieldErrorCopy = {
  guestRequired: "required",
  guestInvalid: "invalid",
  phoneRequired: "phone",
  buyerRequired: "buyer",
  shippingAreaUnsupported: "area",
  date: "date",
  placedAt: "placed",
  deliveredAt: "delivered",
  adminNote: "admin note",
  customerNote: "customer note",
  coupon: "coupon",
  products: "products",
};

const none: Refused = {
  buyer: {},
  lines: {},
  status: false,
  placedAt: false,
  deliveredAt: false,
  date: false,
  note: false,
  customerNote: false,
  coupon: false,
  shipping: undefined,
  products: false,
};

const noMistakes: Mistakes = { guest: {}, lines: {} };

function split(
  overrides: {
    refused?: Partial<Refused>;
    mistakes?: Partial<Mistakes>;
    showMistakes?: boolean;
  } = {},
) {
  return splitOrderFieldErrors({
    refused: { ...none, ...overrides.refused },
    mistakes: { ...noMistakes, ...overrides.mistakes },
    showMistakes: overrides.showMistakes ?? true,
    suggestionLines: {},
    areaRejected: false,
    buyerRefused: false,
    copy,
  });
}

describe("splitOrderFieldErrors", () => {
  it("has nothing to say when nothing is wrong", () => {
    const result = split();
    expect(result.messages).toEqual([]);
    expect(result.coupon).toBeUndefined();
    expect(result.adminNote).toBeUndefined();
  });

  it("keeps the words under a field the Admin got wrong", () => {
    const result = split({ mistakes: { adminNote: true } });
    expect(result.adminNote).toBe("admin note");
    expect(result.messages).toEqual([]);
  });

  it("only colours a field Core refused and tells it once in the messages", () => {
    const result = split({ refused: { note: true, customerNote: true, coupon: true } });
    expect(result).toMatchObject({ adminNote: true, customerNote: true, coupon: true });
    expect(result.messages).toEqual(["admin note", "customer note", "coupon"]);
  });

  it("prefers the Admin's own mistake over Core's refusal of the same field", () => {
    const result = split({ refused: { note: true }, mistakes: { adminNote: true } });
    expect(result.adminNote).toBe("admin note");
    expect(result.messages).toEqual([]);
  });

  it("does not judge dates before the Admin has tried to send", () => {
    const result = split({
      showMistakes: false,
      refused: { date: true, placedAt: true },
      mistakes: { deliveryDate: true },
    });
    expect(result).toMatchObject({
      deliveryDate: undefined,
      placedAt: undefined,
      deliveredAt: undefined,
    });
    expect(result.messages).toEqual([]);
  });

  it("colours Core's refusal of a row's quantity and keeps the row's own words for suggestions", () => {
    const result = splitOrderFieldErrors({
      refused: { ...none, lines: { a: { quantity: "Check the quantity." } } },
      mistakes: noMistakes,
      showMistakes: true,
      suggestionLines: { a: { farm: "no farm" }, b: { farm: "no farm" } },
      areaRejected: false,
      buyerRefused: false,
      copy,
    });
    expect(result.lines).toEqual({
      a: { product: undefined, quantity: true, unitPrice: undefined, farm: "no farm" },
      b: { farm: "no farm" },
    });
    expect(result.messages).toEqual(["Check the quantity."]);
  });

  it("colours the buyer when Core refuses it, and words guest mistakes under their fields", () => {
    const result = splitOrderFieldErrors({
      refused: { ...none, buyer: { phone_number: "Check it." } },
      mistakes: {
        guest: { recipient_name: "required", address: "invalid", phone_number: "required" },
        lines: {},
        user: true,
      },
      showMistakes: true,
      suggestionLines: {},
      areaRejected: true,
      buyerRefused: true,
      copy,
    });
    expect(result.buyer).toEqual({
      phone_number: true,
      ward_code: "area",
      user: true,
      recipient_name: "required",
      address: "invalid",
    });
    expect(result.messages).toEqual(["Check it."]);
  });
});
