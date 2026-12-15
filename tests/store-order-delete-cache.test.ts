import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

import { storeOrderFarmOptionsKey } from "@/lib/admin-store-order-api";
import { farmSupplyKey } from "@/lib/farm-query";
import {
  stockHistoryQuery,
  stockLedgerQuery,
  type StockHistoryEntry,
} from "@/lib/stock-ledger-api";
import { reconcileDeletedStoreOrderCache } from "@/lib/store-order-delete-cache";
import { farmId, historyEntry } from "@/tests/stock-ledger-fixtures";

const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherOrderId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const otherFarmId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => client.clear());

function deferredReads<T>() {
  const reads: {
    signal: AbortSignal;
    resolve: (data: T) => void;
    reject: (error: unknown) => void;
  }[] = [];
  const queryFn = ({ signal }: { signal: AbortSignal }) =>
    new Promise<T>((resolve, reject) => {
      reads.push({ signal, resolve, reject });
    });
  return { reads, queryFn };
}

const sale: StockHistoryEntry = {
  ...historyEntry,
  id: `sale:${orderId}`,
  type: "sale",
  product: { ...historyEntry.product, sale_mode: "unit" },
  batch: { ...historyEntry.batch, sale_mode: "unit" },
  reason: "",
  cause: null,
  order: { id: orderId, reference_code: "NFV-000123", deleted: false },
};
const otherSale: StockHistoryEntry = {
  ...sale,
  id: `sale:${otherOrderId}`,
  order: { id: otherOrderId, reference_code: "NFV-000124", deleted: false },
};
const activePage = {
  data: [sale, otherSale],
  meta: { page: 1, page_size: 30, total: 31 },
};

it.each([false, true])(
  "retires cached history links even if refreshing fails (old response queued: %s)",
  async (responseQueued) => {
    const activeKey = stockHistoryQuery({ page: 1 }).queryKey;
    const inactiveKey = stockHistoryQuery({ page: 2 }).queryKey;
    client.setQueryData(activeKey, activePage);
    client.setQueryData(inactiveKey, {
      data: [sale],
      meta: { page: 2, page_size: 30, total: 31 },
    });
    const { reads, queryFn } = deferredReads<typeof activePage>();
    const observer = new QueryObserver(client, { queryKey: activeKey, queryFn });
    onTestFinished(observer.subscribe(() => {}));
    expect(reads).toHaveLength(1);

    if (responseQueued) {
      reads[0].resolve(activePage);
      // Let the request resolve before Query applies its result.
      await Promise.resolve();
    }
    const refreshing = reconcileDeletedStoreOrderCache(client, orderId.toUpperCase(), []);

    expect(observer.getCurrentResult().data?.data.map((entry) => entry.order?.deleted)).toEqual([
      true,
      false,
    ]);
    expect(client.getQueryData(activeKey)?.meta).toEqual(activePage.meta);
    expect(client.getQueryData(inactiveKey)?.data[0].order?.deleted).toBe(true);
    expect(sale.order?.deleted).toBe(false);

    await vi.waitFor(() => expect(reads).toHaveLength(2));
    if (!responseQueued) reads[0].resolve(activePage);
    expect(reads[0].signal.aborted).toBe(!responseQueued);
    expect(observer.getCurrentResult().data?.data[0].order?.deleted).toBe(true);
    reads[1].reject(new Error("network_error"));
    await refreshing;

    expect(observer.getCurrentResult().data?.data[0].order?.deleted).toBe(true);
    expect(observer.getCurrentResult().isRefetchError).toBe(true);
  },
);

it("preserves access denial while refreshing a history page with cached data", async () => {
  const queryKey = stockHistoryQuery({ page: 1 }).queryKey;
  client.setQueryData(queryKey, activePage);
  const { reads, queryFn } = deferredReads<typeof activePage>();
  const observer = new QueryObserver(client, { queryKey, queryFn });
  onTestFinished(observer.subscribe(() => {}));
  const denied = Object.assign(new Error("forbidden"), { status: 403 });
  reads[0].reject(denied);
  await vi.waitFor(() => expect(observer.getCurrentResult().error).toBe(denied));

  const refreshing = reconcileDeletedStoreOrderCache(client, orderId, []);
  expect(observer.getCurrentResult().error).toBe(denied);

  await vi.waitFor(() => expect(reads).toHaveLength(2));
  expect(observer.getCurrentResult().error).toBe(denied);
  reads[1].reject(denied);
  await refreshing;
});

it.each([
  {
    label: "stock ledger",
    key: stockLedgerQuery({
      group: "product",
      page: 1,
      search: "",
      sort: "name_asc",
      start: "2026-12-01",
      end: "2026-12-07",
    }).queryKey,
  },
  {
    label: "order creation Farm options",
    key: [...storeOrderFarmOptionsKey, "2026-12-07", "lines"],
  },
  { label: "affected Farm supply", key: [...farmSupplyKey(farmId), "list", "supplying"] },
])("replaces a first $label request started before the delete", async ({ key }) => {
  const { reads, queryFn } = deferredReads<number>();
  const observer = new QueryObserver(client, { queryKey: key, queryFn });
  onTestFinished(observer.subscribe(() => {}));
  const unrelatedSupply = [...farmSupplyKey(otherFarmId), "list", "supplying"];
  client.setQueryData(unrelatedSupply, 7);
  expect(reads).toHaveLength(1);

  const refreshing = reconcileDeletedStoreOrderCache(client, orderId, [farmId]);
  reads[0].resolve(6);
  await vi.waitFor(() => expect(reads).toHaveLength(2));
  reads[1].resolve(9);
  await refreshing;

  expect(reads[0].signal.aborted).toBe(true);
  expect(observer.getCurrentResult().data).toBe(9);
  expect(client.getQueryState(unrelatedSupply)?.isInvalidated).toBe(false);
});
