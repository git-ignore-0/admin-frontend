import {
  createAdminStoreOrder,
  recoverAdminStoreOrder,
  closeAdminStoreOrderCreation,
} from "@/lib/admin-store-order-api";
import {
  focusManager,
  onlineManager,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { observeDashboardChanges } from "./dashboard-events";
import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import { api } from "@/lib/client-api";
import { AdminI18nProvider, useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import Dashboard from "@/app/(admin)/dashboard/page";
import Home from "@/app/page";
import * as dashboardApi from "@/lib/admin-dashboard";
import { snapshot } from "./dashboard-fixture";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  redirect: (href: string) => {
    throw new Error(href);
  },
}));
const fetcher = vi.fn<typeof fetch>();
const ok = (data: unknown = snapshot()) => Response.json({ data });
function Locale() {
  const { setLocale } = useAdminI18n();
  return (
    <>
      <button onClick={() => setLocale("vi")}>VI</button>
      <button onClick={() => setLocale("en")}>EN</button>
    </>
  );
}
function tree(session = "a", visible = true, concurrent = false) {
  return (
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider key={session}>
        <div data-admin-session={session === "a" ? "test" : session}>
          <Locale />
          <Capture />
          {concurrent && (
            <AdminI18nProvider initialLocale="vi">
              <Dashboard />
            </AdminI18nProvider>
          )}
          {visible && <Dashboard />}
        </div>
      </AdminQueryProvider>
    </AdminI18nProvider>
  );
}
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  fetcher.mockReset();
  delete document.documentElement.dataset.adminPageSession;
});
function open() {
  vi.stubGlobal("fetch", fetcher);
  return render(tree());
}
it("redirects home", () => expect(Home).toThrow("/dashboard"));
it("loads a single bound snapshot and links each workflow", async () => {
  fetcher.mockResolvedValueOnce(ok());
  open();
  expect(screen.getByRole("status")).toBeVisible();
  await screen.findByText("Ginger");
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe("/api/backend/admin/dashboard?locale=en");
  expect(new Headers(init?.headers).get("x-nfv-admin-session")).toBe("test");
  expect(screen.getByText(/9,007,199,254,740,993/)).toBeVisible();
  expect(screen.queryByText(/today/i)).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getAllByRole("button", { name: /Store.*CSA/ })).toHaveLength(7);
  expect(
    screen
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"))
      .sort(),
  ).toEqual(
    [
      "/users",
      "/store-orders",
      ...[
        "pending_review",
        "preparing",
        "pending_delivery",
        "shipping",
        "delivered&payment_status=unconfirmed",
      ].map((s) => "/store-orders?status=" + s),
      "/store-orders?overdue=true",
      ...["active", "active", "scheduled", "frozen"].map(
        (s) => "/csa-customers?membership_status=" + s,
      ),
      "/csa-purchase-requests?status=payment_confirmed",
      "/csa-rounds",
      "/csa-rounds/" + snapshot().csa.rounds[0].id,
      "/farm-supply-requests?status=pending",
      "/stock/products/" + snapshot().stock.out_of_stock_products[0].product_id,
      "/stock?stock_status=all",
    ].sort(),
  );
});
it("keeps the snapshot through refresh and failure", async () => {
  let finish!: (response: Response) => void;
  fetcher.mockResolvedValueOnce(ok()).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  open();
  await screen.findByText("Harvest");
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(screen.getByText("Harvest")).toBeVisible();
  await screen.findByLabelText("Refreshing");
  finish(new Response(null, { status: 500 }));
  await screen.findByRole("alert");
  expect(screen.getByText("Harvest")).toBeVisible();
});
it("recovers from invalid data and distinguishes unavailable receipts from zero", async () => {
  const d = snapshot();
  fetcher.mockResolvedValueOnce(ok({})).mockResolvedValueOnce(
    ok({
      ...d,
      receipts: null,
      csa: { ...d.csa, rounds: [] },
      stock: { ...d.stock, out_of_stock_products: [] },
    }),
  );
  open();
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("101");
  expect(screen.getByText(/Insufficient/)).toBeVisible();
  expect(screen.getByText(/No upcoming/)).toBeVisible();
  expect(screen.getByText(/No out-of-stock/)).toBeVisible();
  expect(screen.queryByText(/₫/)).toBeNull();
});
it("cancels the previous locale and clears the snapshot across sessions", async () => {
  fetcher
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(ok())
    .mockImplementationOnce(() => new Promise(() => {}));
  const view = open();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByText("VI"));
  await screen.findByText("Harvest");
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(fetcher.mock.calls[1][0]).toMatch(/locale=vi/);
  view.rerender(tree("b"));
  expect(screen.queryByText("Harvest")).toBeNull();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
});
it("exposes exact amounts on tap without navigation", async () => {
  fetcher.mockResolvedValueOnce(ok());
  open();
  await screen.findByText("Ginger");
  const day = screen.getAllByRole("button", { name: /Store.*CSA/ })[6];
  fireEvent.click(day);
  fireEvent.mouseOut(day);
  expect(await screen.findByRole("tooltip")).toHaveTextContent(/9,007,199,254,740,992/);
  fireEvent.keyDown(day, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
});
it("hides cached counts if the refresh loses access", async () => {
  fetcher
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(Response.json({ error: "forbidden" }, { status: 403 }));
  open();
  await screen.findByText("Ginger");
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByRole("alert");
  expect(screen.queryByText("Ginger")).toBeNull();
});
it("relabels a retained snapshot at midnight in Vietnam", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-01-07T16:59:59Z"));
    fetcher.mockResolvedValueOnce(ok());
    open();
    await screen.findByText("Orders today");
    vi.setSystemTime(new Date("2026-01-07T17:00:00Z"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.queryByText(/today/i)).toBeNull();
    expect(screen.getByText("Orders · 07/01/2026")).toBeVisible();
    expect(screen.getByText("Receipts · 07/01/2026")).toBeVisible();
    expect(screen.getByText("18")).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});
it("refetches on stale return and shows the scheduled selection time", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const d = snapshot();
  d.csa.rounds[0].status = "scheduled";
  d.csa.rounds[0].name = "Spring";
  fetcher.mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok(d));
  const view = open();
  await screen.findByText("Harvest");
  vi.setSystemTime(Date.now() + 31000);
  view.rerender(tree("a", false));
  view.rerender(tree());
  await screen.findByText("Spring");
  expect(screen.getByText(/Selection opens 02\/01\/2026 09:00/)).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("ignores a late response even when transport completes after logout", async () => {
  let finish!: (response: Response) => void;
  const d = snapshot();
  d.csa.rounds[0].name = "Replacement";
  fetcher
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(ok(d));
  const view = open();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  view.rerender(tree("b"));
  await screen.findByText("Replacement");
  await act(async () => finish(ok()));
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(screen.queryByText("Harvest")).toBeNull();
  expect(screen.getByText("Replacement")).toBeVisible();
});

let client: QueryClient;
function Capture() {
  client = useQueryClient();
  return null;
}
function expectRetired() {
  expect(screen.queryByText("Harvest")).toBeNull();
  expect(screen.queryByText("Ginger")).toBeNull();
  expect(JSON.stringify(client.getQueriesData({ queryKey: ["admin-dashboard"] }))).not.toMatch(
    /Harvest|Ginger/,
  );
}
function pending() {
  let finish!: (r: Response | Error) => void;
  const response = new Promise<Response>((resolve, reject) => {
    finish = (r) => (r instanceof Error ? reject(r) : resolve(r));
  });
  fetcher.mockImplementationOnce(() => response);
  return async (r: Response | Error) =>
    act(async () => {
      finish(r);
    });
}
const forbidden = () => Response.json({ error: "forbidden" }, { status: 403 });
function refreshDashboard() {
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
}
async function denyRefresh() {
  await screen.findByText("Harvest");
  fetcher.mockResolvedValueOnce(forbidden());
  refreshDashboard();
  await screen.findByRole("alert");
}
it.each(["500", "network", "invalid"])(
  "retires cache before retry and survives %s",
  async (failure) => {
    fetcher.mockResolvedValueOnce(ok());
    open();
    await denyRefresh();
    expectRetired();
    const finish = pending();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
    expectRetired();
    await finish(
      failure === "500"
        ? new Response(null, { status: 500 })
        : failure === "network"
          ? new TypeError("offline")
          : ok({}),
    );
    await screen.findByRole("button", { name: "Try again" });
    expectRetired();
    const next = snapshot();
    next.csa.rounds[0].name = "New harvest";
    fetcher.mockResolvedValueOnce(ok(next));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("New harvest");
    expect(screen.queryByText("Harvest")).toBeNull();
  },
);
it.each(["cached", "cold", "remount"])("denial covers %s destination", async (mode) => {
  fetcher.mockResolvedValueOnce(ok());
  const view = open();
  if (mode === "cached") {
    await screen.findByText("Harvest");
    fetcher.mockResolvedValueOnce(ok());
    fireEvent.click(screen.getByText("VI"));
    await screen.findByText("Harvest");
    fetcher.mockResolvedValueOnce(forbidden());
    fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
    await screen.findByRole("alert");
  } else await denyRefresh();
  const finish = pending();
  if (mode === "remount") {
    view.rerender(tree("a", false));
    view.rerender(tree());
  } else fireEvent.click(screen.getByText(mode === "cached" ? "EN" : "VI"));
  await waitFor(() => expect(client.isFetching()).toBe(1));
  expectRetired();
  await finish(new Response(null, { status: 500 }));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expectRetired();
});
it.each([200, 403])("retirement fences a parallel read that completes with %s", async (status) => {
  fetcher.mockResolvedValueOnce(ok());
  const view = open();
  await screen.findByText("Harvest");
  const finish = pending();
  view.rerender(tree("a", true, true));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  await denyRefresh();
  expectRetired();
  expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true);
  const next = snapshot();
  next.csa.rounds[0].name = "New harvest";
  fetcher.mockResolvedValueOnce(ok(next));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("New harvest");
  await finish(status === 200 ? ok() : forbidden());
  expect(screen.getByText("New harvest")).toBeVisible();
  expect(JSON.stringify(client.getQueriesData({ queryKey: ["admin-dashboard"] }))).not.toContain(
    '"Harvest"',
  );
});

