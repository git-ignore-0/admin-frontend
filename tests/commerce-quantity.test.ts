import { describe, expect, it } from "vitest";
import { withCommerceLineModes } from "@/lib/commerce-contract";
import { farmBulkSupplyInput } from "@/lib/farm-bulk-draft";
import { blankStoreOrderDraft, validateStoreOrderDraft } from "@/lib/store-order-draft";
import {
  commerceLineSubtotalVnd,
  formatWeightKg,
  parseCommerceQuantity,
} from "@/lib/commerce-quantity";

describe("Commerce quantities", () => {
  it("converts localized kg input to exact grams", () => {
    expect(parseCommerceQuantity("0,535", { saleMode: "weight", locale: "vi" }).value).toBe(535);
    expect(parseCommerceQuantity("12.5", { saleMode: "weight", locale: "en" }).value).toBe(12500);
    expect(formatWeightKg(535, "vi")).toBe("0,535");
    expect(formatWeightKg(12500, "en")).toBe("12.5");
  });

  it("rejects excess precision, unsupported forms and quantities outside bounds", () => {
    for (const input of ["0,0001", "1.234,5", "1e2", "-1", "0", "2147483,648"]) {
      expect(
        parseCommerceQuantity(input, { saleMode: "weight", locale: "vi" }).error,
      ).toBeDefined();
    }
    expect(
      parseCommerceQuantity("0,499", { saleMode: "weight", locale: "vi", min: 500 }).error,
    ).toBeDefined();
    expect(parseCommerceQuantity("2", { saleMode: "unit", locale: "vi" }).value).toBe(2);
  });

  it("rounds half up at the line level", () => {
    expect(commerceLineSubtotalVnd("weight", 535, 180500n)).toBe(96568n);
    expect(commerceLineSubtotalVnd("weight", 50, 180500n)).toBe(9025n);
    expect(commerceLineSubtotalVnd("unit", 2, 25000n)).toBe(50000n);
  });
});

it("normalizes legacy UNIT rows only when building a mixed v2 draft", () => {
  const legacy = { product_id: "old", quantity: 2 };
  const weighted = { product_id: "weighted", quantity: 535, sale_mode: "weight" as const };
  expect(withCommerceLineModes([legacy])).toEqual([legacy]);
  expect(withCommerceLineModes([legacy, weighted])).toEqual([
    { ...legacy, sale_mode: "unit" },
    weighted,
  ]);
  expect(legacy).not.toHaveProperty("sale_mode");
});

it("builds a mixed Farm intake with explicit modes and exact base quantities", () => {
  const legacy = {
    id: "legacy-source",
    product_id: "legacy-product",
    sku: "RAU",
    name_vi: "Rau",
    name_en: "Greens",
    unit_size: "0.5",
    unit_label_vi: "kg",
    unit_label_en: "kg",
    version: 1,
    available_quantity: 0,
  };
  const weight = {
    ...legacy,
    id: "weight-source",
    product_id: "weight-product",
    sale_mode: "weight" as const,
  };
  const input = farmBulkSupplyInput({
    start_date: "2030-01-01",
    end_date: "2030-01-07",
    items: [
      { product: legacy, quantity_units: 2 },
      { product: weight, quantity_units: 12500 },
    ],
  });
  expect(input.items).toMatchObject([
    { product_id: legacy.product_id, quantity_units: 2, sale_mode: "unit" },
    { product_id: weight.product_id, quantity_units: 12500, sale_mode: "weight" },
  ]);
  expect(legacy).not.toHaveProperty("sale_mode");
});

it("builds a mixed Store order draft without changing the quantity of the legacy UNIT line", () => {
  const now = new Date("2027-01-01T03:00:00Z");
  const farmId = "33333333-3333-4333-8333-333333333333";
  const draft = {
    ...blankStoreOrderDraft(now),
    userId: "22222222-2222-4222-8222-222222222222",
    deliveryDate: "02/01/2027",
    shippingFee: "0",
    lines: [
      {
        product: { id: "legacy", status: "active" as const, retail_price_vnd: "25000" },
        quantity: "2",
        unitPrice: "25000",
        farmId,
      },
      {
        product: {
          id: "weight",
          status: "active" as const,
          retail_price_vnd: "180500",
          sale_mode: "weight" as const,
          min_order_quantity: 500,
        },
        quantity: "0,535",
        unitPrice: "180500",
        farmId,
      },
    ],
  };
  const result = validateStoreOrderDraft(draft, "vi", now);
  expect(result.input?.lines).toEqual([
    {
      product_id: "legacy",
      quantity: 2,
      sale_mode: "unit",
      unit_price_vnd: "25000",
      farm_id: farmId,
      use_quota: false,
    },
    {
      product_id: "weight",
      quantity: 535,
      sale_mode: "weight",
      unit_price_vnd: "180500",
      farm_id: farmId,
      use_quota: false,
    },
  ]);
  expect(result.subtotal).toBe(146568n);
});
