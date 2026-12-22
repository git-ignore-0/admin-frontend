import { beforeEach, expect, it, vi } from "vitest";

import { listFarmStockBatches } from "@/lib/farms-api";
import { validateStockBatchDates } from "@/lib/farm-stock";
import { listStockHistory, listStockLedger, unitKey } from "@/lib/stock-ledger-api";
import {
  readStockHistoryView,
  readStockFarm,
  readStockLedgerView,
  readStockTab,
  readStockReceiptPeriod,
  stockReceiptHref,
  stockPeriodForPreset,
  stockPeriodPreset,
  withStockParams,
  isValidStockPeriod,
} from "@/lib/stock-ledger-navigation";
import {
  farm,
  farmId,
  historyEntry,
  ledgerMeta,
  ledgerRow,
  numbers,
  product,
  productId,
  summary,
  unit,
} from "@/tests/stock-ledger-fixtures";

const key = "77777777-7777-4777-8777-777777777777";
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
beforeEach(() => fetchMock.mockReset());

it("reads Farm history with every filter in the query and checks each row", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json({ data: [historyEntry], meta: { page: 2, page_size: 30, total: 31 } }),
  );
  const page = await listStockHistory({
    farmId,
    productId,
    types: ["damaged", "lost"],
    period: { start: "2026-12-01", end: "2026-12-31" },
    page: 2,
  });
  expect(page.data[0].reason).toBe("Dập");
  expect(fetchMock.mock.calls[0][0]).toBe(
    `/api/backend/admin/stock-history?page=2&farm_id=${farmId}&product_id=${productId}` +
      "&type=damaged%2Clost&start=2026-12-01&end=2026-12-31",
  );
  expect(new Headers(fetchMock.mock.calls[0][1].headers).get("X-NFV-Commerce-Contract")).toBe("2");

  for (const entry of [
    { ...historyEntry, quantity: 3 },
    { ...historyEntry, id: `sale:${key}` },
    { ...historyEntry, type: "sale", id: `sale:${key}` },
    { ...historyEntry, farm: { ...farm, id: productId } },
  ]) {
    fetchMock.mockResolvedValueOnce(
      Response.json({ data: [entry], meta: { page: 1, page_size: 30, total: 1 } }),
    );
    await expect(listStockHistory({ farmId, types: ["damaged"], page: 1 })).rejects.toThrow(
      "invalid_response",
    );
  }
});

it("reads deleted orders and deletion returns, and history from a Core without them", async () => {
  const order = { id: farmId, reference_code: "DH1024", deleted: true };
  const back = {
    ...historyEntry,
    id: historyEntry.id.replace("damaged", "return"),
    type: "return",
    quantity: 3,
    reason: "",
    order,
  };
  fetchMock.mockResolvedValueOnce(
    Response.json({
      data: [{ ...back, cause: "order_deleted" }, historyEntry],
      meta: { page: 1, page_size: 30, total: 2 },
    }),
  );
  const page = await listStockHistory({ page: 1 });
  expect(page.data[0]).toMatchObject({ cause: "order_deleted", order: { deleted: true } });
  fetchMock.mockResolvedValueOnce(
    Response.json({
      data: [{ ...back, cause: "order_returned" }],
      meta: { page: 1, page_size: 30, total: 1 },
    }),
  );
  await expect(listStockHistory({ page: 1 })).resolves.toMatchObject({
    data: [{ cause: "order_returned" }],
  });
  // An older Core sends neither field.
  expect(page.data[1]).toMatchObject({ cause: null, order: null });

  for (const entry of [
    { ...back, cause: "other" },
    { ...back, order: { ...order, deleted: "yes" } },
  ]) {
    fetchMock.mockResolvedValueOnce(
      Response.json({ data: [entry], meta: { page: 1, page_size: 30, total: 1 } }),
    );
    await expect(listStockHistory({ page: 1 })).rejects.toThrow("invalid_response");
  }
});

it("reads the history of every Farm and product without a scope", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json({ data: [historyEntry], meta: { page: 1, page_size: 30, total: 1 } }),
  );
  await expect(listStockHistory({ page: 1 })).resolves.toMatchObject({ data: [historyEntry] });
  expect(fetchMock.mock.lastCall?.[0]).toBe("/api/backend/admin/stock-history?page=1");
});

