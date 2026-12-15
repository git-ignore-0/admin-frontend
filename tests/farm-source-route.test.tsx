import { afterEach, expect, it, vi } from "vitest";

import FarmSourcePage from "@/app/(admin)/farms/[id]/products/[productId]/page";
import { stockProductHref } from "@/lib/stock-ledger-navigation";

const { notFound, redirect } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("not_found");
  }),
  redirect: vi.fn(() => {
    throw new Error("redirect");
  }),
}));
vi.mock("next/navigation", () => ({ notFound, redirect }));

afterEach(() => vi.clearAllMocks());

it("rejects invalid IDs and sends old Farm product links to that Farm's stock", async () => {
  const id = "AAAAAAAA-BAAA-CAAA-DAAA-EAAAAAAAAAAA";
  const productId = "AAAAAAAA-BAAA-CAAA-DAAA-EAAAAAAAAAAB";
  await expect(
    FarmSourcePage({ params: Promise.resolve({ id, productId: "../different-product" }) }),
  ).rejects.toThrow("not_found");
  expect(notFound).toHaveBeenCalledOnce();

  await expect(FarmSourcePage({ params: Promise.resolve({ id, productId }) })).rejects.toThrow(
    "redirect",
  );
  expect(redirect).toHaveBeenCalledExactlyOnceWith(
    stockProductHref(productId.toLowerCase(), { tab: "batches", farmId: id.toLowerCase() }),
  );
  expect(stockProductHref("p", { tab: "batches", farmId: "f" })).toBe(
    "/stock/products/p?tab=batches&farm=f",
  );
});