it.each(["initial", "cached", "revoked"])(
  "pauses %s reads and resumes exactly once",
  async (mode) => {
    if (mode === "initial") onlineManager.setOnline(false);
    else fetcher.mockResolvedValueOnce(ok());
    open();
    if (mode !== "initial") {
      await screen.findByText("Harvest");
      if (mode === "revoked") await denyRefresh();
      onlineManager.setOnline(false);
      if (mode === "revoked") fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      else refreshDashboard();
    }
    const calls = mode === "initial" ? 0 : mode === "cached" ? 1 : 2;
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Waiting for a network connection.",
    );
    if (mode === "cached") {
      expect(screen.getByText("Harvest")).toBeVisible();
      expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Refresh" })).toHaveAttribute("aria-busy", "false");
    } else expectRetired();
    expect(fetcher).toHaveBeenCalledTimes(calls);
    const next = snapshot();
    next.csa.rounds[0].name = "Resumed";
    const finish = pending();
    onlineManager.setOnline(true);
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(calls + 1));
    if (mode === "revoked") expectRetired();
    await finish(ok(next));
    await screen.findByText("Resumed");
    expect(fetcher).toHaveBeenCalledTimes(calls + 1);
    expect(screen.queryByText("Waiting for a network connection.")).toBeNull();
  },
);

