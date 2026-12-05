import { expect, it } from "vitest";

import { storeOrderCreateErrors } from "@/lib/store-order-create-errors";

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
    status: true,
    lines: { basil: { farm: "Farm invalid" } },
  });

  const zero = Object.assign(new Error("store_payment_pending_requires_total"), { status: 409 });
  expect(storeOrderCreateErrors(zero, [], "Invalid", () => "q", "p", "u", "s", "f").zeroTotal).toBe(
    true,
  );
});
