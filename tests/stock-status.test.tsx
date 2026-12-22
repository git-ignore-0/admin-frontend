import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { StockStatusSelect } from "@/components/stock-status-select";
import { listStoreProducts } from "@/lib/commerce-api";
import {
  DEFAULT_STOCK_STATUS,
  narrowsByStock,
  readStockStatus,
  stockStatuses,
} from "@/lib/stock-status";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(() => vi.unstubAllGlobals());

it("reads a stock status, falling back to in stock", () => {
  expect(DEFAULT_STOCK_STATUS).toBe("in_stock");
  expect(stockStatuses.map(readStockStatus)).toEqual(["in_stock", "out_of_stock", "all"]);
  for (const value of [null, undefined, "", "bad"]) {
    expect(readStockStatus(value)).toBe("in_stock");
  }
});

it("counts every stock status but all as a filter", () => {
  expect(stockStatuses.map(narrowsByStock)).toEqual([true, true, false]);
  expect(narrowsByStock(null)).toBe(false);
  expect(narrowsByStock(undefined)).toBe(false);
});

it("sends the product stock status only when given", async () => {
  const fetchMock = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({ data: [], meta: { page: 1, page_size: 20, total: 0 } }),
    );
  vi.stubGlobal("fetch", fetchMock);
  await listStoreProducts({ order_kind: "new", stock_status: "out_of_stock" });
  expect(fetchMock.mock.lastCall?.[0]).toBe(
    "/api/backend/admin/store-products?page=1&order_kind=new&stock_status=out_of_stock",
  );
  await listStoreProducts({ order_kind: "new" });
  expect(fetchMock.mock.lastCall?.[0]).toBe(
    "/api/backend/admin/store-products?page=1&order_kind=new",
  );
});

it("offers the three stock statuses and reports the choice", () => {
  const onChange = vi.fn();
  render(<StockStatusSelect value="in_stock" onChange={onChange} />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <AdminI18nProvider initialLocale="vi">{children}</AdminI18nProvider>
    ),
  });
  fireEvent.click(screen.getByRole("combobox", { name: "Tình trạng hàng" }));
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
    "Còn hàng",
    "Hết hàng",
    "Tất cả",
  ]);
  fireEvent.click(screen.getByRole("option", { name: "Tất cả" }));
  expect(onChange).toHaveBeenCalledWith("all");
});