it("uses the order and round labels of the destination screens", async () => {
  fetcher.mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok());
  open();
  await screen.findByText("Harvest");
  expect(screen.getByText("Out for delivery").closest("a")).toHaveAttribute(
    "href",
    "/store-orders?status=shipping",
  );
  fireEvent.click(screen.getByText("VI"));
  await screen.findByText("Harvest");
  expect(screen.getByText("Đã sẵn sàng").closest("a")).toHaveAttribute(
    "href",
    "/store-orders?status=pending_delivery",
  );
  expect(screen.getByText("Đang mở chọn")).toBeVisible();
  expect(screen.getByText(/Kết thúc chọn hàng/)).toBeVisible();
});
it.each([
  ["0", "₫0", "0 ₫"],
  ["1", "₫1", "1 ₫"],
  ["1000", "₫1,000", "1.000 ₫"],
  ["9007199254740993", "₫9,007,199,254,740,993", "9.007.199.254.740.993 ₫"],
])("formats %s VND in both KPI and tooltip", async (value, en, viAmount) => {
  const d = snapshot();
  Object.assign(d.receipts.days[6], { store_vnd: value, csa_vnd: "0" });
  d.receipts.today_total_vnd = value;
  fetcher.mockResolvedValueOnce(ok(d)).mockResolvedValueOnce(ok(d));
  open();
  for (const amount of [en, viAmount]) {
    if (amount === viAmount) fireEvent.click(screen.getByText("VI"));
    await screen.findByText(amount);
    fireEvent.click(screen.getByRole("button", { name: /07\/01\/2026.*CSA/ }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(amount);
  }
});

it("shows a week where refunds exceed receipts as a negative net", async () => {
  const d = zeroWeek();
  d.receipts.days[0].store_vnd = "100";
  d.receipts.days[6].store_refund_vnd = "250";
  fetcher.mockResolvedValueOnce(ok(d));
  open();
  expect(await screen.findByText("Received ₫100 · Refunded ₫250 · Net −₫150")).toBeVisible();
  expect(screen.getByText("Refunded: ₫250")).toBeVisible();
});

function zeroWeek() {
  const d = snapshot();
  d.receipts.today_total_vnd = "0";
  for (const day of d.receipts.days)
    Object.assign(day, { store_vnd: "0", csa_vnd: "0", store_refund_vnd: "0" });
  return d;
}
it.each(["store_vnd", "csa_vnd", "store_refund_vnd"] as const)(
  "shows a previous %s receipt between zero weeks",
  async (series) => {
    const d = zeroWeek();
    d.receipts.days[0][series] = "1";
    fetcher
      .mockResolvedValueOnce(ok(zeroWeek()))
      .mockResolvedValueOnce(ok(d))
      .mockResolvedValueOnce(ok(zeroWeek()));
    open();
    for (let i = 0; i < 2; i++) {
      await screen.findByText("No receipts or refunds in the last 7 days.");
      expect(screen.getAllByText("₫0")).toHaveLength(2);
      expect(screen.getByText("Shipping fees excluded. Net = received − refunded.")).toBeVisible();
      expect(screen.queryByRole("button", { name: /Store.*CSA/ })).toBeNull();
      if (i === 0) {
        refreshDashboard();
        await screen.findByRole("button", { name: /01\/01\/2026.*₫1/ });
        expect(screen.getByText("₫0")).toBeVisible();
        refreshDashboard();
      }
    }
  },
);
it("recovers from unavailable receipts to zero then to a populated chart", async () => {
  fetcher
    .mockResolvedValueOnce(ok({ ...snapshot(), receipts: null }))
    .mockResolvedValueOnce(ok(zeroWeek()))
    .mockResolvedValueOnce(ok());
  open();
  await screen.findByText("—");
  refreshDashboard();
  await screen.findByText("No receipts or refunds in the last 7 days.");
  refreshDashboard();
  await screen.findByText(/9,007,199,254,740,993/);
  expect(screen.getAllByRole("button", { name: /Store.*CSA/ })).toHaveLength(7);
});
it("drops the active tooltip when the snapshot changes without a focus change", async () => {
  const d = snapshot();
  d.as_of = "2026-01-06T18:30:00Z";
  d.receipts.days[0].store_vnd = "1234";
  fetcher.mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok(d));
  open();
  await screen.findByText("Harvest");
  fireEvent.click(screen.getAllByRole("button", { name: /Store.*CSA/ })[0]);
  await screen.findByRole("tooltip");
  await act(async () => {
    await client.refetchQueries({ queryKey: ["admin-dashboard"] });
  });
  await screen.findByRole("button", { name: /Store.*1,234/ });
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("retains a permitted snapshot after a transport failure", async () => {
  fetcher.mockResolvedValueOnce(ok()).mockRejectedValueOnce(new TypeError("offline"));
  open();
  await screen.findByText("Harvest");
  refreshDashboard();
  await screen.findByRole("alert");
  expect(screen.getByText("Harvest")).toBeVisible();
});
it.each([401, 409])("hands session loss %s to the rendered session boundary", async (status) => {
  const changed = vi.fn();
  const assign = vi.fn();
  window.addEventListener("nfv-admin-session-changed", changed);
  try {
    fetcher
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(
        Response.json({ error: status === 401 ? "unauthorized" : "session_changed" }, { status }),
      );
    open();
    await screen.findByText("Harvest");
    vi.stubGlobal("location", { assign, pathname: "/dashboard", search: "" });
    refreshDashboard();
    await screen.findByRole("alert");
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ detail: "test" }));
    expectRetired();
    if (status === 401) expect(assign).toHaveBeenCalledWith("/login?returnTo=%2Fdashboard");
    else expect(assign).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("nfv-admin-session-changed", changed);
  }
});
it("prevents a resolved sibling from committing after denial during the cache write gap", async () => {
  const read = vi.spyOn(dashboardApi, "fetchAdminDashboard");
  try {
    const data = dashboardApi.parseAdminDashboard(snapshot());
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    read.mockImplementation(async (locale) => {
      await barrier;
      if (locale === "vi") return data;
      // One microtask later the sibling read has resolved but Query has not committed it.
      await Promise.resolve();
      throw Object.assign(new Error("forbidden"), { status: 403 });
    });
    render(tree("a", true, true));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    await act(async () => release());
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expectRetired();
  } finally {
    read.mockRestore();
  }
});
it("dismisses a hover-only tooltip with Escape while focus is elsewhere", async () => {
  fetcher.mockResolvedValueOnce(ok());
  open();
  await screen.findByText("Harvest");
  const day = screen.getAllByRole("button", { name: /Store.*CSA/ })[0];
  const event = new MouseEvent("pointerover", { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: "mouse" });
  fireEvent(day, event);
  await screen.findByRole("tooltip");
  expect(day).not.toHaveFocus();
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
});

