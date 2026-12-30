import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { ToastProvider } from "@/components/toast-provider";
import { UserDetail } from "@/components/user-detail";

const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const userId = "58cbea40-4749-4400-9fa3-188de573abaf";
const orderId = "04d465b7-8245-4123-b1a5-4cf28e13e4d5";
const user = {
  id: userId,
  name: "Garden Member",
  email: null,
  login_phone_number: "+84912345678",
  email_verified: false,
  phone: "0987654321",
  date_joined: "2026-07-20T02:00:00Z",
  status: "active",
  points_balance: 50,
  has_csa_membership: false,
  referral_code: "NFV1234567",
  source: "organic",
  referrer: null,
  invited_count: 0,
  note: "",
  sales_rep: "",
  customer_support: "",
  store_order_count: 0,
  csa_summary: null,
  account_actions: [],
  can_edit_shipping_address: false,
  shipping_address: null,
};

function change(index: number, fields: Record<string, unknown> = {}) {
  return {
    id: `a9319b81-4cef-4bc8-abdf-b3ee4993${String(index).padStart(4, "0")}`,
    kind: "return_refund",
    amount: 115_000,
    order: { id: orderId, reference_code: `NFV${index}` },
    by_shop: false,
    actor: { id: orderId, name: "Admin A" },
    created_at: "2026-12-29T03:00:00Z",
    ...fields,
  };
}

function coins(data: unknown[], { balance = 115_000, page = 1, total = data.length } = {}) {
  return Response.json({ data, meta: { page, page_size: 30, total, balance } });
}

function show(
  fetcher: (path: string, init?: RequestInit) => Promise<Response>,
  locale: "vi" | "en" = "vi",
) {
  vi.stubGlobal("fetch", fetcher);
  render(
    <AdminI18nProvider initialLocale={locale}>
      <ToastProvider>
        <AdminQueryProvider>
          <UserDetail userId={userId} />
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>,
  );
}

function open(answer: (path: string) => Response | Promise<Response>, locale: "vi" | "en" = "vi") {
  const fetcher = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async (path) =>
    path.includes("/coins") ? answer(path) : Response.json({ data: user }),
  );
  show(fetcher, locale);
  return fetcher;
}

async function section() {
  const heading = await screen.findByRole("heading", { name: "Xu" });
  return within(heading.closest("section")!);
}

const text = (element: HTMLElement) => element.textContent?.replaceAll("\u00a0", " ");

beforeEach(() => window.history.replaceState(null, "", `/users/${userId}`));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a user's coins", () => {
  it("shows the balance and each change with its order", async () => {
    open(() =>
      coins(
        [
          change(3, { kind: "order_release", amount: 5_000, actor: null }),
          change(2, { kind: "order_payment", amount: -80_000, by_shop: true }),
          change(1),
        ],
        { balance: 40_000 },
      ),
    );
    const area = await section();
    const table = within(await area.findByRole("table", { name: "Xu" }));

    expect(text(area.getByRole("definition"))).toBe("40.000 xu (= 40.000 ₫)");
    expect(table.getByRole("columnheader", { name: "Người thực hiện" })).toBeVisible();
    const [released, spent, refunded] = table.getAllByRole("row").slice(1);
    expect(released).toHaveTextContent("Trả lại xu của đơn · NFV3");
    expect(released).toHaveTextContent("—");
    expect(spent).toHaveTextContent("Dùng cho đơn hàng (shop tạo hộ) · NFV2");
    expect(refunded).toHaveTextContent("Hoàn xu trả hàng · NFV1");
    expect(refunded).toHaveTextContent("Admin A");
    expect(within(refunded!).getByText("+115.000")).toHaveClass("credit-value");
    expect(within(spent!).getByText("−80.000")).toHaveClass("debit-value");
    expect(within(refunded!).getByRole("link", { name: "NFV1" })).toHaveAttribute(
      "href",
      `/store-orders/${orderId}`,
    );
  });

  it("says when the user has none", async () => {
    open(() => coins([], { balance: 0 }));
    const area = await section();
    expect(await area.findByText("Khách chưa có xu")).toBeVisible();
    expect(text(area.getByRole("definition"))).toBe("0 xu (= 0 ₫)");
  });

  it("keeps a kind it does not know, and an order that was deleted", async () => {
    open(() =>
      coins([change(2, { kind: "gift", order: { id: null, reference_code: "NFV2" } }), change(1)]),
    );
    const area = await section();
    const table = within(await area.findByRole("table"));
    expect(table.getByText(/Thay đổi xu/)).toHaveTextContent("Thay đổi xu · NFV2");
    expect(table.queryByRole("link", { name: "NFV2" })).toBeNull();
    expect(table.getByRole("link", { name: "NFV1" })).toBeVisible();
  });

  it("recovers from a failed read without hiding the rest of the user", async () => {
    let failed = false;
    open(() => {
      if (failed) return coins([change(1)]);
      failed = true;
      return Response.json({}, { status: 503 });
    });
    const area = await section();
    const retry = await area.findByRole("button", { name: "Thử lại" });
    expect(screen.getByRole("heading", { name: "Thông tin giới thiệu" })).toBeVisible();
    expect(area.queryByRole("definition")).not.toHaveTextContent("0 xu");
    fireEvent.click(retry);
    expect(await area.findByRole("link", { name: "NFV1" })).toBeVisible();
  });

  it("reads the next page and offers no way to change coins", async () => {
    const second = Promise.withResolvers<Response>();
    const fetcher = open((path) =>
      path.endsWith("page=2")
        ? second.promise
        : coins(
            Array.from({ length: 30 }, (_, index) => change(index + 1)),
            { total: 31 },
          ),
    );
    const area = await section();
    await area.findByRole("table");
    expect(area.queryByRole("textbox")).toBeNull();
    expect(area.queryByRole("spinbutton")).toBeNull();
    // The pager holds the only buttons.
    const pager = area.getByRole("navigation", { name: "Trang 1/2" });
    for (const button of area.getAllByRole("button")) expect(pager).toContainElement(button);
    fireEvent.click(area.getByRole("button", { name: "Sau" }));
    await area.findByRole("status");
    // The balance does not depend on the page of the history on screen.
    expect(text(area.getByRole("definition"))).toBe("115.000 xu (= 115.000 ₫)");
    await act(async () => second.resolve(coins([change(31)], { page: 2, total: 31 })));
    expect(await area.findByRole("link", { name: "NFV31" })).toBeVisible();
    await waitFor(() => expect(area.queryByRole("link", { name: "NFV1" })).toBeNull());
    expect(fetcher.mock.calls.map(([path]) => path)).toContain(
      `/api/backend/admin/users/${userId}/coins?page=2`,
    );
    expect(fetcher.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true);
  });
  it("keeps the Admin on the page while an account action is pending", async () => {
    const pending = Promise.withResolvers<Response>();
    const fetcher = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(
      async (path, init) => {
        if (init?.method === "POST") return pending.promise;
        if (path.includes("/coins")) return coins([change(1)], { total: 31 });
        return Response.json({
          data: { ...user, status: "suspended", account_actions: ["reactivate"] },
        });
      },
    );
    show(fetcher);
    const area = await section();
    expect(await area.findByRole("link", { name: "NFV1" })).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: "Mở khóa" }));
    await waitFor(() => expect(area.queryByRole("link", { name: "NFV1" })).toBeNull());
    expect(area.getByText(/NFV1/)).toBeVisible();
    expect(area.getByRole("button", { name: "Sau" })).toBeDisabled();
  });
});
