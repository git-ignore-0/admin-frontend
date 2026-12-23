import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { AdminQueryProvider } from "@/components/admin-query-provider";
import { useStoreLineEdit } from "@/lib/use-store-line-edit";
import type { StoreProduct } from "@/lib/types";
import { storeOrderFixture } from "./store-orders-fixture";

const preview = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store-orders", async (original) => ({
  ...(await original<typeof import("@/lib/store-orders")>()),
  previewStoreLineEdit: preview,
}));

afterEach(() => {
  cleanup();
  preview.mockReset();
});

it("keeps Core's last answer about points while the next preview runs", async () => {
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
  preview
    .mockResolvedValueOnce({ order, quotaEligible: new Set([product.id]) })
    .mockReturnValue(new Promise(() => {}));
  const { result } = renderHook(() => useStoreLineEdit(order, "vi"), {
    wrapper: AdminQueryProvider,
  });

  act(() => result.current.add([product]));
  await waitFor(() => expect(result.current.quotaEligible?.has(product.id)).toBe(true));
  act(() => result.current.edit(product.id, { quantity: "3", locale: "vi" }));
  await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));

  expect(result.current.previewPending).toBe(true);
  expect(result.current.quotaEligible?.has(product.id)).toBe(true);
});