it("uses a non-submitting refresh control with an accessible busy state", async () => {
  fetcher.mockResolvedValueOnce(ok());
  const finish = pending();
  open();
  await screen.findByText("Harvest");
  const button = screen.getByRole("button", { name: "Refresh" });
  expect(button).toHaveAttribute("type", "button");
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByLabelText("Refreshing");
  expect(button).toHaveAttribute("aria-busy", "true");
  expect(button).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
  await finish(ok({ ...snapshot(), users: { total: 234 } }));
  await screen.findByText("234");
  expect(button).toBeEnabled();
});
it.each(["background", "retry"])(
  "joins a %s read before the loading state renders",
  async (mode) => {
    fetcher.mockResolvedValueOnce(ok());
    open();
    await screen.findByText("Harvest");
    if (mode === "retry") {
      fetcher.mockResolvedValueOnce(new Response(null, { status: 500 }));
      refreshDashboard();
      await screen.findByRole("alert");
    }
    const calls = fetcher.mock.calls.length;
    const finish = pending();
    const button = screen.getByRole("button", { name: "Refresh" });
    act(() => {
      if (mode === "background") void client.refetchQueries({ queryKey: ["admin-dashboard"] });
      else screen.getByRole("button", { name: "Try again" }).click();
      button.click();
    });
    expect(fetcher).toHaveBeenCalledTimes(calls + 1);
    expect(fetcher.mock.calls[calls][1]?.signal?.aborted).toBe(false);
    await finish(ok({ ...snapshot(), users: { total: 234 } }));
    await screen.findByText("234");
  },
);
it.each([
  ["0", "0", 0, 0],
  ["100", "200", 50, 100],
  ["1", "1000000000", 0.0000001, 100],
  ["1", "9007199254740993", 0, 100],
  ["9007199254740993", "9007199254740993", 100, 100],
] as const)(
  "scales Store %s and CSA %s together without a pixel floor",
  async (store, csa, storePercent, csaPercent) => {
    const data = zeroWeek();
    Object.assign(data.receipts.days[0], { store_vnd: store, csa_vnd: csa });
    if (store === "0") data.receipts.days[1].store_vnd = "1";
    fetcher.mockResolvedValueOnce(ok(data));
    open();
    const day = await screen.findByRole("button", { name: /01\/01\/2026.*Store/ });
    const bars = day.firstElementChild!.children;
    expect(bars).toHaveLength(3);
    for (const [i, expected] of [storePercent, csaPercent].entries()) {
      const style = getComputedStyle(bars[i]);
      expect(style.height).toMatch(/%$/);
      expect(parseFloat(style.height)).toBeCloseTo(expected, 10);
      expect(parseFloat(style.minHeight) || 0).toBe(0);
    }
    fireEvent.click(day);
    const tooltip = await screen.findByRole("tooltip");
    for (const value of [store, csa])
      expect(tooltip).toHaveTextContent("₫" + BigInt(value).toLocaleString("en-US"));
  },
);
it("reuses fresh results on remount, focus and reconnect but refreshes when stale", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  fetcher.mockImplementation(async () => ok());
  const view = open();
  await screen.findByText("Harvest");
  vi.setSystemTime(Date.now() + 5000);
  view.rerender(tree("a", false));
  view.rerender(tree());
  async function focus() {
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
  }
  vi.setSystemTime(Date.now() + 5000);
  await focus();
  await act(async () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + 20001);
  await focus();
  expect(fetcher).toHaveBeenCalledTimes(2);
  vi.setSystemTime(Date.now() + 31000);
  await act(async () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it.each(["success", "timeout", "invalid", "quote", "unrelated", "preview"])(
  "handles inactive Dashboard after %s",
  async (mode) => {
    fetcher.mockResolvedValueOnce(ok());
    const view = open();
    await screen.findByText("Ginger");
    view.rerender(tree("a", false));
    if (mode === "timeout") fetcher.mockRejectedValueOnce(new TypeError("lost"));
    else
      fetcher.mockResolvedValueOnce(
        mode === "invalid" ? new Response(null, { status: 400 }) : ok(),
      );
    const path =
      mode === "quote"
        ? "admin/store-orders/quote"
        : mode === "unrelated"
          ? "admin/site-settings"
          : mode === "preview"
            ? "admin/store-orders/id/edit-lines/preview"
            : "admin/store-orders/id/confirm";
    const write = api(path, { method: "POST" });
    if (mode === "timeout" || mode === "invalid") await expect(write).rejects.toThrow();
    else await write;
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(ok());
    await act(async () => view.rerender(tree()));
    expect(fetcher).toHaveBeenCalledTimes(mode === "success" || mode === "timeout" ? 3 : 2);
  },
);

it("does not lose a write while the first Dashboard read is pending", async () => {
  const finish = pending();
  open();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  fetcher
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(ok({ ...snapshot(), users: { total: 102 } }));
  await act(async () => {
    await api("admin/users", { method: "POST" });
  });
  await finish(ok());
  await screen.findByText("102");
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it.each([true, false])(
  "fetches once at midnight even on delayed visibility (offline %s)",
  async (offline) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-07T16:59:50Z"));
    fetcher.mockImplementation(async () => ok());
    open();
    await screen.findByText("Orders today");
    if (offline) onlineManager.setOnline(false);
    vi.setSystemTime(new Date("2026-01-07T17:00:05Z"));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.queryByText("Orders today")).toBeNull();
    if (offline) {
      expect(await screen.findByRole("status")).toHaveTextContent(
        "Waiting for a network connection.",
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
      await act(async () => onlineManager.setOnline(true));
    }
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Ginger")).toBeVisible();
  },
);
it.each(["en", "vi"])(
  "shows %s limits only at capacity and shows today's refunds",
  async (locale) => {
    const full = snapshot();
    full.csa.rounds = Array.from({ length: 3 }, (_, i) => ({
      ...full.csa.rounds[0],
      id: full.csa.rounds[0].id.slice(0, -1) + i,
    }));
    const products = full.stock.out_of_stock_products;
    full.stock.out_of_stock_products = Array.from({ length: 5 }, (_, i) => ({
      ...products[0],
      product_id: products[0].product_id.slice(0, -1) + i,
    }));
    fetcher.mockImplementation(async () => ok(full));
    open();
    if (locale === "vi") fireEvent.click(screen.getByText("VI"));
    const rounds = locale === "vi" ? "Hiển thị tối đa 3 đợt." : "Showing up to 3 rounds.";
    const stock = locale === "vi" ? "Hiển thị tối đa 5 sản phẩm." : "Showing up to 5 products.";
    expect(await screen.findByText(rounds)).toBeVisible();
    expect(screen.getByText(stock)).toBeVisible();
    expect(screen.getByText(locale === "vi" ? /^Đã hoàn: 0/ : "Refunded: ₫0")).toBeVisible();
    fetcher.mockResolvedValueOnce(ok());
    fireEvent.click(screen.getByRole("button", { name: locale === "vi" ? "Làm mới" : "Refresh" }));
    await waitFor(() => expect(screen.queryByText(rounds)).toBeNull());
    expect(screen.queryByText(stock)).toBeNull();
  },
);

it("invalidates a resolved first read even before TanStack writes it to cache", async () => {
  const read = vi.spyOn(dashboardApi, "fetchAdminDashboard");
  try {
    read
      .mockImplementationOnce(() => {
        const changed = captureDashboardChange();
        const previous = Promise.resolve(dashboardApi.parseAdminDashboard(snapshot()));
        // Resolve the retryer, then notify before Query commits the resolved value.
        void previous.then(() => queueMicrotask(() => queueMicrotask(changed)));
        return previous;
      })
      .mockResolvedValueOnce(
        dashboardApi.parseAdminDashboard({ ...snapshot(), users: { total: 102 } }),
      );
    open();
    await screen.findByText("102");
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    read.mockRestore();
  }
});

it.each(["write", "recovery"])(
  "invalidates both locales after %s while away and waits for reconnect",
  async (mode) => {
    fetcher.mockImplementation(async () => ok());
    const view = open();
    await screen.findByText("Ginger");
    fireEvent.click(screen.getByText("VI"));
    await screen.findByText("Ginger");
    view.rerender(tree("a", false));
    onlineManager.setOnline(false);
    if (mode === "recovery") {
      fetcher.mockResolvedValueOnce(receipt());
      await recoverAdminStoreOrder(key);
    } else await api("admin/csa-purchase-requests/id/payments/1/confirm", { method: "POST" });
    view.rerender(tree());
    await screen.findByRole("status");
    expect(fetcher).toHaveBeenCalledTimes(3);
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4));
    fireEvent.click(screen.getByText("EN"));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(5));
  },
);

