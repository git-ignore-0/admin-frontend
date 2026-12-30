import { selectOption } from "@/tests/select-option";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import { createRef, type Ref } from "react";
import type { NextRouter } from "next/router";
import { deferred } from "@/tests/deferred";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminNavigationProvider } from "@/components/admin-navigation-link";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderList } from "@/components/store-order-list";
import { ToastProvider } from "@/components/toast-provider";
import { adminDictionaries } from "@/lib/admin-i18n";
import { adminNavigation, resolveAdminBreadcrumbs } from "@/lib/admin-navigation";
import { api, apiEnvelope } from "@/lib/client-api";
import {
  readStoreOrderDeleteRecovery,
  writeStoreOrderDeleteRecovery,
} from "@/lib/store-order-delete-recovery";
import type { AdminUserDetail } from "@/lib/types";
import { adminDeliveredStoreOrderFixture, storeOrderFixture } from "@/tests/store-orders-fixture";

const navigation = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
let contentWidth = 1024;
let publishLocation = true;
const publicOrigin = "https://store.example.test";

vi.mock("@/lib/client-api", () => ({ apiEnvelope: vi.fn(), api: vi.fn() }));
vi.mock("@/lib/use-administrative-unit-names", () => ({
  useAdministrativeUnitNames: () => ({ loading: false, provinceName: null, wardName: null }),
}));
vi.mock("@mantine/hooks", async (original) => ({
  ...(await original<typeof import("@mantine/hooks")>()),
  useElementSize: () => ({ ref: { current: null }, width: contentWidth, height: 0 }),
}));
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore } = await import("react");
  const subscribe = (notify: () => void) => {
    window.addEventListener("popstate", notify);
    return () => window.removeEventListener("popstate", notify);
  };
  return {
    useRouter: () => navigation,
    usePathname: () => useSyncExternalStore(subscribe, () => window.location.pathname),
    useSearchParams: () => {
      const search = useSyncExternalStore(subscribe, () => window.location.search);
      return useMemo(() => new URLSearchParams(search), [search]);
    },
  };
});

beforeEach(() => {
  publishLocation = true;
  window.history.replaceState(null, "", "/store-orders");
  const replace = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replace(...args);
    if (publishLocation) window.dispatchEvent(new PopStateEvent("popstate"));
  });
});

afterEach(() => {
  cleanup();
  document.body.removeAttribute("data-admin-session");
  window.sessionStorage.clear();
  vi.mocked(window.history.replaceState).mockRestore();
  vi.unstubAllGlobals();
  contentWidth = 1024;
  vi.clearAllMocks();
});

function scene(locale: "vi" | "en" = "vi", showList = true, retire?: Ref<() => void>) {
  return (
    <RouterContext.Provider value={navigation as unknown as NextRouter}>
      <AdminI18nProvider initialLocale={locale}>
        <AdminQueryProvider ref={retire}>
          <ToastProvider>
            <AdminNavigationProvider value={navigation.push}>
              {showList && <StoreOrderList publicOrigin={publicOrigin} />}
            </AdminNavigationProvider>
          </ToastProvider>
        </AdminQueryProvider>
      </AdminI18nProvider>
    </RouterContext.Provider>
  );
}

function view(locale: "vi" | "en" = "vi") {
  return render(scene(locale));
}

it("groups actions in a row menu and shares only the clicked order", async () => {
  const first = storeOrderFixture({ status: "pending_delivery", allowed_actions: ["edit_note"] });
  const second = adminDeliveredStoreOrderFixture({
    id: "99999999-9999-4999-8999-999999999999",
    reference_code: "NFV-STORE-002",
    allowed_actions: ["delete", "edit_note"],
  });
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [first, second],
    meta: { page: 1, page_size: 20, total: 2 },
  });
  const token = "a2".repeat(32);
  vi.mocked(api).mockResolvedValue({ share_token: token });
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("ClipboardItem", undefined);
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  view("en");
  try {
    for (const order of [first, second]) {
      const record = await screen.findByRole("link", {
        name: new RegExp(`^${order.reference_code}:`),
      });
      const lastCell = within(record.closest("tr")!).getAllByRole("cell").at(-1)!;
      const trigger = within(lastCell).getByRole("button", { name: "Order actions" });
      expect(trigger).toHaveAccessibleDescription(order.reference_code);
      expect(screen.queryByRole("menu")).toBeNull();
      fireEvent.click(trigger);
      const menu = within(await screen.findByRole("menu"));
      expect(menu.getAllByRole("menuitem").map((node) => node.textContent)).toEqual([
        "Duplicate order",
        "Share",
        "Print order",
        "Internal note",
        ...(order === second ? ["Delete order"] : []),
      ]);
      expect(menu.getByRole("menuitem", { name: "Duplicate order" })).toHaveAttribute(
        "href",
        `/store-orders/new?duplicate=${order.id}`,
      );
      if (order === second) fireEvent.click(menu.getByRole("menuitem", { name: "Share" }));
      else {
        fireEvent.click(trigger);
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
      }
    }
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledExactlyOnceWith(
        `${publicOrigin}/store/orders/share/vi#token=${token}`,
      ),
    );
    expect(vi.mocked(api).mock.calls.map(([path]) => path)).toEqual([
      `admin/store-orders/${second.id}/share`,
    ]);
    expect(navigation.push).not.toHaveBeenCalled();
  } finally {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("prints a pending order and uses the latest details when list statuses are stale", async () => {
  const first = storeOrderFixture();
  const second = storeOrderFixture({
    id: "99999999-9999-4999-8999-999999999999",
    reference_code: "NFV-STORE-002",
  });
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [first, second],
    meta: { page: 1, page_size: 20, total: 2 },
  });
  vi.mocked(api)
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(storeOrderFixture({ ...second, status: "pending_delivery" }));
  view("en");
  const [firstButton, secondButton] = await screen.findAllByRole("button", {
    name: "Order actions",
  });

  fireEvent.click(firstButton);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Print order" }));
  const sheet = within(await screen.findByRole("dialog", { name: "Print order" }));
  expect(sheet.getByRole("heading", { name: "Order Sheet" })).toBeVisible();
  expect(sheet.getByRole("tab", { name: "Sales invoice" })).toBeDisabled();
  fireEvent.click(sheet.getByRole("radio", { name: "Tiếng Việt" }));
  expect(sheet.getByRole("heading", { name: "Phiếu đặt hàng" })).toBeVisible();
  fireEvent.click(sheet.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(secondButton);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Print order" }));
  const invoice = within(await screen.findByRole("dialog", { name: "Print order" }));
  expect(invoice.getByRole("heading", { name: "Invoice (Hóa đơn)" })).toBeVisible();
  expect(invoice.getByRole("article")).toHaveTextContent(second.reference_code);
  expect(invoice.getByRole("article")).not.toHaveTextContent(first.reference_code);
  fireEvent.click(invoice.getByRole("tab", { name: "Order sheet" }));
  expect(invoice.getByRole("heading", { name: "Order Sheet" })).toBeVisible();
  expect(vi.mocked(api).mock.calls.map(([path]) => path)).toEqual([
    `admin/store-orders/${first.id}`,
    `admin/store-orders/${second.id}`,
  ]);
});

it("opens the invoice for the clicked row and restores focus on Escape", async () => {
  const first = storeOrderFixture();
  const second = adminDeliveredStoreOrderFixture({
    id: "99999999-9999-4999-8999-999999999999",
    reference_code: "NFV-STORE-002",
  });
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [first, second],
    meta: { page: 1, page_size: 20, total: 2 },
  });
  vi.mocked(api).mockResolvedValue(second);
  view("en");

  const record = await screen.findByRole("link", { name: /^NFV-STORE-002:/ });
  const lastCell = within(record.closest("tr")!).getAllByRole("cell").at(-1)!;
  const opener = within(lastCell).getByRole("button", { name: "Order actions" });
  opener.focus();
  fireEvent.click(opener);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Print order" }));

  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("heading", { name: "Invoice (Hóa đơn)" })).toBeVisible();
  expect(vi.mocked(api).mock.calls.map(([path]) => path)).toEqual([
    `admin/store-orders/${second.id}`,
  ]);
  const closeButton = within(dialog).getAllByRole("button", { name: "Close" })[0];
  closeButton.focus();
  fireEvent.keyDown(closeButton, { key: "Escape" });
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  expect(opener).toHaveFocus();
});

