import { expect, it } from "vitest";

import { validateStockWriteOff } from "@/lib/stock-ledger";
import { readStockStatusParam, withStockParams } from "@/lib/stock-ledger-navigation";

const key = "77777777-7777-4777-8777-777777777777";
const unit = {
  saleMode: "unit" as const,
  locale: "vi" as const,
  remaining: 10,
  idempotencyKey: key,
};

it("trims the reason and returns the write-off intent", () => {
  expect(validateStockWriteOff({ kind: "lost", quantity: "4", reason: "  Thiếu  " }, unit)).toEqual(
    {
      value: { kind: "lost", quantity: 4, reason: "Thiếu", idempotency_key: key },
      errors: {},
    },
  );
});

it("rejects missing, invalid and oversized input", () => {
  expect(
    validateStockWriteOff({ kind: "damaged", quantity: "", reason: " " }, unit).errors,
  ).toEqual({ quantity: "required", reason: "required" });
  expect(
    validateStockWriteOff({ kind: "damaged", quantity: "0", reason: "x" }, unit).errors,
  ).toEqual({ quantity: "invalid" });
  expect(
    validateStockWriteOff({ kind: "damaged", quantity: "11", reason: "x" }, unit).errors,
  ).toEqual({ quantity: "exceeds" });
  expect(
    validateStockWriteOff({ kind: "damaged", quantity: "1", reason: "x".repeat(501) }, unit).errors,
  ).toEqual({ reason: "too_long" });
});

it("converts weight input to grams in the entry locale", () => {
  const weight = { ...unit, saleMode: "weight" as const, remaining: 2_000 };
  expect(
    validateStockWriteOff(
      { kind: "damaged", quantity: "1,5", quantityLocale: "vi", reason: "Dập" },
      { ...weight, locale: "en" },
    ).value?.quantity,
  ).toBe(1_500);
  expect(
    validateStockWriteOff({ kind: "damaged", quantity: "2,5", reason: "Dập" }, weight).errors,
  ).toEqual({ quantity: "exceeds" });
});

it("reads the stock status from the URL, in stock by default", () => {
  expect(readStockStatusParam(new URLSearchParams())).toBe("in_stock");
  expect(readStockStatusParam(new URLSearchParams("stock_status=bogus"))).toBe("in_stock");
  expect(readStockStatusParam(new URLSearchParams("stock_status=out_of_stock"))).toBe(
    "out_of_stock",
  );
});

it("writes only a non-default stock status to the URL", () => {
  expect(withStockParams("/stock?search=a", { stockStatus: "all" })).toBe(
    "/stock?search=a&stock_status=all",
  );
  expect(withStockParams("/stock?stock_status=all", { stockStatus: "in_stock" })).toBe("/stock");
  expect(withStockParams("/stock?stock_status=all", { page: 2 })).toBe(
    "/stock?stock_status=all&page=2",
  );
});