const key = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
function receipt(resource: string | null = id, submitted = key) {
  return Response.json({
    data: resource === null ? { closed: true } : { id: resource },
    meta: {
      action_receipt: {
        action: "create_store_order",
        resource_id: resource,
        idempotency_key: submitted,
      },
    },
  });
}
function createOrder() {
  return createAdminStoreOrder({
    kind: "recorded",
    initial_status: "preparing",
    placed_at: "2026-01-06T18:00:00Z",
    buyer_user_id: id,
    include_line_snapshot: true,
    lines: [],
    confirmation: "quote",
    idempotency_key: key,
  });
}

it.each([
  ["GET", recoverAdminStoreOrder],
  ["close-creation", closeAdminStoreOrderCreation],
] as const)("refreshes after a late commit verified by %s", async (_, recover) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-06T18:00:00Z"));
  fetcher.mockResolvedValueOnce(ok());
  const view = open();
  await screen.findByText("Harvest");
  view.rerender(tree("a", false));
  const timeout = pending();
  const lost = expect(createOrder()).rejects.toThrow("request_timeout");
  await timeout(Response.json({ error: "request_timeout" }, { status: 504 }));
  await lost;
  const early = pending();
  view.rerender(tree());
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  await early(ok());
  await waitFor(() => expect(client.isFetching()).toBe(0));
  view.rerender(tree("a", false));
  vi.setSystemTime(Date.now() + 1000);
  const finish = pending();
  const lookup = recover(key);
  const committed = snapshot();
  committed.orders.preparing++;
  await finish(receipt());
  await expect(lookup).resolves.toEqual({ id });
  expect(fetcher).toHaveBeenCalledTimes(4);
  fetcher.mockResolvedValueOnce(ok(committed));
  await act(async () => view.rerender(tree()));
  expect(fetcher).toHaveBeenCalledTimes(5);
  await waitFor(() =>
    expect(client.getQueryData(["admin-dashboard", "en"])).toMatchObject({
      payload: { orders: { preparing: 5 } },
    }),
  );
});