it("shows an error and no print dialog when loading the order fails", async () => {
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [storeOrderFixture({ status: "pending_delivery" })],
    meta: { page: 1, page_size: 20, total: 1 },
  });
  vi.mocked(api).mockRejectedValue(new Error("network_error"));
  view("en");

  fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Print order" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("ignores a print response that arrives after the admin session is retired", async () => {
  const order = storeOrderFixture({ status: "pending_review" });
  const pending = deferred<typeof order>();
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [order],
    meta: { page: 1, page_size: 20, total: 1 },
  });
  vi.mocked(api).mockReturnValueOnce(pending.promise);
  const retire = createRef<() => void>();
  render(scene("en", true, retire));

  fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Print order" }));
  await waitFor(() => expect(api).toHaveBeenCalledOnce());
  act(() => retire.current!());
  await act(async () => pending.resolve(order));

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(document.querySelector(".store-order-invoice-portal")).toBeNull();
});

it("disables other print buttons while one order loads", async () => {
  const first = storeOrderFixture({ status: "pending_delivery" });
  const second = adminDeliveredStoreOrderFixture({
    id: "99999999-9999-4999-8999-999999999999",
    reference_code: "NFV-STORE-002",
  });
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [first, second],
    meta: { page: 1, page_size: 20, total: 2 },
  });
  const pending = deferred<typeof first>();
  vi.mocked(api).mockReturnValue(pending.promise);
  view("en");

  const [firstButton, secondButton] = await screen.findAllByRole("button", {
    name: "Order actions",
  });
  fireEvent.click(firstButton);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Print order" }));
  await waitFor(() => expect(secondButton).toBeDisabled());
  await act(async () => pending.resolve(first));
  expect(await screen.findByRole("dialog")).toBeVisible();
});

const userId = "24803641-2dce-4cac-8fc4-91e55f03e95f";
const otherUserId = "96615535-50c1-4fc9-b3cf-9048c65cdf52";

function storeUser(id: string, name: string, count = 0): AdminUserDetail {
  return {
    id,
    name,
    email: null,
    login_phone_number: "+84987654321",
    email_verified: false,
    phone: "+84987654321",
    address: "",
    province_code: "",
    ward_code: "",
    status: "active",
    date_joined: "2026-10-31T10:00:00Z",
    points_balance: 0,
    has_csa_membership: false,
    csa_summary: null,
    store_order_count: count,
    note: "",
    sales_rep: "",
    customer_support: "",
    referral_code: "",
    source: "organic",
    referrer: null,
    invited_count: 0,
  };
}

describe("Store order User filter", () => {
  it("sends exact ownership with the active filters, includes list context on the record link and clears only the owner", async () => {
    window.history.replaceState(
      null,
      "",
      `/store-orders?user_id=${userId}&search=NFV&status=delivered&payment_status=received&sort=created_asc&page=2`,
    );
    const order = adminDeliveredStoreOrderFixture();
    vi.mocked(apiEnvelope).mockImplementation(async (path) => {
      if (path.startsWith("admin/users/")) return { data: storeUser(userId, "Lan Nguyen", 21) };
      const query = new URLSearchParams(path.split("?")[1]);
      const page = Number(query.get("page"));
      return { data: [order], meta: { page, page_size: 20, total: 21 } };
    });
    view();
    const context = screen.getByRole("region", { name: "Đang lọc theo người dùng" });
    expect(await within(context).findByText("Lan Nguyen · 0987654321")).toBeVisible();
    expect(context).not.toHaveTextContent(userId);
    const link = await screen.findByRole("link", { name: /^NFV-STORE-001:/ });
    const params = Object.fromEntries(new URLSearchParams(window.location.search));
    expect(
      Object.fromEntries(new URL(link.getAttribute("href")!, window.location.href).searchParams),
    ).toEqual(params);
    const request = vi
      .mocked(apiEnvelope)
      .mock.calls.find(([path]) => path.startsWith("admin/store-orders?"))?.[0];
    expect(Object.fromEntries(new URLSearchParams(request?.split("?")[1]))).toEqual({
      ...params,
      page_size: "20",
    });
    expect(screen.getByRole("link", { name: "Tạo đơn hàng" })).toHaveAttribute(
      "href",
      "/store-orders/new",
    );
    fireEvent.click(within(context).getByRole("button", { name: "Bỏ lọc người dùng" }));
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({
      search: "NFV",
      status: "delivered",
      payment_status: "received",
      sort: "created_asc",
    });
    expect(screen.queryByRole("region", { name: "Đang lọc theo người dùng" })).toBeNull();
  });

  it("distinguishes a zero-order User from another filter missing all orders", async () => {
    window.history.replaceState(null, "", `/store-orders?user_id=${userId}&search=NFV`);
    vi.mocked(apiEnvelope).mockImplementation(async (path) =>
      path.startsWith("admin/users/")
        ? { data: storeUser(userId, "Lan Nguyen") }
        : { data: [], meta: { page: 1, page_size: 20, total: 0 } },
    );
    view();
    expect(await screen.findByText("Không có đơn hàng phù hợp.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
    expect(await screen.findByText("Người dùng này chưa có đơn hàng.")).toBeVisible();
    expect(window.location.search).toBe(`?user_id=${userId}`);
  });

  it.each(["", "bad", `${userId}&user_id=${userId}`])(
    "blocks an invalid or repeated owner (%s) before requesting orders",
    async (value) => {
      window.history.replaceState(null, "", `/store-orders?user_id=${value}`);
      view();
      expect(await screen.findByRole("alert")).toHaveTextContent("Bộ lọc người dùng không hợp lệ");
      expect(apiEnvelope).not.toHaveBeenCalled();
    },
  );

  it.each([403, 404, 503])(
    "keeps the owner filter and blocks the order read when identity lookup returns %s",
    async (status) => {
      window.history.replaceState(null, "", `/store-orders?user_id=${userId}`);
      vi.mocked(apiEnvelope).mockRejectedValue(
        Object.assign(new Error(status === 403 ? "forbidden" : "user_lookup"), { status }),
      );
      view();
      expect(await screen.findByRole("alert")).toBeVisible();
      expect(screen.getByRole("button", { name: "Bỏ lọc người dùng" })).toBeVisible();
      expect(window.location.search).toBe(`?user_id=${userId}`);
      expect(apiEnvelope).toHaveBeenCalledExactlyOnceWith(
        `admin/users/${userId}?locale=vi`,
        expect.any(Object),
      );
    },
  );

  it("ignores an old owner order response after switching to another User", async () => {
    const old = deferred<unknown>();
    window.history.replaceState(null, "", `/store-orders?user_id=${userId}`);
    vi.mocked(apiEnvelope).mockImplementation(async (path) => {
      if (path.startsWith("admin/users/"))
        return {
          data: path.includes(userId)
            ? storeUser(userId, "Lan Nguyen")
            : storeUser(otherUserId, "Hai Tran"),
        };
      if (path.includes(userId)) return old.promise as never;
      return {
        data: [storeOrderFixture({ reference_code: "SECOND-OWNER" })],
        meta: { page: 1, page_size: 20, total: 1 },
      };
    });
    view();
    await screen.findByText(/Lan Nguyen/);
    expect(await screen.findByText("Đang tải đơn hàng…")).toBeInTheDocument();
    await waitFor(() =>
      expect(apiEnvelope).toHaveBeenCalledWith(
        expect.stringContaining(`user_id=${userId}`),
        expect.any(Object),
      ),
    );
    act(() => window.history.replaceState(null, "", `/store-orders?user_id=${otherUserId}`));
    expect(screen.queryByText(/Lan Nguyen/)).toBeNull();
    expect(await screen.findByText("SECOND-OWNER")).toBeVisible();
    await act(async () =>
      old.resolve({
        data: [storeOrderFixture({ reference_code: "OLD-OWNER" })],
        meta: { page: 1, page_size: 20, total: 1 },
      }),
    );
    expect(screen.queryByText("OLD-OWNER")).toBeNull();
    expect(screen.getByText(/Hai Tran/)).toBeVisible();
  });

  it("leaves the User filter cleared when the old page shrinks before the router publishes the URL", async () => {
    const old = deferred<unknown>();
    window.history.replaceState(null, "", `/store-orders?user_id=${userId}&search=NFV&page=2`);
    vi.mocked(apiEnvelope).mockImplementation(async (path) => {
      if (path.startsWith("admin/users/")) return { data: storeUser(userId, "Lan Nguyen", 21) };
      if (path.includes(`user_id=${userId}`)) return old.promise as never;
      return {
        data: [storeOrderFixture({ reference_code: "CURRENT-ORDER" })],
        meta: { page: 1, page_size: 20, total: 1 },
      };
    });
    view();
    await waitFor(() =>
      expect(apiEnvelope).toHaveBeenCalledWith(
        expect.stringContaining(`user_id=${userId}`),
        expect.any(Object),
      ),
    );
    // Next writes history synchronously and publishes useSearchParams in a transition.
    publishLocation = false;
    fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc người dùng" }));
    await act(async () => old.resolve({ data: [], meta: { page: 2, page_size: 20, total: 1 } }));
    expect(window.location.search).toBe("?search=NFV");
    publishLocation = true;
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(await screen.findByText("CURRENT-ORDER")).toBeVisible();
  });

  it("keeps the owner on a transient order refresh and removes protected data on denial", async () => {
    window.history.replaceState(null, "", `/store-orders?user_id=${userId}`);
    const order = storeOrderFixture({ reference_code: "PRIVATE-ORDER" });
    let error: Error | undefined;
    let retry: Promise<never> | undefined;
    vi.mocked(apiEnvelope).mockImplementation(async (path) => {
      if (path.startsWith("admin/users/")) return { data: storeUser(userId, "Lan Nguyen", 1) };
      if (retry) return retry;
      if (error) throw error;
      return { data: [order], meta: { page: 1, page_size: 20, total: 1 } };
    });
    view();
    expect(await screen.findByText("PRIVATE-ORDER")).toBeVisible();
    error = new Error("network_error");
    fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByText("PRIVATE-ORDER")).toBeVisible();
    expect(screen.getByText(/Lan Nguyen/)).toBeVisible();
    error = Object.assign(new Error("forbidden"), { status: 403 });
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(screen.queryByText("PRIVATE-ORDER")).toBeNull());
    expect(screen.queryByText(/Lan Nguyen/)).toBeNull();
    expect(window.location.search).toBe(`?user_id=${userId}`);

    const pending = deferred<never>();
    retry = pending.promise;
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(screen.queryByText(/Lan Nguyen/)).toBeNull();
    await act(async () => pending.reject(new Error("network_error")));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByText(/Lan Nguyen/)).toBeNull();
    expect(screen.queryByText("PRIVATE-ORDER")).toBeNull();

    retry = undefined;
    error = undefined;
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("PRIVATE-ORDER")).toBeVisible();
    expect(screen.getByText(/Lan Nguyen/)).toBeVisible();
  });

  it.each(["browser history", "breadcrumb"])(
    "restores focus and scroll to the opened order after returning by %s",
    async (source) => {
      const order = storeOrderFixture();
      vi.mocked(apiEnvelope).mockResolvedValue({
        data: [order],
        meta: { page: 2, page_size: 20, total: 21 },
      });
      const listHref = "/store-orders?search=NFV&page=2";
      window.history.replaceState(null, "", listHref);
      const list = view();
      const link = await screen.findByRole("link", { name: /^NFV-STORE-001:/ });
      screen.getByRole("region", { name: "Đơn hàng Store" }).scrollLeft = 120;
      vi.stubGlobal("scrollX", 48);
      vi.stubGlobal("scrollY", 350);
      fireEvent.click(link);
      expect(navigation.push).toHaveBeenCalledExactlyOnceWith(
        `/store-orders/${order.id}?search=NFV&page=2`,
        expect.any(Object),
      );
      const state = window.history.state;
      list.rerender(scene("vi", false));
      vi.stubGlobal("scrollX", 0);
      vi.stubGlobal("scrollY", 0);
      const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
      try {
        if (source === "browser history") window.history.replaceState(state, "", listHref);
        else window.history.replaceState(null, "", `${listHref}#store-order-${order.id}`);
        list.rerender(scene());
        expect(await screen.findByRole("link", { name: /^NFV-STORE-001:/ })).toHaveFocus();
        expect(scrollTo).toHaveBeenCalledWith(48, 350);
        expect(screen.getByRole("region", { name: "Đơn hàng Store" }).scrollLeft).toBe(120);
      } finally {
        scrollTo.mockRestore();
      }
    },
  );
});

