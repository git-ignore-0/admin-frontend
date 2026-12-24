import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StockReceipt } from "@/components/stock-receipt";
import { StockReceiptFarm } from "@/components/stock-receipt-farm";
import { ToastProvider } from "@/components/toast-provider";
import { getFarm, getFarmProduct, listFarmProducts } from "@/lib/farms-api";
import { carryFarmBulkPeriod, farmBulkSupplyProduct } from "@/lib/farm-bulk-draft";
import { farmBulkDraftKey, farmDetailKey } from "@/lib/farm-query";
import { listStockLedger } from "@/lib/stock-ledger-api";
import type { Farm } from "@/lib/types";
import {
  chooseFarm,
  farm,
  farmA,
  farmB,
  farmField,
  farmGone,
  farmSearch,
  ledger,
  newFarm,
  productId,
  source,
} from "@/tests/stock-receipt-fixtures";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => nav.search,
}));
vi.mock("@/lib/farms-api", async (original) => ({
  ...(await original<typeof import("@/lib/farms-api")>()),
  getFarm: vi.fn(),
  getFarmProduct: vi.fn(),
  listFarms: vi.fn(),
  listFarmProducts: vi.fn(),
}));
vi.mock("@/lib/stock-ledger-api", async (original) => {
  const actual = await original<typeof import("@/lib/stock-ledger-api")>();
  const listStockLedger = vi.fn();
  return {
    ...actual,
    listStockLedger,
    // The real query calls the module's own reader, which a mock cannot replace.
    stockLedgerQuery: (filter: Parameters<typeof actual.stockLedgerQuery>[0]) => ({
      queryKey: ["stock-ledger-test", filter],
      queryFn: () => listStockLedger(filter),
    }),
  };
});

// The Farm changes the address alone; jsdom's own location is left as it is.
const replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => undefined);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("opens the receipt screen for one product on the Farms supplying it", async () => {
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B"), farm(farmGone, "Farm Gone", false)]);
  render(
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>
        <StockReceiptFarm productId={productId} farmId={farmB} />
      </AdminQueryProvider>
    </AdminI18nProvider>,
  );

  // What the Farm holds now: no order line gives a stock for today here. The Farm in the
  // link stays chosen.
  await waitFor(async () => expect(await farmField()).toHaveValue("Farm B · 3 left"));
  expect(replaceState).not.toHaveBeenCalled();
  fireEvent.click(await farmField());
  expect(screen.queryByRole("option", { name: /Farm Gone/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("option", { name: "Farm A · 3 left" }));
  expect(screen.getByRole("button", { name: "Add a supplying Farm" })).toBeInTheDocument();
  expect(replaceState).toHaveBeenCalledWith(
    null,
    "",
    `/stock/receipts/new?farm=${farmA}&product=${productId}`,
  );
});

it("chooses at once the first Farm supplying the product on the receipt screen", async () => {
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B"), farm(farmGone, "Farm Gone", false)]);
  render(
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>
        <StockReceiptFarm productId={productId} />
      </AdminQueryProvider>
    </AdminI18nProvider>,
  );

  await waitFor(() =>
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      `/stock/receipts/new?farm=${farmA}&product=${productId}`,
    ),
  );
  expect(replaceState).toHaveBeenCalledTimes(1);
});

it("keeps the Farm list when the receipt screen changes Farm, and reads the supply with the Farm", async () => {
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B")]);
  vi.mocked(getFarm).mockImplementation(() => new Promise<Farm>(() => undefined));
  vi.mocked(getFarmProduct).mockImplementation(async (farmId) => source(farmId));
  vi.mocked(listFarmProducts).mockResolvedValue({
    data: [],
    meta: { page: 1, page_size: 20, total: 0 },
  } as Awaited<ReturnType<typeof listFarmProducts>>);
  onTestFinished(() => {
    nav.search = new URLSearchParams();
  });
  const view = (farmId: string) => {
    nav.search = new URLSearchParams(`farm=${farmId}&product=${productId}`);
    return (
      <AdminI18nProvider initialLocale="en">
        <AdminQueryProvider>
          <ToastProvider>
            <StockReceipt />
          </ToastProvider>
        </AdminQueryProvider>
      </AdminI18nProvider>
    );
  };
  const rendered = render(view(farmA));
  await waitFor(async () => expect(await farmField()).toHaveValue("Farm A · 3 left"));
  const section = screen.getByRole("region", { name: "Farm" });
  // The product's supply is read while the Farm itself still loads.
  await waitFor(() =>
    expect(getFarmProduct).toHaveBeenCalledWith(farmA, productId, expect.any(AbortSignal)),
  );

  rendered.rerender(view(farmB));
  await waitFor(() => expect(getFarm).toHaveBeenCalledWith(farmB, expect.any(AbortSignal)));
  // Only the form below starts over: the Farm list is neither built nor read again.
  expect(screen.getByRole("region", { name: "Farm" })).toBe(section);
  expect(await farmField()).toHaveValue("Farm B · 3 left");
  expect(listStockLedger).toHaveBeenCalledTimes(1);
  // While the Farm is read the form keeps its shape, locked, instead of a loading notice.
  expect(screen.queryByText("Loading farm")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Supply period" })).toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: /Search/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save supply" })).toBeDisabled();
});