it.each([
  ["missing", () => new Response(null, { status: 404 })],
  ["malformed", () => ok({ id })],
  ["wrong key", () => receipt(id, id)],
] as const)("ignores a %s recovery receipt", async (_, reply) => {
  vi.stubGlobal("fetch", fetcher);
  const changed = observeDashboardChanges();
  fetcher.mockResolvedValueOnce(reply());
  await expect(recoverAdminStoreOrder(key)).rejects.toThrow();
  expect(changed).not.toHaveBeenCalled();
});

it("signals creation once and ignores detail and closure without an order", async () => {
  vi.stubGlobal("fetch", fetcher);
  const changed = observeDashboardChanges();
  fetcher
    .mockResolvedValueOnce(receipt())
    .mockResolvedValueOnce(ok({ id }))
    .mockResolvedValueOnce(receipt(null, id));
  await expect(createOrder()).resolves.toEqual({ id });
  expect(changed).toHaveBeenCalledTimes(1);
  await api("admin/store-orders/" + id);
  await expect(closeAdminStoreOrderCreation(id)).resolves.toEqual({ closed: true });
  expect(changed).toHaveBeenCalledTimes(1);
});

function openHidden() {
  vi.stubGlobal("fetch", fetcher);
  return render(tree("a", false));
}

it.each(["unmount", "replace"])("ignores delayed recovery after session %s", async (mode) => {
  const view = openHidden();
  const finish = pending();
  const recovery = recoverAdminStoreOrder(key);
  const old = vi.spyOn(client, "invalidateQueries");
  if (mode === "replace") {
    delete document.documentElement.dataset.adminPageSession;
    fetcher.mockResolvedValueOnce(ok());
    view.rerender(tree("b"));
    await screen.findByText("Harvest");
  } else view.unmount();
  await finish(receipt());
  await recovery;
  expect(old).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(mode === "replace" ? 2 : 1);
});