describe("Store order list", () => {
  it("discards a compact status draft when the desktop status tabs replace it", async () => {
    contentWidth = 360;
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [storeOrderFixture()],
      meta: { page: 1, page_size: 20, total: 1 },
    });
    const { rerender } = view();
    await screen.findByText("NFV-STORE-001");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    selectOption(screen.getByRole("combobox", { name: "Trạng thái" }), "cancelled");
    selectOption(screen.getByRole("combobox", { name: "Trạng thái tiền" }), "unconfirmed");
    contentWidth = 1024;
    rerender(scene());
    expect(screen.queryByRole("combobox", { name: "Trạng thái" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Áp dụng" })).toBeEnabled();
    expect(screen.getByRole("combobox", { name: "Trạng thái tiền" })).toHaveValue("Chưa thu tiền");
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(window.location.search).toContain("payment_status=unconfirmed");
    expect(new URLSearchParams(window.location.search).get("status")).toBeNull();
  });

  it.each([
    ["vi", "Đơn hàng", "Tạo đơn hàng"],
    ["en", "Orders", "Create order"],
  ] as const)(
    "opens the create order route with a localized %s breadcrumb",
    async (locale, list, create) => {
      vi.mocked(apiEnvelope).mockResolvedValue({
        data: [],
        meta: { page: 1, page_size: 20, total: 0 },
      });
      view(locale);

      await screen.findByText(
        locale === "vi" ? "Không có đơn hàng phù hợp." : "No matching Store orders.",
      );
      const href = screen.getByRole("link", { name: create }).getAttribute("href");
      expect(href).toBe("/store-orders/new");
      const dictionary = adminDictionaries[locale];
      const orders = adminNavigation(dictionary)
        .flatMap(({ items }) => items)
        .find(({ href }) => href === "/store-orders");
      expect(resolveAdminBreadcrumbs(href!, orders, dictionary)).toEqual([
        { label: list, href: "/store-orders" },
        { label: create },
      ]);
    },
  );

  it("moves the status filter into the toolbar at narrow widths and preserves the selection", async () => {
    contentWidth = 360;
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [storeOrderFixture()],
      meta: { page: 1, page_size: 20, total: 21 },
    });
    const { rerender } = view();
    await screen.findByText("NFV-STORE-001");
    expect(screen.queryByRole("radiogroup", { name: "Trạng thái" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    selectOption(screen.getByRole("combobox", { name: "Trạng thái" }), "cancelled");
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() =>
      expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain(
        "page=1&page_size=20&status=cancelled",
      ),
    );
    expect(screen.getByRole("button", { name: "Bộ lọc (1)" })).toBeVisible();

    contentWidth = 1024;
    rerender(scene());
    const statuses = screen.getByRole("radiogroup", { name: "Trạng thái" });
    expect(within(statuses).getByRole("radio", { name: "Đã hủy" })).toBeChecked();
    expect(screen.queryByRole("combobox", { name: "Trạng thái" })).not.toBeInTheDocument();
  });

  it.each([
    { data: [] },
    { data: {}, meta: { page: 1, page_size: 20, total: 0 } },
    { data: [null], meta: { page: 1, page_size: 20, total: 1 } },
  ])("does not cache a malformed server page %j", async (payload) => {
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce(payload as never)
      .mockResolvedValueOnce({
        data: [storeOrderFixture()],
        meta: { page: 1, page_size: 20, total: 1 },
      });
    view();
    const alert = await screen.findByRole("alert");
    fireEvent.click(within(alert).getByRole("button"));
    expect(await screen.findByText("NFV-STORE-001")).toBeVisible();
    expect(screen.getByText("0901234567")).toBeVisible();
    expect(apiEnvelope).toHaveBeenCalledTimes(2);
  });

  it("keeps delivered visible as a filter and as the order badge", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [storeOrderFixture({ status: "delivered" })],
      meta: { page: 1, page_size: 20, total: 21 },
    });
    view();
    const statuses = screen.getByRole("radiogroup", { name: "Trạng thái" });
    const delivered = within(statuses).getByRole("radio", { name: "Đã giao · Chờ thanh toán" });
    expect(delivered).toBeVisible();
    expect(
      await screen.findByText("Đã giao · Chờ thanh toán", {
        selector: ".store-order-status .mantine-Badge-label",
      }),
    ).toBeVisible();
    fireEvent.click(delivered);
    await waitFor(() => {
      expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("status=delivered");
    });
    expect(delivered).toBeChecked();
  });

  it("filters a complete all-orders snapshot locally without another loading state", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [
        storeOrderFixture(),
        storeOrderFixture({ id: "other", reference_code: "PAID-ORDER", status: "delivered" }),
      ],
      meta: { page: 1, page_size: 20, total: 2 },
    });
    view();
    await screen.findByText("PAID-ORDER");
    const tabs = within(screen.getByRole("radiogroup", { name: "Trạng thái" }));
    fireEvent.click(tabs.getByRole("radio", { name: "Chờ xác nhận" }));
    expect(screen.getByText("NFV-STORE-001")).toBeVisible();
    expect(screen.queryByText("PAID-ORDER")).not.toBeInTheDocument();
    expect(screen.queryByText("Đang tải đơn hàng…")).not.toBeInTheDocument();
    fireEvent.click(tabs.getByRole("radio", { name: "Tất cả" }));
    expect(screen.getByText("PAID-ORDER")).toBeVisible();
    expect(apiEnvelope).toHaveBeenCalledTimes(1);
  });

  it("caches server-filtered pages when all-orders is only a partial page", async () => {
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce({
        data: [storeOrderFixture()],
        meta: { page: 1, page_size: 20, total: 21 },
      })
      .mockResolvedValueOnce({
        data: [storeOrderFixture({ reference_code: "DELIVERED", status: "delivered" })],
        meta: { page: 1, page_size: 20, total: 1 },
      });
    view();
    await screen.findByText("NFV-STORE-001");
    const tabs = within(screen.getByRole("radiogroup", { name: "Trạng thái" }));
    fireEvent.click(tabs.getByRole("radio", { name: "Đã giao · Chờ thanh toán" }));
    await screen.findByText("DELIVERED");
    fireEvent.click(tabs.getByRole("radio", { name: "Tất cả" }));
    expect(screen.getByText("NFV-STORE-001")).toBeVisible();
    fireEvent.click(tabs.getByRole("radio", { name: "Đã giao · Chờ thanh toán" }));
    expect(screen.getByText("DELIVERED")).toBeVisible();
    expect(screen.queryByText("Đang tải đơn hàng…")).not.toBeInTheDocument();
    expect(apiEnvelope).toHaveBeenCalledTimes(2);
  });

  it("never restores a previously cached tab after a later tab denies access", async () => {
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce({
        data: [storeOrderFixture({ reference_code: "PRIVATE-ORDER" })],
        meta: { page: 1, page_size: 20, total: 21 },
      })
      .mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));
    view();
    expect(await screen.findByText("PRIVATE-ORDER")).toBeVisible();
    const tabs = within(screen.getByRole("radiogroup", { name: "Trạng thái" }));
    fireEvent.click(tabs.getByRole("radio", { name: "Đã giao · Chờ thanh toán" }));
    await screen.findByRole("alert");
    fireEvent.click(tabs.getByRole("radio", { name: "Tất cả" }));
    expect(screen.queryByText("PRIVATE-ORDER")).not.toBeInTheDocument();
    expect(apiEnvelope).toHaveBeenCalledTimes(2);
  });

  it("keeps payment-status filters distinct from order states", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [
        storeOrderFixture({
          reference_code: "UNPAID",
          status: "delivered",
        }),
        storeOrderFixture({
          id: "other",
          reference_code: "PAID",
          status: "completed",
          payment_status: "received",
          payment_method: "cash",
        }),
      ],
      meta: { page: 1, page_size: 20, total: 2 },
    });
    view();
    await screen.findByText("PAID");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    const money = screen.getByRole("combobox", { name: "Trạng thái tiền" });
    fireEvent.click(money);
    expect(screen.getByRole("option", { name: "Đã thu tiền" })).toBeVisible();
    fireEvent.keyDown(money, { key: "Escape" });
    selectOption(money, "unconfirmed");
    expect(screen.getByText("PAID")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(screen.getByText("UNPAID")).toBeVisible();
    expect(screen.queryByText("PAID")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
    selectOption(screen.getByRole("combobox", { name: "Trạng thái tiền" }), "received");
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(screen.getByText("PAID")).toBeVisible();
    expect(screen.queryByText("UNPAID")).not.toBeInTheDocument();
    expect(apiEnvelope).toHaveBeenCalledTimes(1);
  });

  it("keeps the same order rows and footer while only the refresh button shows loading", async () => {
    let resolve!: (value: {
      data: ReturnType<typeof storeOrderFixture>[];
      meta: { page: number; page_size: number; total: number };
    }) => void;
    const reply = new Promise<Parameters<typeof resolve>[0]>((done) => {
      resolve = done;
    });
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce({
        data: [storeOrderFixture()],
        meta: { page: 1, page_size: 20, total: 21 },
      })
      .mockReturnValue(reply);
    view();
    const announcement = screen.getByRole("status");
    const loadingList = announcement.closest("[data-list-paper]")!;
    const loadingScroll = loadingList.querySelector<HTMLElement>(
      '[role="region"][aria-hidden="true"]',
    );
    expect(loadingScroll).not.toHaveAttribute("tabindex");
    const loadingWidth = loadingScroll?.style.getPropertyValue("--table-min-width");
    expect(loadingWidth).toBe("calc(56.25rem * var(--mantine-scale))");
    expect(loadingScroll?.querySelectorAll("th")).toHaveLength(8);
    expect(loadingScroll?.querySelector("tbody tr")?.children).toHaveLength(8);
    expect(loadingScroll?.querySelector("tbody tr > :nth-child(5)")).toHaveStyle({
      textAlign: "right",
    });
    expect(loadingScroll?.querySelector("a, button, input, [tabindex]")).toBeNull();
    expect(loadingList.querySelectorAll("table")).toHaveLength(1);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    await screen.findByText("NFV-STORE-001");

    const scroll = screen.getByRole("region", { name: "Đơn hàng Store" });
    const paper = scroll.closest("[data-list-paper]")!;
    expect(paper).toBe(loadingList);
    expect(scroll.style.getPropertyValue("--table-min-width")).toBe(loadingWidth);
    expect(paper.querySelectorAll("table")).toHaveLength(1);
    expect(scroll).toHaveAttribute("tabindex", "0");
    expect(within(scroll).getAllByRole("columnheader")).toHaveLength(8);
    const next = within(paper as HTMLElement).getByRole("button", { name: "Sau" });
    expect(next.closest("footer")).not.toBeNull();
    expect(scroll).not.toContainElement(next);

    const refresh = screen.getByRole("button", { name: "Làm mới" });
    fireEvent.click(refresh);
    expect(refresh).toHaveAttribute("aria-busy", "true");
    expect(next).toBeDisabled();
    expect(within(scroll).getByText("NFV-STORE-001")).toBeVisible();
    expect(within(paper as HTMLElement).queryByRole("status")).not.toBeInTheDocument();
    expect(paper.querySelectorAll("table")).toHaveLength(1);
    await act(async () =>
      resolve({
        data: [storeOrderFixture({ reference_code: "REFRESHED" })],
        meta: { page: 1, page_size: 20, total: 21 },
      }),
    );
    expect(await screen.findByText("REFRESHED")).toBeVisible();
    expect(screen.getByRole("region", { name: "Đơn hàng Store" })).toBe(scroll);
    expect(next).toBeEnabled();
    expect(apiEnvelope).toHaveBeenCalledTimes(2);
  });

  it("keeps an empty result and its footer visible while refreshing", async () => {
    const empty = { data: [], meta: { page: 1, page_size: 20, total: 0 } };
    const pending = deferred<typeof empty>();
    vi.mocked(apiEnvelope).mockResolvedValueOnce(empty).mockReturnValueOnce(pending.promise);
    view();
    const message = await screen.findByText("Không có đơn hàng phù hợp.");
    const count = screen.getByText("0 kết quả");
    const refresh = screen.getByRole("button", { name: "Làm mới" });
    fireEvent.click(refresh);
    expect(message).toBeVisible();
    expect(count).toBeVisible();
    expect(refresh).toHaveAttribute("aria-busy", "true");
    await act(async () => pending.resolve(empty));
    expect(refresh).toBeEnabled();
    expect(apiEnvelope).toHaveBeenCalledTimes(2);
  });

  it("invalidates every cached tab with the dedicated refresh button", async () => {
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce({
        data: [storeOrderFixture()],
        meta: { page: 1, page_size: 20, total: 1 },
      })
      .mockResolvedValueOnce({
        data: [storeOrderFixture({ status: "delivered" })],
        meta: { page: 1, page_size: 20, total: 1 },
      });
    view();
    await screen.findByText("NFV-STORE-001");
    fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
    await screen.findByText("Đã giao · Chờ thanh toán", { selector: ".mantine-Badge-label" });
    const tabs = within(screen.getByRole("radiogroup", { name: "Trạng thái" }));
    fireEvent.click(tabs.getByRole("radio", { name: "Chờ xác nhận" }));
    expect(screen.getByText("Không có đơn hàng phù hợp.")).toBeVisible();
    expect(apiEnvelope).toHaveBeenCalledTimes(2);
  });

  it.each([20, 0])(
    "recovers page two after refreshing a filtered list whose total drops to %i",
    async (total) => {
      vi.mocked(apiEnvelope)
        .mockResolvedValueOnce({
          data: [storeOrderFixture({ reference_code: "ALL" })],
          meta: { page: 1, page_size: 20, total: 21 },
        })
        .mockResolvedValueOnce({
          data: [storeOrderFixture({ reference_code: "PENDING-1" })],
          meta: { page: 1, page_size: 20, total: 21 },
        })
        .mockResolvedValueOnce({
          data: [storeOrderFixture({ reference_code: "PENDING-2" })],
          meta: { page: 2, page_size: 20, total: 21 },
        })
        .mockResolvedValueOnce({ data: [], meta: { page: 2, page_size: 20, total } })
        .mockResolvedValueOnce({
          data: total ? [storeOrderFixture({ reference_code: "REMAINING" })] : [],
          meta: { page: 1, page_size: 20, total },
        });
      view();
      await screen.findByText("ALL");
      const pending = within(screen.getByRole("radiogroup", { name: "Trạng thái" })).getByRole(
        "radio",
        { name: "Chờ xác nhận" },
      );
      fireEvent.click(pending);
      await screen.findByText("PENDING-1");
      fireEvent.click(screen.getByRole("button", { name: "Sau" }));
      await screen.findByText("PENDING-2");
      fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
      if (total) expect(await screen.findByText("REMAINING")).toBeVisible();
      else await waitFor(() => expect(apiEnvelope).toHaveBeenCalledTimes(5));
      await waitFor(() => expect(screen.queryByText("Đang tải đơn hàng…")).not.toBeInTheDocument());
      if (total) expect(screen.queryByText("Không có đơn hàng phù hợp.")).not.toBeInTheDocument();
      else expect(screen.getByText("Không có đơn hàng phù hợp.")).toBeVisible();
      expect(pending).toBeChecked();
      const path = vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0] as string;
      expect(path).toContain("page=1&");
      expect(path).toContain("status=pending_review");
      expect(apiEnvelope).toHaveBeenCalledTimes(5);
    },
  );

  it("keeps the current page when refreshing still leaves it in range", async () => {
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce({
        data: [storeOrderFixture({ reference_code: "FIRST" })],
        meta: { page: 1, page_size: 20, total: 21 },
      })
      .mockResolvedValueOnce({
        data: [storeOrderFixture({ reference_code: "SECOND" })],
        meta: { page: 2, page_size: 20, total: 21 },
      })
      .mockResolvedValueOnce({
        data: [storeOrderFixture({ reference_code: "UPDATED" })],
        meta: { page: 2, page_size: 20, total: 22 },
      });
    view();
    await screen.findByText("FIRST");
    fireEvent.click(screen.getByRole("button", { name: "Sau" }));
    await screen.findByText("SECOND");
    fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
    expect(await screen.findByText("UPDATED")).toBeVisible();
    expect(screen.getByRole("button", { name: "Trước" })).toBeEnabled();
    expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("page=2&");
    expect(apiEnvelope).toHaveBeenCalledTimes(3);
  });

  it("renders paid and CSA-benefit orders with separate order/payment states", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [
        storeOrderFixture(),
        storeOrderFixture({
          id: "99999999-9999-4999-8999-999999999999",
          reference_code: "NFV-STORE-002",
          status: "pending_review",
          payment_status: "not_required",
          subtotal_vnd: "0",
          shipping_fee_vnd: "0",
          total_vnd: "0",
        }),
      ],
      meta: { page: 1, page_size: 20, total: 2 },
    });
    view();

    expect(await screen.findByText("NFV-STORE-001")).toBeVisible();
    expect(
      within(screen.getByRole("radiogroup", { name: "Trạng thái" })).getByRole("radio", {
        name: "Hoàn thành",
      }),
    ).toBeVisible();
    expect(
      screen.getAllByText("Chờ xác nhận", {
        selector: ".store-order-status .mantine-Badge-label",
      }),
    ).toHaveLength(2);
    expect(
      screen.queryByText("Chưa xác nhận tiền", {
        selector: ".store-order-status .mantine-Badge-label",
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Dùng điểm CSA")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    expect(screen.getByRole("combobox", { name: "Trạng thái tiền" })).toBeVisible();
    const zeroOrder = screen.getByRole("link", { name: /NFV-STORE-002/u });
    expect(zeroOrder.tagName).toBe("A");
    expect(zeroOrder).toHaveAttribute("href", "/store-orders/99999999-9999-4999-8999-999999999999");
    expect(zeroOrder.closest("tr")).not.toHaveAttribute("role", "link");
    expect(within(zeroOrder.closest("tr")!).getAllByRole("cell")[4]).toHaveTextContent(/^0\s*₫$/u);
    const paidOrder = screen.getByRole("link", { name: /NFV-STORE-001/u });
    const cells = within(paidOrder.closest("tr")!).getAllByRole("cell");
    expect(cells).toHaveLength(8);
    expect(cells[0]).not.toHaveTextContent("Tạo lúc:");
    expect(cells[0].querySelector("time")).toHaveAttribute(
      "dateTime",
      storeOrderFixture().placed_at,
    );
    expect(cells[5]).not.toHaveTextContent("Hạn xử lý");
    expect(screen.getByText(/105\.000/)).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveClass("mantine-TextInput-input");
    for (const select of screen.getAllByRole("combobox")) {
      expect(select).toHaveClass("mantine-Select-input");
    }
    expect(screen.getByRole("button", { name: "Tìm kiếm" })).toHaveClass("mantine-ActionIcon-root");
    expect(
      screen.getAllByText("Chờ xác nhận", {
        selector: ".store-order-status .mantine-Badge-label",
      })[0],
    ).toBeVisible();
  });

  it("shows a cancelled order without presenting the old checkout deadline", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [storeOrderFixture({ status: "cancelled" })],
      meta: { page: 1, page_size: 20, total: 1 },
    });
    view();
    const cancelled = await screen.findByRole("link", { name: /NFV-STORE-001/u });
    const row = cancelled.closest("tr")!;
    expect(row.querySelectorAll(".mantine-Badge-root")).toHaveLength(2);
    expect(within(row).getByText("Đã hủy", { selector: ".mantine-Badge-label" })).toBeVisible();
    expect(within(row).queryByText(/Hạn xử lý:/u)).not.toBeInTheDocument();
  });

  it.each(["0901234567", "090", "4567"])("sends phone search %s unchanged", async (search) => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [storeOrderFixture()],
      meta: { page: 1, page_size: 20, total: 21 },
    });
    view();
    await screen.findByText("NFV-STORE-001");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: search } });
    fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm" }));
    await waitFor(() => {
      const path = String(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]);
      expect(new URLSearchParams(path.split("?")[1]).get("search")).toBe(search);
    });
  });

  it("sends explicit payment filtering, search, sort and page to the server", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [storeOrderFixture()],
      meta: { page: 1, page_size: 20, total: 21 },
    });
    view();
    await screen.findByText("NFV-STORE-001");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  Nguyễn An  " } });
    fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm" }));
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Trạng thái" })).getByRole("radio", {
        name: "Đã hủy",
      }),
    );
    const filters = screen.getByRole("button", { name: "Bộ lọc" });
    await waitFor(() => expect(filters).toBeEnabled());
    fireEvent.click(filters);
    expect(screen.getByRole("combobox", { name: "Trạng thái tiền" })).toBeEnabled();
    selectOption(screen.getByRole("combobox", { name: "Trạng thái tiền" }), "unconfirmed");
    expect(screen.queryByRole("combobox", { name: "Sắp xếp" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    fireEvent.click(await screen.findByRole("button", { name: "Tổng cộng" }));

    await waitFor(() => {
      const path = vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0] as string;
      expect(path).toContain("page=1&page_size=20&search=Nguy%E1%BB%85n+An");
      expect(path).toContain("status=cancelled");
      expect(path).toContain("payment_status=unconfirmed");
      expect(path).toContain("sort=total_desc");
    });

    const nextPage = await screen.findByRole("button", { name: "Sau" });
    await waitFor(() => expect(nextPage).toBeEnabled());
    fireEvent.click(nextPage);
    await waitFor(() => expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("page=2"));
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
    const paymentStatus = screen.getByRole("combobox", { name: "Trạng thái tiền" });
    await waitFor(() => expect(paymentStatus).toBeEnabled());
    selectOption(paymentStatus, "");
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Trạng thái" })).getByRole("radio", {
        name: "Đã hủy",
      }),
    );
    await waitFor(() => {
      const path = vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0] as string;
      expect(path).toContain("page=1");
      expect(path).not.toContain("payment_status=");
    });
  });

  it("sorts every page on the server from the column headings", async () => {
    window.history.replaceState(null, "", "/store-orders?page=3");
    vi.mocked(apiEnvelope).mockImplementation(async (path) => ({
      data: [storeOrderFixture()],
      meta: {
        page: Number(new URLSearchParams(path.split("?")[1]).get("page")),
        page_size: 20,
        total: 100,
      },
    }));
    view();
    const requested = () =>
      new URLSearchParams((vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0] as string).split("?")[1]);
    const heading = (name: string) => screen.getByRole("columnheader", { name });
    const sortBy = async (name: string) => {
      const button = await screen.findByRole("button", { name });
      button.focus();
      fireEvent.click(button);
    };

    await screen.findByText("NFV-STORE-001");
    expect(heading("Đơn hàng")).toHaveAttribute("aria-sort", "descending");
    expect(heading("Tổng cộng")).not.toHaveAttribute("aria-sort");
    for (const [name, sort, direction] of [
      ["Tổng cộng", "total_desc", "descending"],
      ["Tổng cộng", "total_asc", "ascending"],
      ["Ngày giao", "delivery_date_desc", "descending"],
      ["Người nhận", "recipient_asc", "ascending"],
      ["Người nhận", "recipient_desc", "descending"],
    ]) {
      await sortBy(name);
      await waitFor(() => expect(requested().get("sort")).toBe(sort));
      expect(requested().get("page")).toBe("1");
      expect(window.location.search).toBe(`?sort=${sort}`);
      await screen.findByText("NFV-STORE-001");
      expect(heading(name)).toHaveAttribute("aria-sort", direction);
      expect(screen.getByRole("button", { name })).toHaveFocus();
    }
    // The default order stays out of the URL.
    await sortBy("Đơn hàng");
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("keeps the sort order when filters are cleared", async () => {
    window.history.replaceState(null, "", "/store-orders?search=NFV&sort=total_asc");
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [],
      meta: { page: 1, page_size: 20, total: 0 },
    });
    view();
    fireEvent.click(await screen.findByRole("button", { name: "Xóa bộ lọc" }));
    expect(window.location.search).toBe("?sort=total_asc");
  });

  it("labels who created each order and filters by it", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [
        storeOrderFixture({ reference_code: "BY-CUSTOMER", source: "customer" }),
        adminDeliveredStoreOrderFixture({
          id: "99999999-9999-4999-8999-999999999999",
          reference_code: "BY-ADMIN",
        }),
      ],
      meta: { page: 1, page_size: 20, total: 2 },
    });
    view();
    expect(await screen.findByText("Đơn khách")).toBeVisible();
    expect(screen.getByText("Đơn Admin tạo")).toBeVisible();

    const filters = screen.getByRole("button", { name: "Bộ lọc" });
    await waitFor(() => expect(filters).toBeEnabled());
    fireEvent.click(filters);
    selectOption(screen.getByRole("combobox", { name: "Nguồn đơn" }), "admin");
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    // The complete first page is already cached, so the filter narrows it without a new request.
    await waitFor(() =>
      expect(within(screen.getByRole("table")).queryByText("Đơn khách")).toBeNull(),
    );
    expect(within(screen.getByRole("table")).getByText("Đơn Admin tạo")).toBeVisible();
    expect(window.location.search).toContain("source=admin");
  });

  it("filters overdue orders on the server and flags them in the list", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [storeOrderFixture({ is_overdue: true, status: "shipping" })],
      meta: { page: 1, page_size: 20, total: 1 },
    });
    view();
    expect(await screen.findByText("Quá ngày giao")).toBeVisible();

    const filters = screen.getByRole("button", { name: "Bộ lọc" });
    await waitFor(() => expect(filters).toBeEnabled());
    fireEvent.click(filters);
    selectOption(screen.getByRole("combobox", { name: "Ngày giao" }), "overdue");
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() => expect(window.location.search).toContain("overdue=true"));
    await waitFor(() =>
      expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("overdue=true"),
    );
  });

  it("shows error/retry and empty matching states without stale rows", async () => {
    vi.mocked(apiEnvelope)
      .mockRejectedValueOnce(new Error("network_error"))
      .mockResolvedValueOnce({ data: [], meta: { page: 1, page_size: 20, total: 0 } });
    view();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/Không thể kết nối/)).toBeVisible();
    fireEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("Không có đơn hàng phù hợp.")).toBeVisible();
    expect(screen.queryByText("NFV-STORE-001")).not.toBeInTheDocument();
  });

  it("uses the shared localized permission error convention", async () => {
    vi.mocked(apiEnvelope).mockRejectedValueOnce(new Error("forbidden"));
    view();

    expect(
      await screen.findByText("Tài khoản không có quyền thực hiện thao tác này."),
    ).toBeVisible();
  });

  it("ignores an older response after filters trigger a newer request", async () => {
    let resolveOld!: (value: unknown) => void;
    vi.mocked(apiEnvelope)
      .mockImplementationOnce(() => new Promise((resolve) => (resolveOld = resolve)) as never)
      .mockResolvedValueOnce({
        data: [storeOrderFixture({ reference_code: "LATEST" })],
        meta: { page: 1, page_size: 20, total: 1 },
      });
    view();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Trạng thái" })).getByRole("radio", {
        name: "Chờ xác nhận",
      }),
    );
    expect(await screen.findByText("LATEST")).toBeVisible();
    resolveOld({
      data: [storeOrderFixture({ reference_code: "STALE" })],
      meta: { page: 1, page_size: 20, total: 1 },
    });
    await waitFor(() => expect(screen.queryByText("STALE")).not.toBeInTheDocument());
  });
});