describe("changing Farm on the receipt screen keeps the supply period", () => {
  const view = (query: string) => {
    nav.search = new URLSearchParams(query);
    return (
      <AdminI18nProvider initialLocale="en">
        <AdminQueryProvider>
          <ToastProvider>
            <StockReceipt />
          </ToastProvider>
        </AdminQueryProvider>
      </AdminI18nProvider>
    );
  };
  const endDate = () => screen.getByRole("textbox", { name: "End date" });

  function farms() {
    // Farm A reads at once; Farm B is still being read when it opens.
    vi.mocked(getFarm).mockImplementation((id) =>
      id === farmA
        ? Promise.resolve({ ...newFarm, id: farmA, name_en: "Farm A", name_vi: "Farm A" })
        : new Promise<Farm>(() => undefined),
    );
    vi.mocked(getFarmProduct).mockImplementation(async (farmId) => source(farmId));
    vi.mocked(listFarmProducts).mockResolvedValue({
      data: [],
      meta: { page: 1, page_size: 20, total: 0 },
    } as Awaited<ReturnType<typeof listFarmProducts>>);
  }

  async function editPeriodOnFarmA() {
    await waitFor(() => expect(endDate()).toBeEnabled());
    fireEvent.change(endDate(), { target: { value: "31/12/2099" } });
    // The draft lives in the query cache, which tells the screen on its next tick.
    await waitFor(() => expect(endDate()).toHaveValue("31/12/2099"));
  }

  /** Farm B opens as the URL changes; its period is Farm A's, and it can be edited at once. */
  function expectPeriodKept() {
    expect(endDate()).toHaveValue("31/12/2099");
    expect(endDate()).toBeEnabled();
    expect(screen.queryByText("Loading farm")).not.toBeInTheDocument();
  }

  afterEach(() => {
    nav.search = new URLSearchParams();
  });

  it("for one product", async () => {
    farms();
    ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B")]);
    const query = (id: string) => `farm=${id}&product=${productId}`;
    const rendered = render(view(query(farmA)));
    await editPeriodOnFarmA();

    await chooseFarm("Farm B · 3 left");
    expect(replaceState).toHaveBeenCalledWith(
      null,
      "",
      `/stock/receipts/new?farm=${farmB}&product=${productId}`,
    );
    rendered.rerender(view(query(farmB)));
    await waitFor(() => expect(getFarm).toHaveBeenCalledWith(farmB, expect.any(AbortSignal)));
    expectPeriodKept();
  });

  it("for many products", async () => {
    farms();
    farmSearch({ ...newFarm, name_en: "Farm B", name_vi: "Farm B" });
    const rendered = render(view(`farm=${farmA}`));
    await editPeriodOnFarmA();

    fireEvent.click(screen.getByRole("combobox", { name: "Farm" }));
    fireEvent.click(await screen.findByRole("option", { name: "Farm B" }));
    expect(replaceState).toHaveBeenCalledWith(null, "", `/stock/receipts/new?farm=${farmB}`);
    rendered.rerender(view(`farm=${farmB}`));
    await waitFor(() => expect(getFarm).toHaveBeenCalledWith(farmB, expect.any(AbortSignal)));
    expectPeriodKept();
  });
});

it("carries only the period to the next Farm's draft, keeping that Farm's own items", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  const client = new QueryClient();
  const period = { start_date: "01/12/2099", end_date: "31/12/2099" };
  const own = { [productId]: { product: farmBulkSupplyProduct(source(farmB)), quantity: "4" } };

  // Neither Farm was edited: nothing is written, both show the default period.
  carryFarmBulkPeriod(client, farmA, farmB);
  expect(client.getQueryData(farmBulkDraftKey(farmB))).toBeUndefined();

  client.setQueryData(farmBulkDraftKey(farmA), { ...period, items: {} });
  client.setQueryData(farmBulkDraftKey(farmB), {
    start_date: "02/01/2099",
    end_date: "03/01/2099",
    items: own,
  });
  carryFarmBulkPeriod(client, farmA, farmB);
  expect(client.getQueryData(farmBulkDraftKey(farmB))).toEqual({ ...period, items: own });
  // The Farm left keeps its draft.
  expect(client.getQueryData(farmBulkDraftKey(farmA))).toEqual({ ...period, items: {} });

  // A Farm found deleted takes nothing.
  const gone = "eeeeeeee-1234-4567-8934-123456789abc";
  client.setQueryData(farmDetailKey(gone), null);
  carryFarmBulkPeriod(client, farmA, gone);
  expect(client.getQueryData(farmBulkDraftKey(gone))).toBeUndefined();
});