it("reads ledger pages with product counts or Farm totals", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ data: [ledgerRow], meta: ledgerMeta }));
  const products = await listStockLedger({
    start: "2026-12-01",
    end: "2026-12-31",
    group: "product",
    farmId,
    stockStatus: "in_stock",
    search: "cải",
    sort: "name_asc",
    page: 1,
  });
  expect(products.meta.summary).toEqual(summary);
  expect(fetchMock.mock.calls[0][0]).toBe(
    "/api/backend/admin/stock-ledger?start=2026-12-01&end=2026-12-31&group=product&sort=name_asc" +
      `&page=1&farm_id=${farmId}&search=c%E1%BA%A3i&stock_status=in_stock`,
  );

  const farmRow = { ...ledgerRow, product: undefined, farm };
  fetchMock.mockResolvedValueOnce(
    Response.json({
      data: [farmRow],
      meta: { ...ledgerMeta, summary: { product, totals: [{ unit, ...numbers }] } },
    }),
  );
  const farms = await listStockLedger({
    start: "2026-12-01",
    end: "2026-12-31",
    group: "farm",
    productId,
    search: "",
    sort: "name_asc",
    page: 1,
  });
  expect(farms.meta.summary.product.id).toBe(productId);
  expect(farms.meta.summary.totals[0].unit).toEqual(unit);

  // The product header reads the whole product, and rows may carry units not yet closed.
  const current = {
    product,
    totals: [{ unit, ...numbers, unclosed: 2 }],
    stock: { reserved: 4, sellable: 9 },
  };
  fetchMock.mockResolvedValueOnce(
    Response.json({
      data: [{ ...farmRow, unclosed: 2 }],
      meta: { ...ledgerMeta, summary: current },
    }),
  );
  const now = await listStockLedger({
    start: "2026-12-01",
    end: "2026-12-31",
    group: "farm",
    productId,
    search: "",
    sort: "name_asc",
    page: 1,
  });
  expect(now.meta.summary.stock).toEqual({ reserved: 4, sellable: 9 });
  expect(now.data[0].unclosed).toBe(2);

  // The product's overview narrowed to one Farm sends it and accepts only its rows.
  const narrowed = {
    start: "2026-12-01",
    end: "2026-12-31",
    group: "farm" as const,
    productId,
    farmId,
    search: "",
    sort: "name_asc" as const,
    page: 1,
  };
  const farmMeta = { ...ledgerMeta, summary: { product, totals: [{ unit, ...numbers }] } };
  fetchMock.mockResolvedValueOnce(Response.json({ data: [farmRow], meta: farmMeta }));
  expect((await listStockLedger(narrowed)).data.map((row) => row.farm?.id)).toEqual([farmId]);
  expect(fetchMock.mock.lastCall?.[0]).toBe(
    "/api/backend/admin/stock-ledger?start=2026-12-01&end=2026-12-31&group=farm&sort=name_asc" +
      `&page=1&farm_id=${farmId}&product_id=${productId}`,
  );
  fetchMock.mockResolvedValueOnce(
    Response.json({ data: [{ ...farmRow, farm: { ...farm, id: key } }], meta: farmMeta }),
  );
  await expect(listStockLedger(narrowed)).rejects.toThrow("invalid_response");

  // Rows and totals must name their unit; numbers of different units are never merged.
  for (const [data, summary] of [
    [[{ ...farmRow, unit: undefined }], { product, totals: [{ unit, ...numbers }] }],
    [[farmRow], { product, ...numbers }],
    [[farmRow], { product, totals: [{ ...numbers }] }],
    [[{ ...farmRow, unclosed: -1 }], { product, totals: [] }],
    [[farmRow], { product, totals: [{ unit, ...numbers, unclosed: "2" }] }],
    [[farmRow], { product, totals: [], stock: { reserved: 1 } }],
    // Every Farm of the product once, with its current stock.
    [[farmRow], { product, totals: [], farms: [{ ...farm, supplying: true }] }],
    [
      [farmRow],
      {
        product,
        totals: [],
        farms: [
          { ...farm, supplying: true, stock: 1 },
          { ...farm, supplying: false, stock: 0 },
        ],
      },
    ],
  ]) {
    fetchMock.mockResolvedValueOnce(Response.json({ data, meta: { ...ledgerMeta, summary } }));
    await expect(
      listStockLedger({
        start: "2026-12-01",
        end: "2026-12-31",
        group: "farm",
        productId,
        search: "",
        sort: "name_asc",
        page: 1,
      }),
    ).rejects.toThrow("invalid_response");
  }

  for (const meta of [{ ...ledgerMeta, summary: undefined }]) {
    fetchMock.mockResolvedValueOnce(Response.json({ data: [ledgerRow], meta }));
    await expect(
      listStockLedger({
        start: "2026-12-01",
        end: "2026-12-31",
        group: "product",
        search: "",
        sort: "name_asc",
        page: 1,
      }),
    ).rejects.toThrow("invalid_response");
  }
});