it.each([
  [
    "vi",
    [
      "Đơn hàng",
      "Người nhận",
      "Nguồn đơn",
      "Ngày giao",
      "Tổng cộng",
      "Trạng thái",
      "Trạng thái tiền",
      "Thao tác đơn hàng",
    ],
  ],
  [
    "en",
    [
      "Order",
      "Recipient",
      "Order source",
      "Delivery date",
      "Total",
      "Status",
      "Payment status",
      "Order actions",
    ],
  ],
] as const)(
  "shows delivery in its own column with the same numeric date formats in %s",
  async (locale, headers) => {
    const order = storeOrderFixture({
      delivery_date: "2026-11-20",
      placed_at: "2026-11-28T18:30:00Z",
    });
    const historical = adminDeliveredStoreOrderFixture({
      id: "historical",
      reference_code: "HISTORICAL",
    });
    const csa = storeOrderFixture({
      id: "csa",
      reference_code: "CSA-001",
      delivery_date: "2026-12-01",
      csa: {
        round: {
          id: "round",
          name: "CSA December",
          status: "closed",
          sequence: 1,
          opens_at: order.server_time,
          closes_at: order.server_time,
          delivery_date: "2026-12-01",
          server_time: order.server_time,
        },
        selection: {
          id: "selection",
          round_id: "round",
          order_id: "csa",
          membership_id: "membership",
          state: "locked",
          revision: 1,
          reopen_until: null,
          server_time: order.server_time,
          lines: [],
        },
      },
    });
    const legacy = storeOrderFixture({
      id: "legacy",
      reference_code: "LEGACY",
      delivery_date: null,
    });
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [order, historical, csa, legacy],
      meta: { page: 1, page_size: 20, total: 4 },
    });
    view(locale);
    const table = within(await screen.findByRole("table"));
    const columns = table.getAllByRole("columnheader");
    expect(columns.map((cell) => cell.textContent)).toEqual(headers);
    expect(columns.every((cell) => cell.getAttribute("scope") === "col")).toBe(true);
    for (const [item, label, iso] of [
      [order, "20/11/2026", order.delivery_date],
      [historical, "29/10/2026", historical.delivery_date],
      [csa, "01/12/2026", csa.delivery_date],
      [legacy, "—", null],
    ] as const) {
      const link = table.getByRole("link", { name: new RegExp(`^${item.reference_code}:`) });
      const cells = within(link.closest("tr")!).getAllByRole("cell");
      expect(cells).toHaveLength(8);
      expect(cells[0]).toContainElement(link);
      expect(cells[0].querySelectorAll("time")).toHaveLength(1);
      expect(cells[0]).not.toHaveTextContent(headers[3]);
      expect(cells[3].textContent).toBe(label);
      if (iso) expect(cells[3].querySelector("time")).toHaveAttribute("datetime", iso);
      else expect(cells[3].querySelector("time")).toBeNull();
    }
    const orderLink = table.getByRole("link", { name: /^NFV-STORE-001:/ });
    const row = orderLink.closest("tr")!;
    const [reference, recipient, creator, delivery, amount] = within(row).getAllByRole("cell");
    expect(creator).toHaveTextContent(locale === "vi" ? "Đơn khách" : "Customer order");
    expect(reference.querySelector("time")).toHaveTextContent("29/11/2026 01:30");
    expect(reference).not.toHaveTextContent("20/11/2026");
    expect(recipient).toHaveTextContent("0901234567");
    expect(delivery).toHaveStyle({ whiteSpace: "nowrap" });
    expect(amount).toHaveStyle({ textAlign: "right" });
    expect(orderLink).toHaveAttribute("href", `/store-orders/${order.id}`);
    fireEvent.click(orderLink);
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(
      `/store-orders/${order.id}`,
      expect.any(Object),
    );
    navigation.push.mockClear();
    fireEvent.click(row);
    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(
      `/store-orders/${order.id}`,
      expect.any(Object),
    );
  },
);