it("ignores recovery after the mounted provider retires", async () => {
  vi.stubGlobal("fetch", fetcher);
  let retire: (() => void) | null = null;
  render(
    <AdminQueryProvider
      ref={(fn) => {
        retire = fn;
      }}
    >
      <div data-admin-session="test">
        <Capture />
      </div>
    </AdminQueryProvider>,
  );
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const finish = pending();
  const recovery = recoverAdminStoreOrder(key);
  act(() => retire!());
  await finish(receipt());
  await recovery;
  expect(invalidate).not.toHaveBeenCalled();
  expect(client.getQueryCache().getAll()).toHaveLength(0);
});

it("replaces a pending read after recovery and ignores late data", async () => {
  const finish = pending();
  open();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  fetcher
    .mockResolvedValueOnce(receipt())
    .mockResolvedValueOnce(ok({ ...snapshot(), users: { total: 102 } }));
  await act(async () => {
    await recoverAdminStoreOrder(key);
  });
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await finish(ok());
  await screen.findByText("102");
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it.each(["before", "during", "499"])("handles cancellation %s dispatch", async (mode) => {
  vi.stubGlobal("fetch", fetcher);
  const changed = observeDashboardChanges();
  const controller = new AbortController();
  if (mode === "before") controller.abort();
  if (mode === "during")
    fetcher.mockImplementationOnce(async () => {
      controller.abort();
      throw controller.signal.reason;
    });
  if (mode === "499") fetcher.mockResolvedValueOnce(new Response(null, { status: 499 }));
  await expect(
    api("admin/store-orders", { method: "POST", signal: controller.signal }),
  ).rejects.toThrow();
  expect(changed).toHaveBeenCalledTimes(mode === "before" ? 0 : 1);
});

it("replaces an in-flight refresh when recovery follows a distinct write", async () => {
  fetcher.mockResolvedValueOnce(ok());
  open();
  await screen.findByText("Harvest");
  fetcher
    .mockResolvedValueOnce(ok())
    .mockResolvedValueOnce(receipt())
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(ok({ ...snapshot(), users: { total: 102 } }));
  await act(async () => {
    await Promise.all([api("admin/users", { method: "POST" }), recoverAdminStoreOrder(key)]);
  });
  await screen.findByText("102");
  expect(fetcher.mock.calls[3][1]?.signal?.aborted).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(5);
});

it.each(["mutation", "recovery"])(
  "does not revert cleared data on %s during denial",
  async (mode) => {
    fetcher.mockResolvedValueOnce(ok());
    const view = open();
    await screen.findByText("Harvest");
    const sibling = pending();
    view.rerender(tree("a", true, true));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    const changed = captureDashboardChange();
    let notified = false;
    const stop = client.getQueryCache().subscribe((event) => {
      if (
        event.type === "updated" &&
        event.query.queryKey[0] === "admin-dashboard" &&
        event.query.state.data === null &&
        !notified
      ) {
        notified = true;
        if (mode === "recovery") changed();
        else void api("admin/users", { method: "POST" });
      }
    });
    try {
      fetcher.mockResolvedValueOnce(forbidden());
      if (mode === "mutation") fetcher.mockResolvedValueOnce(ok());
      const next = pending();
      const other = pending();
      refreshDashboard();
      await waitFor(() => expect(client.isFetching()).toBe(2));
      await waitFor(() => expect(notified).toBe(true));
      await sibling(ok());
      expectRetired();
      const restored = snapshot();
      restored.csa.rounds[0].name = "Restored";
      await next(ok(restored));
      await other(ok(restored));
      await waitFor(() => expect(screen.getAllByText("Restored")).toHaveLength(2));
      expect(screen.queryByText("Harvest")).toBeNull();
    } finally {
      stop();
    }
  },
);