it("ignores the waste fields an older Core still sends", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json({
      data: [{ ...ledgerRow, waste_rate: 0.4 }],
      meta: { ...ledgerMeta, high_waste_rate: 0.15, summary: { high_waste: 1 } },
    }),
  );
  const page = await listStockLedger({
    start: "2026-12-01",
    end: "2026-12-31",
    group: "product",
    search: "",
    sort: "name_asc",
    page: 1,
  });
  expect(page.data).toHaveLength(1);
});

it("reads stock URL state with safe defaults and writes only its own parameters", () => {
  const today = "2026-12-05";
  expect(stockPeriodForPreset("month", today)).toEqual({ start: "2026-12-01", end: "2026-12-31" });
  expect(stockPeriodForPreset("previous_month", today)).toEqual({
    start: "2026-11-01",
    end: "2026-11-30",
  });
  expect(stockPeriodForPreset("previous_month", "2026-01-10")).toEqual({
    start: "2025-12-01",
    end: "2025-12-31",
  });
  expect(stockPeriodPreset({ start: "2026-11-01", end: "2026-11-30" }, today)).toBe(
    "previous_month",
  );
  expect(stockPeriodPreset({ start: "2026-11-02", end: "2026-11-30" }, today)).toBe("custom");

  const bad = new URLSearchParams(
    "from=2026-02-30&to=2026-12-01&sort=x&page=-1&type=sale,bad,sale&farm=nope&tab=x",
  );
  expect(readStockLedgerView(bad, today)).toEqual({
    start: "2026-12-01",
    end: "2026-12-31",
    search: "",
    sort: "name_asc",
    page: 1,
  });
  const month = { start: "2026-12-01", end: "2026-12-31" };
  expect(readStockHistoryView(bad, today)).toEqual({ types: ["sale"], period: month, page: 1 });
  expect(readStockFarm(bad)).toBeUndefined();
  expect(readStockTab(bad)).toBe("stock");
  const tooLong = new URLSearchParams("from=2025-01-01&to=2026-12-01");
  expect(readStockHistoryView(tooLong, today).period).toEqual(month);

  const good = new URLSearchParams(
    `from=2026-11-01&to=2026-11-30&farm=${farmId.toUpperCase()}&history_page=3&tab=history`,
  );
  expect(readStockHistoryView(good, today)).toEqual({
    period: { start: "2026-11-01", end: "2026-11-30" },
    page: 3,
  });
  expect(readStockFarm(good)).toBe(farmId);
  expect(readStockTab(good)).toBe("history");

  expect(
    withStockParams(`/stock?search=xanh&page=4&farm=${farmId}`, {
      sort: "name_asc",
      page: 1,
      farmId: null,
      types: ["damaged", "lost"],
      tab: "history",
    }),
  ).toBe("/stock?search=xanh&tab=history&type=damaged%2Clost");
  expect(stockReceiptHref({ farmId, productId })).toBe(
    `/stock/receipts/new?farm=${farmId}&product=${productId}`,
  );
  // The period rides along to the receipt and back, so the new batch shows on return.
  const receipt = stockReceiptHref({
    farmId,
    period: { start: "2027-01-01", end: "2027-01-31" },
  });
  expect(receipt).toBe(`/stock/receipts/new?farm=${farmId}&from=2027-01-01&to=2027-01-31`);
  expect(readStockReceiptPeriod(new URL(receipt, "https://admin.test").searchParams)).toEqual({
    start: "2027-01-01",
    end: "2027-01-31",
  });
  expect(readStockReceiptPeriod(new URLSearchParams("from=2027-02-01&to=2027-01-01"))).toBe(
    undefined,
  );
});