it("shows every order state as a filter", async () => {
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [storeOrderFixture({ status: "cancelled" })],
    meta: { page: 1, page_size: 20, total: 21 },
  });
  view();
  await screen.findByRole("link", { name: /NFV-STORE-001/u });
  const tabs = within(screen.getByRole("radiogroup", { name: "Trạng thái" }));
  expect(tabs.getAllByRole("radio")).toHaveLength(9);
  fireEvent.click(tabs.getByRole("radio", { name: "Hoàn thành" }));
  await waitFor(() =>
    expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("status=completed"),
  );
});

it("checks the current order before confirming deletion and refreshes the list", async () => {
  document.body.dataset.adminSession = "list-delete-test";
  const order = adminDeliveredStoreOrderFixture();
  const path = `admin/store-orders/${order.id}`;
  vi.mocked(apiEnvelope)
    .mockResolvedValueOnce({
      data: [order],
      meta: { page: 1, page_size: 20, total: 1 },
    })
    .mockImplementationOnce(async (url, init) => {
      expect(url).toBe(path + "/delete");
      const { idempotency_key } = JSON.parse(String(init?.body));
      return {
        data: { id: order.id, deleted: true },
        meta: {
          action_receipt: {
            order_id: order.id,
            action: "delete",
            idempotency_key,
          },
        },
      };
    })
    .mockResolvedValue({ data: [], meta: { page: 1, page_size: 20, total: 0 } });
  vi.mocked(api).mockResolvedValue(order);
  view("en");
  fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete order" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(order.reference_code);
  expect(apiEnvelope).toHaveBeenCalledTimes(1);
  expect(vi.mocked(api).mock.calls[0][0]).toBe(path);
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete order" }));
  await waitFor(() => expect(apiEnvelope).toHaveBeenCalledTimes(3));
  expect(
    window.sessionStorage.getItem(`nfv-admin-store-order-delete:v1:list-delete-test:${order.id}`),
  ).toBeNull();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("button", { name: "Order actions" })).toBeNull();
  expect(navigation.push).not.toHaveBeenCalled();
});

