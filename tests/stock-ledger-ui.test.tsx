import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StockFarmSelect } from "@/components/stock-farm-select";
import { StockList } from "@/components/stock-list";
import { StockProductDetail } from "@/components/stock-product-detail";
import { ToastProvider } from "@/components/toast-provider";
import { selectOption } from "@/tests/select-option";
import { deferred } from "@/tests/deferred";
import { stockReportKey } from "@/lib/stock-ledger-api";
import {
  farm,
  farmId,
  historyEntry,
  ledgerMeta,
  ledgerRow,
  unit,
  numbers,
  product,
  productId,
} from "@/tests/stock-ledger-fixtures";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: push, refresh: vi.fn() }),
  useSearchParams: () => useSyncExternalStore(subscribe, () => search),
  usePathname: () => "/",
}));
let search = new URLSearchParams();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const navigate = (params: string) =>
  act(() => {
    search = new URLSearchParams(params);
    listeners.forEach((listener) => listener());
  });

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const fullFarm = {
  ...farm,
  location_vi: "Đà Lạt",
  location_en: "Da Lat",
  contact_phone: "",
  description_vi: "",
  description_en: "",
  image: null,
  photos: [],
  is_active: true,
  in_stock_product_count: 1,
  out_of_stock_product_count: 0,
  capabilities: { delete: { allowed: true, reasons: [] } },
  version: 1,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function respond(routes: Record<string, unknown>) {
  fetchMock.mockImplementation(async (url: string) => {
    const path = new URL(url, "https://admin.test").pathname.replace("/api/backend/", "");
    return path in routes
      ? Response.json(routes[path])
      : Response.json({ errors: [{ code: "not_found" }] }, { status: 404 });
  });
}

/** The default period while the clock reads 5 December 2026. */
const monthPeriod = "from=2026-12-01&to=2026-12-31";

const paths = () =>
  fetchMock.mock.calls.map(([url]) => new URL(url, "https://admin.test").pathname);

function view(node: React.ReactNode, locale: "vi" | "en" = "vi") {
  return render(
    <AdminI18nProvider initialLocale={locale}>
      <ToastProvider>
        <AdminQueryProvider>{node}</AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T03:00:00Z"));
  search = new URLSearchParams();
  push.mockReset();
  fetchMock.mockReset();
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

it("opens the product overview for all Farms while keeping Farm-specific stock links scoped", async () => {
  search = new URLSearchParams(`search=xanh&farm=${farmId}`);
  respond({
    "admin/store-categories": { data: [] },
    "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta },
    [`admin/farms/${farmId}`]: { data: fullFarm },
  });
  view(<StockList />);

  const table = within(await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" }));
  expect(table.getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
    "Sản phẩm",
    "Đầu kỳ",
    "+ Nhập",
    "− Bán",
    "+ Hoàn",
    "− Hết hạn",
    "− Hủy lô",
    "− Hỏng, mất",
    "= Cuối kỳ",
  ]);
  const product = `/stock/products/${productId}`;
  const period = "from=2026-12-01&to=2026-12-31";
  expect(table.getByRole("link", { name: "Cải ngọt" })).toHaveAttribute(
    "href",
    `${product}?${period}`,
  );
  expect(table.getByRole("link", { name: "1, xem lịch sử hỏng, mất: Cải ngọt" })).toHaveAttribute(
    "href",
    `${product}?tab=history&${period}&farm=${farmId}&type=damaged%2Clost`,
  );
  expect(table.queryByRole("link", { name: /hủy lô/u })).toBeNull();
  expect(
    new URL(fetchMock.mock.calls[0][0], "https://admin.test").searchParams.get("farm_id"),
  ).toBe(farmId);

  expect(await screen.findByRole("link", { name: "Nhập hàng cho Trang trại A" })).toHaveAttribute(
    "href",
    `/stock/receipts/new?farm=${farmId}`,
  );
  expect(screen.queryByText("Đang lọc:")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (2)" }));
  expect(screen.getByRole("combobox", { name: "Trang trại" })).toHaveValue("Trang trại A");
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(push).toHaveBeenLastCalledWith("/stock?search=xanh&stock_status=all", { scroll: false });
  fireEvent.click(screen.getByRole("radio", { name: "Tháng trước" }));
  expect(push).toHaveBeenLastCalledWith(
    `/stock?search=xanh&farm=${farmId}&from=2026-11-01&to=2026-11-30`,
    { scroll: false },
  );
  // Opening the filters loads categories once, with no batch or source reads for list rows.
  expect(paths()).toEqual([
    "/api/backend/admin/stock-ledger",
    `/api/backend/admin/farms/${farmId}`,
    "/api/backend/admin/store-categories",
  ]);
});

it("shows the movement type of a history link in the filter popover", async () => {
  search = new URLSearchParams(`tab=history&from=2026-12-01&to=2026-12-31&type=damaged,lost`);
  respond({
    "admin/stock-history": { data: [historyEntry], meta: { page: 1, page_size: 30, total: 1 } },
  });
  view(<StockList />);

  expect(await screen.findByText("Dập")).toBeVisible();
  expect(screen.getByText("−3")).toBeVisible();
  const query = new URL(fetchMock.mock.calls[0][0], "https://admin.test").searchParams;
  expect(Object.fromEntries(query)).toMatchObject({
    type: "damaged,lost",
    start: "2026-12-01",
    end: "2026-12-31",
  });
  expect(query.has("farm_id")).toBe(false);
  expect(screen.queryByText("Đang lọc")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
  expect(screen.getByRole("textbox", { name: "Loại" })).toBeVisible();
  expect(document.querySelector('input[type="hidden"][value="damaged,lost"]')).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(push).toHaveBeenLastCalledWith("/stock?tab=history&from=2026-12-01&to=2026-12-31", {
    scroll: false,
  });
});

it("chooses the movement types of the history in the filter", async () => {
  search = new URLSearchParams("tab=history&from=2026-12-01&to=2026-12-31");
  respond({
    "admin/stock-history": { data: [historyEntry], meta: { page: 1, page_size: 30, total: 1 } },
  });
  view(<StockList />);

  expect(await screen.findByText("Dập")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  fireEvent.click(screen.getByRole("textbox", { name: "Loại" }));
  fireEvent.click(await screen.findByRole("option", { name: "Hết hạn" }));
  expect(push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  expect(push).toHaveBeenCalledExactlyOnceWith(
    "/stock?tab=history&from=2026-12-01&to=2026-12-31&type=expired",
    { scroll: false },
  );
});

it("clears the Farm and the movement type together from the history filter", async () => {
  search = new URLSearchParams(`tab=history&farm=${farmId}&type=damaged&page=3`);
  respond({
    "admin/stock-history": { data: [historyEntry], meta: { page: 1, page_size: 30, total: 1 } },
    [`admin/farms/${farmId}`]: { data: fullFarm },
  });
  view(<StockList />);

  expect(await screen.findByText("Dập")).toBeVisible();
  expect(screen.queryByText("Trang trại: Trang trại A")).not.toBeInTheDocument();
  expect(screen.queryByText("Đang lọc:")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (2)" }));
  await waitFor(() => {
    expect(screen.getByRole("combobox", { name: "Trang trại" })).toHaveValue("Trang trại A");
  });
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(push).toHaveBeenLastCalledWith("/stock?tab=history", { scroll: false });
});

const farmB = {
  id: "44444444-4444-4444-8444-444444444444",
  name_vi: "Trang trại B",
  name_en: "Farm B",
};
const farmRows = {
  "admin/stock-ledger": {
    data: [
      { ...ledgerRow, product: undefined, farm },
      { ...ledgerRow, product: undefined, farm: farmB, closing: 0 },
    ],
    meta: {
      ...ledgerMeta,
      total: 2,
      summary: { product, totals: [{ unit, ...numbers, damaged: 1, lost: 2 }] },
    },
  },
};

it.each([
  { scope: "all products", stock: <StockList />, historyHref: "/stock?tab=history" },
  {
    scope: "one product",
    stock: <StockProductDetail productId={productId} />,
    historyHref: `/stock/products/${productId}?tab=history`,
  },
])(
  "shows an unresolved Farm while $scope history is filtered by it",
  async ({ stock, historyHref }) => {
    const unresolvedFarmId = "55555555-5555-4555-8555-555555555555";
    search = new URLSearchParams(`tab=history&farm=${unresolvedFarmId}`);
    respond({
      ...farmRows,
      "admin/stock-history": { data: [], meta: { page: 1, page_size: 30, total: 0 } },
    });
    view(stock);

    expect(await screen.findByText("Không có biến động khớp bộ lọc.")).toBeVisible();
    await waitFor(() => expect(paths()).toContain(`/api/backend/admin/farms/${unresolvedFarmId}`));
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
    expect(screen.getByRole("combobox", { name: "Trang trại" })).toHaveValue(
      "Trang trại đã chọn (chưa rõ tên)",
    );
    fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
    expect(push).toHaveBeenLastCalledWith(historyHref, { scroll: false });
  },
);

it("opens the batches tab on the first Farm and receives stock for it", async () => {
  search = new URLSearchParams("tab=batches");
  respond(farmRows);
  view(<StockProductDetail productId={productId} />);

  expect(await screen.findByRole("heading", { name: "Cải ngọt" })).toBeVisible();
  expect(screen.getByText(/Có thể bán 10 · Đang giữ cho đơn 0/u)).toBeVisible();
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Tổng quan",
    "Lịch sử kho",
    "Lô hàng",
  ]);
  const picker = screen.getByRole("combobox", { name: "Trại cung cấp" });
  await waitFor(() => expect(picker).toHaveValue("Trang trại A · còn 5"));
  expect(screen.getByRole("link", { name: "Nhập hàng cho Trang trại A" })).toHaveAttribute(
    "href",
    `/stock/receipts/new?farm=${farmId}&product=${productId}&${monthPeriod}`,
  );
  // The Farm comes from the ledger, so only its batches are read on top.
  await waitFor(() =>
    expect(paths()).toContain(`/api/backend/admin/farms/${farmId}/products/${productId}`),
  );
  expect(paths()).not.toContain(`/api/backend/admin/farms/${farmId}`);
  expect(push).not.toHaveBeenCalled();

  fireEvent.click(picker);
  fireEvent.click(await screen.findByRole("option", { name: /^Trang trại B/u }));
  expect(push).toHaveBeenLastCalledWith(
    `/stock/products/${productId}?tab=batches&farm=${farmB.id}`,
    { scroll: false },
  );
});

it("keeps the Farm totals in the ledger tab and opens a Farm's batches from its row", async () => {
  search = new URLSearchParams("history_page=4");
  respond(farmRows);
  view(<StockProductDetail productId={productId} />);

  const total = within((await screen.findByRole("rowheader", { name: "Tổng" })).closest("tr")!);
  const base = `/stock/products/${productId}?tab=history&from=2026-12-01&to=2026-12-31`;
  expect(total.getByRole("link", { name: "3, xem lịch sử hỏng, mất: Tổng" })).toHaveAttribute(
    "href",
    `${base}&type=damaged%2Clost`,
  );
  expect(
    screen.getByRole("link", { name: "1, xem lịch sử hỏng, mất: Trang trại A" }),
  ).toHaveAttribute("href", `${base}&farm=${farmId}&type=damaged%2Clost`);
  expect(screen.getByRole("link", { name: "Trang trại A" })).toHaveAttribute(
    "href",
    `/stock/products/${productId}?history_page=4&tab=batches&farm=${farmId}`,
  );
  expect(screen.queryByRole("link", { name: /^Nhập hàng/u })).not.toBeInTheDocument();
  expect(paths()).toEqual(["/api/backend/admin/stock-ledger"]);

  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  fireEvent.click(await screen.findByRole("combobox", { name: "Trang trại" }));
  fireEvent.click(await screen.findByRole("option", { name: "Trang trại B" }));
  expect(push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  expect(push).toHaveBeenLastCalledWith(`/stock/products/${productId}?farm=${farmB.id}`, {
    scroll: false,
  });
});

it.each([
  {
    label: "Sản phẩm",
    element: <StockList />,
    pathname: "/stock",
    // The stock list counts its default "in stock" filter.
    filter: "Bộ lọc (1)",
    report: { data: [ledgerRow], meta: ledgerMeta },
  },
  {
    label: "Trang trại",
    element: <StockProductDetail productId={productId} />,
    pathname: `/stock/products/${productId}`,
    filter: "Bộ lọc",
    report: farmRows["admin/stock-ledger"],
  },
])(
  "sorts only by $label from its header, preserving history",
  async ({ label, element, pathname, filter, report }) => {
    search = new URLSearchParams("history_page=4");
    respond({ "admin/stock-ledger": report });
    view(element);
    const heading = (name: string) => screen.getByRole("columnheader", { name });
    await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" });
    expect(heading(label)).toHaveAttribute("aria-sort", "ascending");
    expect(
      screen.getAllByRole("columnheader").filter((cell) => within(cell).queryByRole("button")),
    ).toHaveLength(1);
    for (const [name, sort, direction] of [
      [label, "name_desc", "descending"],
      [label, "name_asc", "ascending"],
    ]) {
      const button = within(heading(name)).getByRole("button");
      button.focus();
      fireEvent.click(button);
      const href = `${pathname}?history_page=4${sort === "name_asc" ? "" : "&sort=" + sort}`;
      expect(push).toHaveBeenLastCalledWith(href, { scroll: false });
      act(() => {
        search = new URL(href, "https://admin.test").searchParams;
        listeners.forEach((listener) => listener());
      });
      await waitFor(() => expect(heading(name)).toHaveAttribute("aria-sort", direction));
      expect(within(heading(name)).getByRole("button")).toHaveFocus();
      expect(
        new URL(fetchMock.mock.calls.at(-1)![0], "https://admin.test").searchParams.get("sort"),
      ).toBe(sort);
    }
    expect(paths()).toHaveLength(3);
    // The filter waits for the last read to finish.
    await waitFor(() => expect(screen.getByRole("button", { name: filter })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: filter }));
    expect(screen.queryByRole("combobox", { name: "Sắp xếp" })).not.toBeInTheDocument();
    // Only a counted filter can be cleared: the default In stock counts, every status does not.
    const clear = await screen.findByRole("button", { name: "Xóa bộ lọc" });
    if (filter === "Bộ lọc") expect(clear).toBeDisabled();
    else expect(clear).toBeEnabled();
  },
);

it("keeps filters on sort and keeps the sort on clear", async () => {
  const base = `search=xanh&${monthPeriod}&farm=${farmId}&category_id=ebf1fc7e-b776-4f43-8972-65627b2f65ac`;
  search = new URLSearchParams(`${base}&page=2&history_page=4&sort=name`);
  respond({
    "admin/stock-ledger": { data: [ledgerRow], meta: { ...ledgerMeta, page: 2, total: 31 } },
    [`admin/farms/${farmId}`]: { data: fullFarm },
    "admin/store-categories": { data: [] },
  });
  view(<StockList />);
  const name = await screen.findByRole("columnheader", { name: "Sản phẩm" });
  expect(name).toHaveAttribute("aria-sort", "ascending");
  fireEvent.click(within(name).getByRole("button"));
  expect(push).toHaveBeenLastCalledWith(`/stock?${base}&history_page=4&sort=name_desc`, {
    scroll: false,
  });
  respond({ "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta } });
  navigate(new URL(push.mock.calls.at(-1)![0], "https://admin.test").search);
  expect(await screen.findByRole("columnheader", { name: "Sản phẩm" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (3)" }));
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(push).toHaveBeenLastCalledWith(
    `/stock?search=xanh&${monthPeriod}&sort=name_desc&stock_status=all`,
    {
      scroll: false,
    },
  );
});

it.each([
  { element: <StockList />, pathname: "/stock" },
  {
    element: <StockProductDetail productId={productId} />,
    pathname: `/stock/products/${productId}`,
  },
])(
  "applies a history Farm once while preserving movement type and period in $pathname",
  async ({ element, pathname }) => {
    search = new URLSearchParams(
      "tab=history&from=2026-11-01&to=2026-11-30&type=damaged&page=2&history_page=4",
    );
    fetchMock.mockImplementation(async (input: string) => {
      const url = new URL(input, "https://admin.test");
      const page = Number(url.searchParams.get("page") ?? 1);
      if (url.pathname.endsWith("stock-history"))
        return Response.json({
          data: [
            {
              ...historyEntry,
              farm: url.searchParams.get("farm_id") === farmB.id ? farmB : historyEntry.farm,
            },
          ],
          meta: { page, page_size: 30, total: 120 },
        });
      if (url.pathname.endsWith("stock-ledger"))
        return Response.json({
          ...farmRows["admin/stock-ledger"],
          meta: { ...farmRows["admin/stock-ledger"].meta, page, total: 60 },
        });
      if (url.pathname.endsWith("/farms"))
        return Response.json({
          data: [{ ...fullFarm, ...farmB }],
          meta: { page: 1, page_size: 20, total: 1 },
        });
      return Response.json({ errors: [{ code: "not_found" }] }, { status: 404 });
    });
    const historyReads = () =>
      fetchMock.mock.calls
        .map(([url]) => new URL(url, "https://admin.test"))
        .filter((url) => url.pathname.endsWith("stock-history"));
    view(element);
    await screen.findByText("Dập");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Trang trại" }));
    fireEvent.click(await screen.findByRole("option", { name: "Trang trại B" }));
    expect(historyReads()).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(push).toHaveBeenCalledExactlyOnceWith(
      `${pathname}?tab=history&from=2026-11-01&to=2026-11-30&type=damaged&farm=${farmB.id}`,
      { scroll: false },
    );
    act(() => {
      search = new URL(push.mock.calls[0][0], "https://admin.test").searchParams;
      listeners.forEach((listener) => listener());
    });
    await waitFor(() => expect(historyReads()).toHaveLength(2));
    const next = historyReads()[1].searchParams;
    expect(next.get("page")).toBe("1");
    expect(next.get("farm_id")).toBe(farmB.id);
    expect(next.get("start")).toBe("2026-11-01");
    expect(next.get("end")).toBe("2026-11-30");
    expect(next.get("type")).toBe("damaged");
    expect(await screen.findByText("Dập")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  },
);

it("heads the product with its whole stock and flags units not yet closed", async () => {
  const [row] = farmRows["admin/stock-ledger"].data;
  respond({
    "admin/stock-ledger": {
      data: [{ ...row, unclosed: 2 }],
      meta: {
        ...ledgerMeta,
        summary: {
          product,
          totals: [{ unit, ...numbers, unclosed: 2 }],
          // Other Farms and an order hold not placed at a Farm count too.
          stock: { reserved: 4, sellable: 9 },
        },
      },
    },
  });
  view(<StockProductDetail productId={productId} />);

  expect(await screen.findByText(/Có thể bán 9 · Đang giữ cho đơn 4/u)).toBeVisible();
  const note = "2 còn trong lô đã đóng, chưa được ghi giảm. Lệnh đóng lô hằng đêm sẽ chốt số này.";
  expect(screen.getAllByRole("img", { name: note })).toHaveLength(2);
});

it("keeps stock of an earlier unit on its own row and total", async () => {
  // The product was sold by weight before; that Farm still has a row for it.
  const kg = { sale_mode: "weight", unit_size: "1.000", unit_label_vi: "kg", unit_label_en: "kg" };
  const earlier = { ...numbers, received: 2000, sold: 0, expired: 0, damaged: 0, closing: 0 };
  search = new URLSearchParams("tab=batches");
  respond({
    "admin/stock-ledger": {
      data: [
        { ...ledgerRow, product: undefined, farm },
        { ...ledgerRow, ...earlier, unit: kg, product: undefined, farm, sellable: 0 },
      ],
      meta: {
        ...ledgerMeta,
        total: 2,
        summary: {
          product,
          totals: [
            { unit, ...numbers },
            { unit: kg, ...earlier },
          ],
        },
      },
    },
  });
  view(<StockProductDetail productId={productId} />);

  expect(await screen.findByRole("heading", { name: "Cải ngọt" })).toBeVisible();
  // One Farm in the picker, with the stock of its current unit.
  const picker = screen.getByRole("combobox", { name: "Trại cung cấp" });
  await waitFor(() => expect(picker).toHaveValue("Trang trại A · còn 5"));
  fireEvent.click(picker);
  expect(await screen.findAllByRole("option", { name: /^Trang trại A/u })).toHaveLength(1);

  search = new URLSearchParams();
  cleanup();
  view(<StockProductDetail productId={productId} />);
  expect(await screen.findByRole("rowheader", { name: "Tổng (bó)" })).toBeVisible();
  const kgTotal = within(screen.getByRole("rowheader", { name: "Tổng (kg)" }).closest("tr")!);
  expect(kgTotal.getByText("2 kg")).toBeVisible();
  expect(screen.getByText("Đơn vị cũ: kg")).toBeVisible();
});

it("filters history by Farm, keeps the page period on tab change and drops the Farm", async () => {
  search = new URLSearchParams(`tab=history&farm=${farmId}&from=2026-11-01&to=2026-11-30`);
  respond({
    ...farmRows,
    "admin/stock-history": { data: [historyEntry], meta: { page: 1, page_size: 30, total: 1 } },
  });
  view(<StockProductDetail productId={productId} />);

  expect(await screen.findByText("Dập")).toBeVisible();
  const history = fetchMock.mock.calls
    .map(([url]) => new URL(url, "https://admin.test"))
    .find((url) => url.pathname.endsWith("stock-history"))!;
  expect(history.searchParams.get("farm_id")).toBe(farmId);
  expect(history.searchParams.get("start")).toBe("2026-11-01");
  // One period picker above the tabs, shown as such rather than as a history badge.
  expect(screen.getByRole("radio", { name: "Tháng trước" })).toBeChecked();
  expect(screen.queryByRole("button", { name: /^Bỏ lọc 01\/11/u })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Bộ lọc (1)" })).toBeVisible();
  expect(screen.queryByText("Đang lọc:")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
  expect(screen.getByRole("combobox", { name: "Trang trại" })).toHaveValue("Trang trại A");
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(push).toHaveBeenLastCalledWith(
    `/stock/products/${productId}?tab=history&from=2026-11-01&to=2026-11-30`,
    { scroll: false },
  );
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));

  fireEvent.click(screen.getByRole("tab", { name: "Tổng quan" }));
  expect(push).toHaveBeenLastCalledWith(
    `/stock/products/${productId}?from=2026-11-01&to=2026-11-30`,
    { scroll: false },
  );
});

it("opens the Farm from the URL and names it on the receipt action", async () => {
  search = new URLSearchParams(`tab=batches&farm=${farmB.id}`);
  respond(farmRows);
  view(<StockProductDetail productId={productId} />);

  const picker = await screen.findByRole("combobox", { name: "Trại cung cấp" });
  await waitFor(() => expect(picker).toHaveValue("Trang trại B · còn 5"));
  expect(screen.getByRole("link", { name: "Nhập hàng cho Trang trại B" })).toHaveAttribute(
    "href",
    `/stock/receipts/new?farm=${farmB.id}&product=${productId}&${monthPeriod}`,
  );
  await waitFor(() =>
    expect(paths()).toContain(`/api/backend/admin/farms/${farmB.id}/products/${productId}`),
  );
  expect(paths().filter((path) => path.endsWith("stock-ledger"))).toHaveLength(1);
  expect(paths()).not.toContain(`/api/backend/admin/farms/${farmB.id}`);
});

it("keeps a Farm linked before its first batch in the picker after switching Farms", async () => {
  const farmC = {
    id: "55555555-5555-4555-8555-555555555555",
    name_vi: "Trang trại C",
    name_en: "Farm C",
  };
  // Farm C supplies the product but has no batch, so it has no ledger row.
  search = new URLSearchParams(`tab=batches&farm=${farmId}`);
  respond({
    "admin/stock-ledger": {
      ...farmRows["admin/stock-ledger"],
      meta: {
        ...farmRows["admin/stock-ledger"].meta,
        summary: {
          ...farmRows["admin/stock-ledger"].meta.summary,
          farms: [
            { ...farm, supplying: true, stock: 5 },
            { ...farmB, supplying: true, stock: 0 },
            { ...farmC, supplying: true, stock: 0 },
          ],
        },
      },
    },
  });
  view(<StockProductDetail productId={productId} />);

  const picker = await screen.findByRole("combobox", { name: "Trại cung cấp" });
  await waitFor(() => expect(picker).toHaveValue("Trang trại A · còn 5"));
  fireEvent.click(picker);
  expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
    "Trang trại A · còn 5",
    "Trang trại B · còn 0",
    "Trang trại C · còn 0",
  ]);
  fireEvent.click(screen.getByRole("option", { name: "Trang trại C · còn 0" }));
  expect(push).toHaveBeenLastCalledWith(
    `/stock/products/${productId}?tab=batches&farm=${farmC.id}`,
    { scroll: false },
  );
  // The picker names Farm C from the ledger, without reading the Farm itself.
  expect(paths()).not.toContain(`/api/backend/admin/farms/${farmC.id}`);
});

it("names an earlier pack size by its size even when the current size is on another page", async () => {
  respond({
    "admin/stock-ledger": {
      data: [
        {
          ...ledgerRow,
          product: { ...product, unit_size: "0.750" },
          unit: { ...unit, unit_size: "0.500" },
        },
      ],
      meta: { ...ledgerMeta, total: 1 },
    },
  });
  view(<StockList />);

  // Only the earlier size is on this page; the product's current size still tells them apart.
  expect(await screen.findByText(/Đơn vị cũ: bó, cỡ 0,5$/)).toBeVisible();
});

it("names two pack sizes that share a label by their size", async () => {
  respond({
    "admin/stock-ledger": {
      data: [
        {
          ...ledgerRow,
          product: { ...product, unit_size: "0.750" },
          unit: { ...unit, unit_size: "0.500" },
        },
        {
          ...ledgerRow,
          product: { ...product, unit_size: "0.750" },
          unit: { ...unit, unit_size: "0.750" },
        },
      ],
      meta: { ...ledgerMeta, total: 2 },
    },
  });
  view(<StockList />);

  // The row in the earlier size says which one it is; the current size needs no note.
  expect(await screen.findByText(/Đơn vị cũ: bó, cỡ 0,5$/)).toBeVisible();
  expect(screen.queryByText(/cỡ 0,75/)).not.toBeInTheDocument();
});

it("shows a receipt without a recorded actor as unknown, not as the system", async () => {
  search = new URLSearchParams("tab=history");
  const receipt = {
    ...historyEntry,
    id: historyEntry.id.replace("damaged", "receipt"),
    type: "receipt",
    quantity: 10,
    reason: "",
    actor: null,
  };
  const expired = {
    ...historyEntry,
    id: historyEntry.id.replace("damaged", "expired").slice(0, -1) + "8",
    type: "expired",
    reason: "",
    actor: null,
  };
  respond({
    "admin/stock-history": { data: [receipt, expired], meta: { page: 1, page_size: 30, total: 2 } },
  });
  view(<StockList />);

  const rows = await screen.findAllByRole("row");
  const actors = rows.slice(1).map((row) => row.lastElementChild?.textContent);
  expect(actors).toEqual(["—", "Hệ thống"]);
});

it("shows a deleted order's code as plain text and its deletion as a return", async () => {
  search = new URLSearchParams("tab=history");
  const order = { id: farmId, reference_code: "DH1024", deleted: true };
  const sale = {
    ...historyEntry,
    id: historyEntry.id.replace("damaged", "sale"),
    type: "sale",
    reason: "",
    cause: null,
    order,
  };
  const back = {
    ...historyEntry,
    id: historyEntry.id.replace("damaged", "return").slice(0, -1) + "8",
    type: "return",
    quantity: 3,
    reason: "",
    cause: "order_deleted",
    order,
  };
  const returned = { ...back, id: back.id.slice(0, -1) + "9", cause: "order_returned" };
  respond({
    "admin/stock-history": {
      data: [sale, back, returned],
      meta: { page: 1, page_size: 30, total: 3 },
    },
  });
  view(<StockList />);

  expect(await screen.findByText("Hoàn do xóa đơn")).toBeVisible();
  expect(screen.getByText("Khách trả hàng")).toBeVisible();
  expect(screen.getAllByText("DH1024 (đã xóa)")).toHaveLength(3);
  expect(screen.queryByRole("link", { name: /DH1024/ })).not.toBeInTheDocument();
});

it("does not page a new filter by the previous filter's page count", async () => {
  respond({ "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta } });
  view(<StockList />);
  await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" });

  // The new filter's page 2 is still loading; the old result had one page.
  fetchMock.mockImplementation(() => new Promise(() => {}));
  search = new URLSearchParams("search=xanh&page=2");
  listeners.forEach((listener) => listener());
  await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(push).not.toHaveBeenCalled();
});

it("reuses the selected Farm option without an extra draft label request", async () => {
  respond({
    "admin/store-categories": { data: [] },
    "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta },
    "admin/farms": { data: [fullFarm], meta: { page: 1, page_size: 20, total: 1 } },
  });
  view(<StockList />);
  await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
  await waitFor(() => expect(screen.getByRole("dialog", { name: "Bộ lọc (1)" })).toHaveFocus());
  expect(paths()).not.toContain("/api/backend/admin/farms");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("combobox", { name: "Trang trại" }));
  const option = await screen.findByRole("option", { name: "Trang trại A" });
  await act(async () => fireEvent.click(option));
  expect(screen.getByRole("combobox", { name: "Trang trại" })).toHaveValue("Trang trại A");
  expect(push).not.toHaveBeenCalled();
  expect(paths()).toEqual([
    "/api/backend/admin/stock-ledger",
    "/api/backend/admin/store-categories",
    "/api/backend/admin/farms",
  ]);
});

it("keeps the rows without a loading line while the ledger refreshes", async () => {
  respond({
    "admin/store-categories": { data: [] },
    "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta },
  });
  view(<StockList />);
  const table = await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" });
  const pending = deferred<Response>();
  fetchMock.mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByRole("button", { name: "Tải lại" }));
  await waitFor(() => expect(table).toHaveAttribute("aria-busy", "true"));
  // The refresh button alone shows the request, as on the other lists.
  expect(table).toBeVisible();
  expect(screen.queryByText("Đang tải sổ kho…")).not.toBeInTheDocument();
  await act(async () => pending.resolve(Response.json({ data: [ledgerRow], meta: ledgerMeta })));
});

it("cannot change a draft through an already-open Farm menu during background refresh", async () => {
  respond({
    "admin/store-categories": { data: [] },
    "admin/farms": { data: [fullFarm], meta: { page: 1, page_size: 20, total: 1 } },
    "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta },
  });
  let refresh!: () => void;
  function BackgroundRefresh() {
    const client = useQueryClient();
    refresh = () => {
      void client.invalidateQueries({ queryKey: stockReportKey });
    };
    return null;
  }
  view(
    <>
      <StockList />
      <BackgroundRefresh />
    </>,
  );
  await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
  const picker = screen.getByRole("combobox", { name: "Trang trại" });
  fireEvent.click(picker);
  const option = await screen.findByRole("option", { name: "Trang trại A" });
  const pending = deferred<Response>();
  fetchMock.mockReturnValueOnce(pending.promise);
  act(refresh);
  await waitFor(() =>
    expect(screen.getByRole("table", { name: "Bảng nhập – xuất – tồn" })).toHaveAttribute(
      "aria-busy",
      "true",
    ),
  );
  // This option was already open before the native fieldset became disabled.
  fireEvent.click(option);
  expect(picker).toHaveValue("");
  await act(async () => pending.resolve(Response.json({ data: [ledgerRow], meta: ledgerMeta })));
  expect(screen.getByRole("button", { name: "Áp dụng" })).toBeDisabled();
  expect(push).not.toHaveBeenCalled();
});

it("does not reload the Farm list on window focus once the picker is closed", async () => {
  const { focusManager } = await import("@tanstack/react-query");
  respond({ "admin/farms": { data: [farm], meta: { page: 1, page_size: 20, total: 1 } } });
  view(<StockFarmSelect label="Trang trại" onChange={vi.fn()} />);
  const picker = screen.getByRole("combobox", { name: "Trang trại" });
  fireEvent.click(picker);
  await waitFor(() => expect(paths()).toContain("/api/backend/admin/farms"));
  fireEvent.keyDown(picker, { key: "Escape" });
  const reads = fetchMock.mock.calls.length;
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(fetchMock.mock.calls.length).toBe(reads);
  focusManager.setFocused(undefined);
});

it("refreshes the stock screens when supply links change", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  const { invalidateFarmProductLinks } = await import("@/lib/farm-supply-query");
  const { stockReportKey } = await import("@/lib/stock-ledger-api");
  const client = new QueryClient();
  const key = [...stockReportKey, "ledger", {}];
  client.setQueryData(key, { data: [] });
  invalidateFarmProductLinks(client, farmId, [productId], true);
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});

it("does not show the previous filter's rows while the new filter loads", async () => {
  respond({ "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta } });
  view(<StockList />);
  expect(await screen.findByRole("link", { name: "Cải ngọt" })).toBeVisible();

  // Farm B is still loading: Farm A's numbers must not link into Farm B's history.
  fetchMock.mockImplementation(() => new Promise(() => {}));
  search = new URLSearchParams(`farm=${farmId}`);
  listeners.forEach((listener) => listener());
  await waitFor(() =>
    expect(screen.queryByRole("link", { name: "Cải ngọt" })).not.toBeInTheDocument(),
  );
});

it("shows a weight below zero with its sign before the kilograms", async () => {
  const kg = { sale_mode: "weight", unit_size: "1.000", unit_label_vi: "kg", unit_label_en: "kg" };
  respond({
    "admin/stock-ledger": {
      data: [
        {
          ...ledgerRow,
          product: { ...product, sale_mode: "weight", unit_label_vi: "kg", unit_label_en: "kg" },
          unit: kg,
          opening: -500,
          received: 0,
          sold: 0,
          returned: 0,
          expired: 0,
          damaged: 0,
          lost: 734,
          closing: -1234,
          sellable: 0,
        },
      ],
      meta: ledgerMeta,
    },
  });
  view(<StockList />);
  const table = within(await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" }));
  expect(table.getByText("-0,5 kg")).toBeVisible();
  expect(table.getByText("-1,234 kg")).toBeVisible();
});

it("does not offer to receive stock at a Farm that removed the product", async () => {
  search = new URLSearchParams(`tab=batches&farm=${farmB.id}`);
  respond({
    "admin/stock-ledger": {
      ...farmRows["admin/stock-ledger"],
      meta: {
        ...farmRows["admin/stock-ledger"].meta,
        summary: {
          ...farmRows["admin/stock-ledger"].meta.summary,
          farms: [
            { ...farm, supplying: true, stock: 5 },
            { ...farmB, supplying: false, stock: 0 },
          ],
        },
      },
    },
  });
  view(<StockProductDetail productId={productId} />);

  const receive = await screen.findByRole("button", { name: "Nhập hàng cho Trang trại B" });
  // No text squeezed into the toolbar: the reason shows as a toast on click.
  expect(screen.queryByText(/đã gỡ sản phẩm này/u)).toBeNull();
  fireEvent.click(receive);
  expect(
    await screen.findByText("Trang trại B đã gỡ sản phẩm này nên không nhập hàng được."),
  ).toBeVisible();
  expect(screen.queryByRole("link", { name: /Nhập hàng/u })).toBeNull();
});

it("applies a category to the ledger and history, then clears it from history", async () => {
  const categoryId = "ebf1fc7e-b776-4f43-8972-65627b2f65ac";
  search = new URLSearchParams("search=xanh&history_page=3");
  respond({
    "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta },
    "admin/stock-history": { data: [historyEntry], meta: { page: 1, page_size: 30, total: 1 } },
    "admin/store-categories": {
      data: [
        {
          id: categoryId,
          slug: "rau",
          parent_id: null,
          depth: 1,
          sort_order: 0,
          product_count: 1,
          is_active: true,
          has_children: false,
          translations: [{ locale: "vi", name: "Rau", description: "" }],
        },
      ],
    },
  });
  const navigate = () =>
    act(() => {
      search = new URL(push.mock.calls.at(-1)![0], "https://admin.test").searchParams;
      listeners.forEach((listener) => listener());
    });
  const filtered = (path: string) =>
    fetchMock.mock.calls.some(([url]) => {
      const request = new URL(url, "https://admin.test");
      return (
        request.pathname.endsWith(path) && request.searchParams.get("category_id") === categoryId
      );
    });
  view(<StockList />);
  await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
  const category = screen.getByRole("combobox", { name: "Danh mục" });
  await waitFor(() => expect(category).toBeEnabled());
  selectOption(category, categoryId);
  expect(push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  expect(push).toHaveBeenLastCalledWith(`/stock?search=xanh&category_id=${categoryId}`, {
    scroll: false,
  });
  navigate();
  await waitFor(() => expect(filtered("stock-ledger")).toBe(true));
  fireEvent.click(screen.getByRole("tab", { name: "Lịch sử kho" }));
  navigate();
  await screen.findByText("Dập");
  expect(filtered("stock-history")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(push).toHaveBeenLastCalledWith("/stock?search=xanh&tab=history", { scroll: false });
});

it("explains an empty ledger when a saved category no longer exists and lets users remove it", async () => {
  search = new URLSearchParams("category_id=ebf1fc7e-b776-4f43-8972-65627b2f65ac&search=rau");
  respond({
    "admin/stock-ledger": {
      data: [],
      meta: { ...ledgerMeta, total: 0 },
    },
    "admin/store-categories": { data: [] },
  });
  view(<StockList />);
  expect(await screen.findByText("Không có biến động khớp bộ lọc.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (2)" }));
  expect(await screen.findByText("Danh mục đã chọn không còn trong danh sách.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(push).toHaveBeenLastCalledWith("/stock?search=rau&stock_status=all", { scroll: false });
});

it.each([
  ["stock", "error"],
  ["history", "error"],
  ["stock", "offline"],
  ["history", "offline"],
])("clears just the category draft on %s when options are unavailable (%s)", async (tab, mode) => {
  const base = `farm=${farmId}&${monthPeriod}&${tab === "history" ? "tab=history&type=damaged" : "search=xanh&sort=name"}`;
  search = new URLSearchParams(`${base}&category_id=ebf1fc7e-b776-4f43-8972-65627b2f65ac`);
  respond({
    [`admin/farms/${farmId}`]: { data: fullFarm },
    "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta },
    "admin/stock-history": { data: [historyEntry], meta: { page: 1, page_size: 30, total: 1 } },
  });
  view(<StockList />);
  if (tab === "stock") await screen.findByRole("link", { name: "Cải ngọt" });
  else await screen.findByText("Dập");
  if (mode === "offline") act(() => onlineManager.setOnline(false));
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (3)" }));
  if (mode === "offline") {
    expect(await screen.findByText("Đang chờ kết nối mạng.")).toBeVisible();
    expect(paths()).not.toContain("/api/backend/admin/store-categories");
  }
  fireEvent.click(await screen.findByRole("button", { name: "Bỏ lọc danh mục" }));
  expect(push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  expect(push).toHaveBeenCalledExactlyOnceWith(`/stock?${base}`, { scroll: false });
});

it("uses unfiltered rows once for older Core and never totals a filtered placeholder", async () => {
  search = new URLSearchParams(`farm=${farmId}`);
  const all = farmRows["admin/stock-ledger"];
  const filtered = { data: [all.data[0]], meta: { ...all.meta, total: 1 } };
  fetchMock.mockImplementation(async (input: string) =>
    Response.json(
      new URL(input, "https://admin.test").searchParams.has("farm_id") ? filtered : all,
    ),
  );
  view(<StockProductDetail productId={productId} />);
  await screen.findByText(/Có thể bán 10/);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  navigate(`farm=${farmId}&sort=name_desc`);
  await screen.findByRole("table");
  expect(screen.getByText(/Có thể bán 10/)).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(3);

  const pending = deferred<Response>();
  fetchMock.mockReturnValueOnce(pending.promise);
  navigate("sort=name_desc");
  expect(screen.queryByText(/Có thể bán 5/)).toBeNull();
  await act(async () => pending.resolve(Response.json(all)));
  expect(await screen.findByText(/Có thể bán 10/)).toBeVisible();
});

it("keeps the scrolled table in view and ignores a late response after Back", async () => {
  const report = { data: [ledgerRow], meta: ledgerMeta };
  const pending = deferred<Response>();
  respond({ "admin/stock-ledger": report });
  view(<StockList />, "en");
  const sortByName = await screen.findByRole("button", { name: "Product" });
  const region = screen.getByRole("region", { name: /ledger/i });
  region.scrollLeft = 250;
  fetchMock.mockReturnValueOnce(pending.promise);
  fireEvent.click(sortByName);
  expect(push).toHaveBeenLastCalledWith("/stock?sort=name_desc", { scroll: false });
  navigate("sort=name_desc");
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("link", { name: "Choy sum" })).toBeNull();
  navigate("");
  await screen.findByRole("link", { name: "Choy sum" });
  await act(async () =>
    pending.resolve(
      Response.json({
        ...report,
        data: [{ ...ledgerRow, product: { ...product, name_en: "Stale" } }],
      }),
    ),
  );
  expect(screen.queryByText("Stale")).toBeNull();
  expect(screen.getByRole("columnheader", { name: "Product" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  expect(screen.getByRole("region", { name: /ledger/i }).scrollLeft).toBe(250);
});

it("shares whole-product stock with the table when applying a Farm and changing sort", async () => {
  const report = (sellable: number, data = farmRows["admin/stock-ledger"].data) => ({
    data,
    meta: {
      ...ledgerMeta,
      total: data.length,
      summary: {
        product,
        totals: data.length ? [{ unit, ...numbers }] : [],
        stock: { sellable, reserved: 0 },
        farms: [
          { ...farm, supplying: true, stock: 5 },
          { ...farmB, supplying: true, stock: sellable - 5 },
        ],
      },
    },
  });
  search = new URLSearchParams("sort=name");
  respond({ "admin/stock-ledger": report(10) });
  view(<StockProductDetail productId={productId} />);
  await screen.findByText(/Có thể bán 10/);
  const [row] = farmRows["admin/stock-ledger"].data;
  respond({ "admin/stock-ledger": report(9, [row]) });
  navigate(`sort=name&farm=${farmId}`);
  await screen.findByText(/Có thể bán 9/);
  expect(screen.queryByText(farmB.name_vi)).toBeNull();
  respond({ "admin/stock-ledger": report(8, [row]) });
  navigate(`sort=name_desc&farm=${farmId}`);
  await screen.findByText(/Có thể bán 8/);
  expect(screen.getByRole("columnheader", { name: "Trang trại" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  expect(
    fetchMock.mock.calls.map(([url]) =>
      new URL(url, "https://admin.test").searchParams.get("farm_id"),
    ),
  ).toEqual([null, farmId, farmId]);
  respond({ "admin/stock-ledger": report(7, []) });
  navigate(`sort=name_asc&farm=${farmId}`);
  await screen.findByText(/Có thể bán 7/);
  expect(screen.queryByRole("table")).toBeNull();
});

it("waits offline without showing old rows and loads the requested sort on reconnect", async () => {
  respond({ "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta } });
  view(<StockList />);
  fireEvent.click(await screen.findByRole("button", { name: "Sản phẩm" }));
  act(() => onlineManager.setOnline(false));
  navigate(new URL(push.mock.calls.at(-1)![0], "https://admin.test").search);
  expect(await screen.findByText("Đang chờ kết nối mạng.")).toBeVisible();
  expect(screen.queryByText(product.name_vi)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  act(() => onlineManager.setOnline(true));
  expect(await screen.findByRole("columnheader", { name: "Sản phẩm" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  expect(screen.getByText(product.name_vi)).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

const ledgerStatuses = () =>
  fetchMock.mock.calls
    .map(([url]) => new URL(url, "https://admin.test"))
    .filter((url) => url.pathname.endsWith("stock-ledger"))
    .map((url) => url.searchParams.get("stock_status"));

async function chooseStockStatus(current: string, next: string) {
  fireEvent.click(await screen.findByRole("button", { name: current }));
  fireEvent.click(screen.getByRole("combobox", { name: "Tình trạng hàng" }));
  fireEvent.click(await screen.findByRole("option", { name: next }));
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
}

it("lists products in stock by default and applies another stock status from page 1", async () => {
  search = new URLSearchParams("page=3");
  respond({
    "admin/store-categories": { data: [] },
    "admin/stock-ledger": { data: [ledgerRow], meta: { ...ledgerMeta, page: 3, total: 90 } },
  });
  view(<StockList />);
  await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" });
  expect(ledgerStatuses()).toEqual(["in_stock"]);

  await chooseStockStatus("Bộ lọc (1)", "Hết hàng");
  expect(push).toHaveBeenLastCalledWith("/stock?stock_status=out_of_stock", { scroll: false });
});

it("counts no filter for every status and clears from in stock to every status", async () => {
  respond({
    "admin/store-categories": { data: [] },
    "admin/stock-ledger": { data: [ledgerRow], meta: ledgerMeta },
  });
  view(<StockList />);
  await screen.findByRole("table", { name: "Bảng nhập – xuất – tồn" });

  await chooseStockStatus("Bộ lọc (1)", "Tất cả");
  expect(push).toHaveBeenLastCalledWith("/stock?stock_status=all", { scroll: false });
  navigate("stock_status=all");
  await waitFor(() => expect(ledgerStatuses()).toEqual(["in_stock", "all"]));
  await waitFor(() => expect(screen.getByRole("button", { name: "Bộ lọc" })).toBeEnabled());

  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  expect(screen.getByRole("button", { name: "Xóa bộ lọc" })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

  // The default In stock counts as one filter, which the toolbar shortcut clears.
  navigate("");
  await waitFor(() => expect(screen.getByRole("button", { name: "Bộ lọc (1)" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc (1)" }));
  expect(push).toHaveBeenLastCalledWith("/stock?stock_status=all", { scroll: false });
});

it.each([
  { params: "", empty: "Không có biến động khớp bộ lọc." },
  { params: "stock_status=all", empty: "Không có biến động kho trong kỳ này." },
])("explains an empty stock list for '$params'", async ({ params, empty }) => {
  search = new URLSearchParams(params);
  respond({ "admin/stock-ledger": { data: [], meta: { ...ledgerMeta, total: 0 } } });
  view(<StockList />);

  expect(await screen.findByText(empty)).toBeVisible();
});

it("neither filters nor offers the stock status on one product's screen", async () => {
  search = new URLSearchParams("stock_status=out_of_stock");
  respond(farmRows);
  view(<StockProductDetail productId={productId} />);
  await screen.findByRole("heading", { name: "Cải ngọt" });

  expect(ledgerStatuses()).toEqual([null]);
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  expect(screen.getByRole("combobox", { name: "Trang trại" })).toBeVisible();
  expect(screen.queryByRole("combobox", { name: "Tình trạng hàng" })).not.toBeInTheDocument();
});