it("asks Core for the batches whose selling days overlap the page period", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ errors: [{ code: "x" }] }, { status: 503 }));
  await expect(
    listFarmStockBatches(
      farmId,
      productId,
      { scope: "current", page: 1, period: { start: "2026-12-01", end: "2026-12-31" } },
      { source: { id: key } as Parameters<typeof listFarmStockBatches>[3]["source"] },
    ),
  ).rejects.toThrow();
  expect(fetchMock.mock.calls[0][0]).toBe(
    `/api/backend/admin/farms/${farmId}/products/${productId}/batches` +
      "?page=1&scope=current&start=2026-12-01&end=2026-12-31",
  );
});

it("reads an opening below zero left by a lowered receipt", async () => {
  // 10 received and sold, then the receipt corrected to 5; the return comes the next day.
  const row = {
    ...ledgerRow,
    opening: -5,
    received: 0,
    sold: 0,
    returned: 10,
    expired: 0,
    damaged: 0,
    closing: 5,
  };
  fetchMock.mockResolvedValueOnce(Response.json({ data: [row], meta: ledgerMeta }));
  const page = await listStockLedger({
    start: "2026-12-02",
    end: "2026-12-02",
    group: "product",
    search: "",
    sort: "name_asc",
    page: 1,
  });
  expect(page.data[0]).toMatchObject({ opening: -5, closing: 5 });
});

it("keeps stock days inside the years Core accepts", () => {
  expect(isValidStockPeriod({ start: "2099-12-31", end: "2099-12-31" })).toBe(true);
  expect(isValidStockPeriod({ start: "2100-01-01", end: "2100-01-01" })).toBe(false);
  expect(isValidStockPeriod({ start: "1999-12-31", end: "2000-01-01" })).toBe(false);
  const dates = (start: string, end: string) =>
    validateStockBatchDates({ start_date: start, end_date: end }, "2026-12-05").errors;
  expect(dates("05/12/2026", "01/01/2100")).toEqual({ end_date: "invalid_date" });
  expect(dates("31/12/1999", "06/12/2026")).toEqual({ start_date: "invalid_date" });
  expect(dates("05/12/2026", "31/12/2099")).toEqual({});
});

it("keys units so labels containing the separator never collide", () => {
  const unit = { sale_mode: "unit" as const, unit_size: "0.5" };
  const a = unitKey({ ...unit, unit_label_vi: "bó|nhỏ", unit_label_en: "bunch" });
  const b = unitKey({ ...unit, unit_label_vi: "bó", unit_label_en: "nhỏ|bunch" });
  expect(a).not.toBe(b);
  // The same size written two ways is still one unit.
  expect(unitKey({ ...unit, unit_label_vi: "bó", unit_label_en: "bunch" })).toBe(
    unitKey({ ...unit, unit_size: "0.500", unit_label_vi: "bó", unit_label_en: "bunch" }),
  );
});

it.each([
  ["name", "name_asc"],
  ["name_asc", "name_asc"],
  ["name_desc", "name_desc"],
  // Bookmarks of the removed waste-rate sort fall back to the name order.
  ["waste", "name_asc"],
  ["waste_asc", "name_asc"],
  ["waste_desc", "name_asc"],
  ["sold_desc", "name_asc"],
] as const)("reads stock sort %s and writes its canonical URL", (raw, expected) => {
  const { sort } = readStockLedgerView(new URLSearchParams({ sort: raw }));
  expect(sort).toBe(expected);
  expect(withStockParams("/stock?sort=name&page=3", { sort, page: 1 })).toBe(
    expected === "name_asc" ? "/stock" : `/stock?sort=${expected}`,
  );
});