it("withholds deletion when the fresh order no longer allows it", async () => {
  const order = adminDeliveredStoreOrderFixture();
  const fresh = { ...order, allowed_actions: [] };
  vi.mocked(apiEnvelope)
    .mockResolvedValueOnce({
      data: [order],
      meta: { page: 1, page_size: 20, total: 1 },
    })
    .mockResolvedValue({ data: [fresh], meta: { page: 1, page_size: 20, total: 1 } });
  vi.mocked(api).mockResolvedValue(fresh);
  view("en");
  fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete order" }));
  await waitFor(() => expect(apiEnvelope).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(vi.mocked(apiEnvelope).mock.calls.some(([url]) => url.endsWith("/delete"))).toBe(false);
});

it("opens the current note from the menu and saves it without navigating", async () => {
  const row = storeOrderFixture({ allowed_actions: ["edit_note"] });
  const detail = { ...row, admin_note: "Giao sáng", updated_at: "2026-11-01T08:00:00Z" };
  vi.mocked(apiEnvelope)
    .mockResolvedValueOnce({
      data: [row],
      meta: { page: 1, page_size: 20, total: 1 },
    })
    .mockImplementationOnce(async (_, init) => {
      const { idempotency_key } = JSON.parse(String(init?.body));
      return {
        data: { ...detail, admin_note: "Giao chiều" },
        meta: {
          action_receipt: {
            order_id: row.id,
            action: "edit_note",
            idempotency_key,
          },
        },
      };
    });
  vi.mocked(api).mockResolvedValue(detail);
  view();
  fireEvent.click(await screen.findByRole("button", { name: "Thao tác đơn hàng" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Ghi chú nội bộ" }));
  const dialog = await screen.findByRole("dialog");
  const input = within(dialog).getByRole("textbox");
  expect(input).toHaveValue("Giao sáng");
  await waitFor(() => expect(input).toHaveFocus());
  expect(input).toHaveProperty("selectionStart", detail.admin_note.length);
  expect(input).toHaveProperty("selectionEnd", detail.admin_note.length);
  expect(vi.mocked(api).mock.calls[0][0]).toBe(`admin/store-orders/${row.id}`);
  fireEvent.change(input, { target: { value: " Giao chiều " } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Lưu ghi chú" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const [url, init] = vi.mocked(apiEnvelope).mock.calls[1];
  expect(url).toBe(`admin/store-orders/${row.id}/edit-note`);
  expect(JSON.parse(String(init?.body))).toEqual({
    admin_note: "Giao chiều",
    expected_updated_at: detail.updated_at,
    idempotency_key: expect.any(String),
  });
  expect(navigation.push).not.toHaveBeenCalled();
});

it("reloads a conflicting note and checks the latest capability before saving", async () => {
  const row = storeOrderFixture({ allowed_actions: ["edit_note"], admin_note: "Old" });
  vi.mocked(apiEnvelope)
    .mockResolvedValueOnce({
      data: [row],
      meta: { page: 1, page_size: 20, total: 1 },
    })
    .mockRejectedValueOnce(Object.assign(new Error("store_order_state_conflict"), { status: 409 }));
  vi.mocked(api)
    .mockResolvedValueOnce(row)
    .mockResolvedValueOnce({ ...row, admin_note: "Updated", allowed_actions: [] });
  view("en");
  fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Internal note" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "My edit" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save note" }));
  fireEvent.click(await screen.findByRole("button", { name: "Load latest state" }));
  expect(await screen.findByDisplayValue("Updated")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Save note" })).toBeDisabled();
  expect(apiEnvelope).toHaveBeenCalledTimes(2);
});

async function openNote() {
  fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Internal note" }));
  return within(await screen.findByRole("dialog"));
}

it("keeps the original note request when reopening after a lost response", async () => {
  const row = storeOrderFixture({ allowed_actions: ["edit_note"], admin_note: "Old" });
  const retry = deferred<void>();
  vi.mocked(apiEnvelope)
    .mockResolvedValueOnce({
      data: [row],
      meta: { page: 1, page_size: 20, total: 1 },
    })
    .mockRejectedValueOnce(new Error("network_error"))
    .mockImplementationOnce(async (_, init) => {
      await retry.promise;
      const { idempotency_key } = JSON.parse(String(init?.body));
      return {
        data: { ...row, admin_note: "" },
        meta: {
          action_receipt: {
            order_id: row.id,
            action: "edit_note",
            idempotency_key,
          },
        },
      };
    });
  vi.mocked(api).mockResolvedValue(row);
  view("en");
  const first = await openNote();
  fireEvent.change(first.getByRole("textbox"), { target: { value: "" } });
  fireEvent.click(first.getByRole("button", { name: "Save note" }));
  await first.findByRole("alert");
  fireEvent.click(first.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const next = await openNote();
  expect(next.getByRole("textbox")).toBeDisabled();
  expect(next.getByRole("textbox")).toHaveValue("");
  fireEvent.click(next.getByRole("button", { name: /Retry/ }));
  await next.findByRole("button", { name: "Processing…" });
  expect(next.getByRole("textbox")).toHaveValue("");
  await act(async () => retry.resolve());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(vi.mocked(apiEnvelope).mock.calls[2][1]?.body).toBe(
    vi.mocked(apiEnvelope).mock.calls[1][1]?.body,
  );
});

it.each([
  "before reopening",
  "during the read",
  "after the read",
  "during the read with a failed refresh",
  "during the read before leaving",
])("uses a fresh note when the previous save finishes %s", async (timing) => {
  const row = storeOrderFixture({ allowed_actions: ["edit_note"], admin_note: "Old" });
  const updated = { ...row, admin_note: "Saved", updated_at: "2026-11-02T00:00:00Z" };
  const page = { data: [row], meta: { page: 1, page_size: 20, total: 1 } };
  const pending = deferred<void>();
  vi.mocked(apiEnvelope)
    .mockResolvedValueOnce(page)
    .mockImplementationOnce(async (_, init) => {
      await pending.promise;
      const { idempotency_key } = JSON.parse(String(init?.body));
      return {
        data: updated,
        meta: { action_receipt: { order_id: row.id, action: "edit_note", idempotency_key } },
      };
    })
    .mockResolvedValue(page);
  const stale = deferred<typeof row>();
  vi.mocked(api).mockResolvedValueOnce(row);
  if (timing !== "before reopening") vi.mocked(api).mockReturnValueOnce(stale.promise);
  const fails = timing === "during the read with a failed refresh";
  const leaves = timing === "during the read before leaving";
  if (fails) vi.mocked(api).mockRejectedValueOnce(new Error("network_error"));
  vi.mocked(api).mockResolvedValue(updated);
  const { rerender } = view("en");
  const first = await openNote();
  fireEvent.change(first.getByRole("textbox"), { target: { value: "Saved" } });
  fireEvent.click(first.getByRole("button", { name: "Save note" }));
  rerender(scene("en", false));
  if (timing === "before reopening") await act(async () => pending.resolve());
  rerender(scene("en"));
  fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Internal note" }));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  if (timing.startsWith("during")) {
    await act(async () => pending.resolve());
    if (leaves) rerender(scene("en", false));
    await act(async () => stale.resolve(row));
    if (fails || leaves) {
      expect(api).toHaveBeenCalledTimes(leaves ? 2 : 3);
      expect(screen.queryByRole("dialog")).toBeNull();
      if (leaves) rerender(scene("en"));
      await openNote();
    }
  } else if (timing === "after the read") {
    await act(async () => stale.resolve(row));
    const waiting = within(await screen.findByRole("dialog"));
    expect(waiting.getByRole("textbox")).toBeDisabled();
    await act(async () => pending.resolve());
    const reload = await waiting.findByRole("button", { name: "Load latest state" });
    expect(waiting.getByRole("textbox")).toBeDisabled();
    fireEvent.click(reload);
  }
  const input = await screen.findByDisplayValue("Saved");
  await waitFor(() => expect(input).toBeEnabled());
  expect(api).toHaveBeenCalledTimes(timing === "before reopening" ? 2 : fails ? 4 : 3);
  expect(
    vi.mocked(apiEnvelope).mock.calls.filter(([, init]) => init?.method === "POST"),
  ).toHaveLength(1);
});

it.each(["delete", "note"])(
  "uses fresh permissions for %s after a previous delete recovery read",
  async (kind) => {
    document.body.dataset.adminSession = "list-delete-test";
    const order = adminDeliveredStoreOrderFixture({
      allowed_actions: ["delete", "edit_note"],
      admin_note: "Old",
    });
    const page = { data: [order], meta: { page: 1, page_size: 20, total: 1 } };
    const fresh = { ...order, allowed_actions: ["edit_note"], admin_note: "Latest" };
    const recovery = deferred<typeof order>();
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce(page)
      .mockRejectedValueOnce(new Error("network_error"))
      .mockResolvedValueOnce(page)
      .mockResolvedValue({ ...page, data: [fresh] });
    vi.mocked(api)
      .mockResolvedValueOnce(order)
      .mockReturnValueOnce(recovery.promise)
      .mockResolvedValueOnce(fresh);
    const { rerender } = view("en");
    async function openDeleteMenuItem() {
      fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "Delete order" }));
    }
    await openDeleteMenuItem();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete order" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    rerender(scene("en", false));
    await act(async () => recovery.resolve(order));
    rerender(scene("en"));
    if (kind === "note") {
      const modal = await openNote();
      await waitFor(() => expect(modal.getByRole("textbox")).toBeEnabled());
      expect(modal.getByRole("textbox")).toHaveValue("Latest");
      expect(readStoreOrderDeleteRecovery(order.id)).toBeNull();
    } else {
      await openDeleteMenuItem();
      await waitFor(() => expect(apiEnvelope).toHaveBeenCalledTimes(4));
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    expect(
      vi.mocked(apiEnvelope).mock.calls.filter(([url]) => url.endsWith("/delete")),
    ).toHaveLength(1);
  },
);

it("lets a newly authorized list detail reopen the note after a denied save", async () => {
  const row = storeOrderFixture({ allowed_actions: ["edit_note"] });
  const page = { data: [row], meta: { page: 1, page_size: 20, total: 1 } };
  vi.mocked(apiEnvelope)
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce(Object.assign(new Error("forbidden"), { status: 403 }))
    .mockResolvedValue(page);
  vi.mocked(api)
    .mockResolvedValueOnce({ ...row, admin_note: "Old" })
    .mockResolvedValue({ ...row, admin_note: "Latest" });
  const { rerender } = view("en");
  const first = await openNote();
  fireEvent.change(first.getByRole("textbox"), { target: { value: "Unsaved" } });
  fireEvent.click(first.getByRole("button", { name: "Save note" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  rerender(scene("en", false));
  rerender(scene("en"));
  const next = await openNote();
  await waitFor(() => expect(next.getByRole("textbox")).toBeEnabled());
  expect(next.getByRole("textbox")).toHaveValue("Latest");
  expect(api).toHaveBeenCalledTimes(2);
});

it("blocks list deletion after access was denied on a retry with unknown outcome", async () => {
  document.body.dataset.adminSession = "list-retry";
  const row = adminDeliveredStoreOrderFixture({
    admin_note: "Old",
    allowed_actions: ["edit_note", "delete"],
  });
  const page = { data: [row], meta: { page: 1, page_size: 20, total: 1 } };
  vi.mocked(apiEnvelope)
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockRejectedValueOnce(Object.assign(new Error("forbidden"), { status: 403 }))
    .mockResolvedValue(page);
  vi.mocked(api).mockResolvedValue(row);
  const { rerender } = view("en");
  const first = await openNote();
  fireEvent.change(first.getByRole("textbox"), { target: { value: "new" } });
  fireEvent.click(first.getByRole("button", { name: "Save note" }));
  fireEvent.click(await first.findByRole("button", { name: /Retry previous/ }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  rerender(scene("en", false));
  rerender(scene("en"));
  const next = await openNote();
  expect(next.getByRole("textbox")).toBeDisabled();
  expect(next.getByRole("alert")).toHaveTextContent("locked for this session");
  fireEvent.click(next.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(await screen.findByRole("button", { name: "Order actions" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete order" }));
  await screen.findByText(/locked for this session/);
  expect(api).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(vi.mocked(apiEnvelope).mock.calls.some(([url]) => url.endsWith("/delete"))).toBe(false);
});

it("allows notes when a fresh paid order can no longer retry a saved deletion", async () => {
  document.body.dataset.adminSession = "list-paid";
  const row = adminDeliveredStoreOrderFixture({
    admin_note: "Latest",
    allowed_actions: ["edit_note"],
    status: "completed",
    payment_status: "received",
    payment_received_at: "2026-11-01T10:00:00Z",
    payment_method: "cash",
  });
  expect(
    writeStoreOrderDeleteRecovery(row.id, {
      key: "00000000-0000-4000-8000-000000000201",
      code: row.reference_code,
      farmIds: [],
    }),
  ).toBe(true);
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [row],
    meta: { page: 1, page_size: 20, total: 1 },
  });
  vi.mocked(api).mockResolvedValue(row);
  view("en");
  const modal = await openNote();
  await waitFor(() => expect(modal.getByRole("textbox")).toBeEnabled());
  expect(readStoreOrderDeleteRecovery(row.id)).toBeNull();
});

it.each(["My draft", ""])(
  "retains the submitted note %j on conflict after a reopened retry",
  async (draft) => {
    const row = storeOrderFixture({ allowed_actions: ["edit_note"], admin_note: "Old" });
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce({ data: [row], meta: { page: 1, page_size: 20, total: 1 } })
      .mockRejectedValueOnce(new Error("network_error"))
      .mockRejectedValueOnce(
        Object.assign(new Error("store_order_state_conflict"), { status: 409 }),
      );
    vi.mocked(api)
      .mockResolvedValueOnce(row)
      .mockResolvedValue({ ...row, admin_note: "Latest", updated_at: "2026-11-02T00:00:00Z" });
    view("en");
    const first = await openNote();
    fireEvent.change(first.getByRole("textbox"), { target: { value: draft } });
    fireEvent.click(first.getByRole("button", { name: "Save note" }));
    await first.findByRole("alert");
    fireEvent.click(first.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const next = await openNote();
    fireEvent.click(next.getByRole("button", { name: /Retry previous/ }));
    await next.findByRole("button", { name: "Load latest state" });
    expect(next.getByRole("textbox")).toHaveValue(draft);
    expect(next.getByRole("textbox")).toHaveAttribute("readonly");
    expect(next.getByRole("button", { name: "Save note" })).toBeDisabled();
  },
);

it("marks an order that was returned in part, which stays completed", async () => {
  const row = storeOrderFixture({ status: "completed", partially_returned: true });
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [row],
    meta: { page: 1, page_size: 20, total: 1 },
  });
  view("en");
  expect(await screen.findByText("Partly returned")).toBeTruthy();
  expect(screen.getAllByText("Completed").length).toBeGreaterThan(0);
});
