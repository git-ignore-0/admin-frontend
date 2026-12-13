import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AdminI18nProvider, useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import Dashboard from "@/app/(admin)/dashboard/page";
import Home from "@/app/page";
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
  return <button onClick={() => setLocale("vi")}>VI</button>;
}
function tree(session = "a", visible = true) {
  return (
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider key={session}>
        <div data-admin-session="test">
          <Locale />
          {visible && <Dashboard />}
        </div>
      </AdminQueryProvider>
    </AdminI18nProvider>
  );
}
afterEach(() => {
  cleanup();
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
      "/stock",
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
it("refetches on return and shows the scheduled selection time", async () => {
  const d = snapshot();
  d.csa.rounds[0].status = "scheduled";
  d.csa.rounds[0].name = "Spring";
  fetcher.mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok(d));
  const view = open();
  await screen.findByText("Harvest");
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
