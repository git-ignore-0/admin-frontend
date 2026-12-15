import { expect, it } from "vitest";

import {
  isStoreOrderCouponError,
  keepUnchangedOrderErrors,
  storeOrderCreateErrors,
} from "@/lib/store-order-create-errors";
import { blankStoreOrderDraft } from "@/lib/store-order-draft";

it("assigns unavailable product IDs and existing nested field errors to their draft lines", () => {
  const problem = Object.assign(new Error("store_product_changed"), {
    status: 400,
    payload: {
      errors: [
        {
          context: { product_ids: ["carrot", "basil", "removed", null] },
          fields: { lines: [{ quantity: ["invalid"] }, {}, { unit_price_vnd: ["invalid"] }] },
        },
      ],
    },
  });
  const issues = storeOrderCreateErrors(
    problem,
    [{ id: "basil" }, { id: "mint" }, { id: "carrot" }],
    "Invalid",
    () => "Invalid quantity",
    "Invalid price",
    "Unavailable product",
    "Stock changed",
    "Farm invalid",
  );
  expect(issues.lines).toEqual({
    basil: { quantity: "Invalid quantity", product: "Unavailable product" },
    carrot: { unitPrice: "Invalid price", product: "Unavailable product" },
  });
});

it("maps a rejected Farm and the new date and money fields to their form fields", () => {
  const farm = Object.assign(new Error("store_farm_invalid"), {
    status: 400,
    payload: {
      errors: [{ context: { product_id: "basil", farm_id: "farm" }, fields: {} }],
    },
  });
  expect(
    storeOrderCreateErrors(
      farm,
      [{ id: "basil" }],
      "Invalid",
      () => "Invalid quantity",
      "Invalid price",
      "Unavailable product",
      "Stock changed",
      "Farm invalid",
    ).lines,
  ).toEqual({ basil: { farm: "Farm invalid" } });

  const dates = Object.assign(new Error("validation_error"), {
    status: 400,
    payload: {
      errors: [
        {
          fields: {
            placed_at: ["invalid"],
            delivered_at: ["invalid"],
            admin_note: ["invalid"],
            customer_note: ["invalid"],
            initial_status: ["invalid"],
            lines: [{ farm_id: ["invalid"] }],
          },
        },
      ],
    },
  });
  const issues = storeOrderCreateErrors(
    dates,
    [{ id: "basil" }],
    "Invalid",
    () => "Invalid quantity",
    "Invalid price",
    "Unavailable product",
    "Stock changed",
    "Farm invalid",
  );
  expect(issues).toMatchObject({
    placedAt: true,
    deliveredAt: true,
    note: true,
    customerNote: true,
    status: true,
    lines: { basil: { farm: "Farm invalid" } },
  });
});

it("clears the order note error only for the field that was edited", () => {
  const submitted = { ...blankStoreOrderDraft(), customerNote: "x", adminNote: "y" };
  const rejected = () =>
    ({ buyer: {}, lines: {}, note: true, customerNote: true }) as Parameters<
      typeof keepUnchangedOrderErrors
    >[0];
  const editedCustomer = keepUnchangedOrderErrors(rejected(), submitted, {
    ...submitted,
    customerNote: "z",
  });
  expect(editedCustomer).toMatchObject({ customerNote: false, note: true });
  const editedInternal = keepUnchangedOrderErrors(rejected(), submitted, {
    ...submitted,
    adminNote: "z",
  });
  expect(editedInternal).toMatchObject({ customerNote: true, note: false });
});

it("marks the code field for a code Core refused, and clears it once the code is edited", () => {
  const refused = Object.assign(new Error("coupon_usage_exhausted"), { status: 400, payload: {} });
  const read = (problem: Error) =>
    storeOrderCreateErrors(problem, [], "Invalid", () => "", "", "", "", "");
  expect(read(refused).coupon).toBe(true);
  expect(read(Object.assign(new Error("store_stock_changed"), { status: 400 })).coupon).toBe(false);
  expect(isStoreOrderCouponError(refused)).toBe(true);

  const submitted = { ...blankStoreOrderDraft(), couponCode: "SALE10" };
  const rejected = () =>
    ({ buyer: {}, lines: {}, coupon: true }) as Parameters<typeof keepUnchangedOrderErrors>[0];
  expect(keepUnchangedOrderErrors(rejected(), submitted, submitted).coupon).toBe(true);
  expect(
    keepUnchangedOrderErrors(rejected(), submitted, { ...submitted, couponCode: "SALE20" }).coupon,
  ).toBe(false);
});
