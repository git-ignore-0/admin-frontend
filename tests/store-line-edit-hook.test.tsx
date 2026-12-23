import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AdminQueryProvider } from "@/components/admin-query-provider";
import type { StoreOrderFarmOptionsInput } from "@/lib/admin-store-order-api";
import { useStoreLineEdit } from "@/lib/use-store-line-edit";
import type { StoreProduct } from "@/lib/types";
import { storeOrderFixture } from "./store-orders-fixture";

const preview = vi.hoisted(() => vi.fn());
const farmOptions = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store-orders", async (original) => ({
  ...(await original<typeof import("@/lib/store-orders")>()),
  previewStoreLineEdit: preview,
}));
vi.mock("@/lib/admin-store-order-api", async (original) => ({
  ...(await original<typeof import("@/lib/admin-store-order-api")>()),
  getAdminStoreOrderFarmOptions: farmOptions,
}));

const farmA = "55555555-5555-4555-8555-555555555555";
const farmB = "66666666-6666-4666-8666-666666666666";
const order = storeOrderFixture({
  status: "preparing",
  updated_at: "2026-10-31T09:00:00Z",
  allowed_actions: ["prepare", "cancel", "edit_lines"],
});
const product = {
  id: "44444444-4444-4444-8444-444444444444",
  retail_price_vnd: "12000",
  sale_mode: "unit",
  min_order_quantity: 1,
} as StoreProduct;

beforeEach(() => {
  // Farm A holds 3 units and is proposed; Farm B holds 10.
  farmOptions.mockImplementation(async (input: StoreOrderFarmOptionsInput) => ({
    lines: input.lines.map((line) => ({
      product_id: line.product_id,
      farms: [
        { farm_id: farmA, farm_name: "Farm A", available_quantity: 3 },
        { farm_id: farmB, farm_name: "Farm B", available_quantity: 10 },
      ],
      suggested_farm_id: line.quantity <= 3 ? farmA : farmB,
    })),
  }));
});

afterEach(() => {
  cleanup();
  preview.mockReset();
  farmOptions.mockReset();
});

function render() {
  return renderHook(() => useStoreLineEdit(order, "vi"), { wrapper: AdminQueryProvider });
}

it("fills the proposed Farm of a Product added and previews with it", async () => {
  preview.mockResolvedValue({ order, quotaEligible: new Set() });
  const { result } = render();

  act(() => result.current.add([product]));
  expect(result.current.body).toBeNull();
  await waitFor(() => expect(result.current.rows[1].farmId).toBe(farmA));

  expect(result.current.body?.lines[1]).toMatchObject({ product_id: product.id, farm_id: farmA });
  await waitFor(() => expect(preview).toHaveBeenCalled());
});

it("takes back a chosen Farm that no longer covers the quantity", async () => {
  preview.mockResolvedValue({ order, quotaEligible: new Set() });
  const { result } = render();
  act(() => result.current.add([product]));
  await waitFor(() => expect(result.current.rows[1].farmId).toBe(farmA));

  act(() => result.current.edit(product.id, { quantity: "5", locale: "vi" }));
  await waitFor(() => expect(result.current.rows[1].rejectedFarmId).toBe(farmA));

  expect(result.current.rows[1].farmId).toBe("");
  expect(result.current.body).toBeNull();
  act(() => result.current.edit(product.id, { farmId: farmB, rejectedFarmId: undefined }));
  expect(result.current.body?.lines[1]).toMatchObject({ quantity: 5, farm_id: farmB });
});

it("reads the Farms again when Core finds the chosen one short", async () => {
  preview.mockRejectedValue(Object.assign(new Error("store_stock_changed"), { status: 409 }));
  const { result } = render();
  act(() => result.current.add([product]));
  await waitFor(() => expect(preview).toHaveBeenCalled());
  await waitFor(() => expect(farmOptions).toHaveBeenCalledTimes(2));
});

it("reads the Farms and Core's preview again after stock came in from a line", async () => {
  preview.mockResolvedValue({ order, quotaEligible: new Set() });
  const { result } = render();
  act(() => result.current.add([product]));
  await waitFor(() => expect(preview).toHaveBeenCalledTimes(1));
  expect(farmOptions).toHaveBeenCalledTimes(1);

  let read: Promise<boolean> | undefined;
  act(() => {
    read = result.current.refreshStock();
  });
  // It settles once the Farms are read, telling whether they were.
  await expect(read).resolves.toBe(true);
  expect(farmOptions).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));

  farmOptions.mockRejectedValueOnce(new Error("offline"));
  act(() => {
    read = result.current.refreshStock();
  });
  await expect(read).resolves.toBe(false);
});

it("keeps Core's last answer about points while the next preview runs", async () => {
  preview
    .mockResolvedValueOnce({ order, quotaEligible: new Set([product.id]) })
    .mockReturnValue(new Promise(() => {}));
  const { result } = render();

  act(() => result.current.add([product]));
  await waitFor(() => expect(result.current.quotaEligible?.has(product.id)).toBe(true));
  act(() => result.current.edit(product.id, { quantity: "3", locale: "vi" }));
  await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));

  expect(result.current.previewPending).toBe(true);
  expect(result.current.quotaEligible?.has(product.id)).toBe(true);
});
