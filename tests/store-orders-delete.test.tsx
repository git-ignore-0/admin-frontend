import { observeDashboardChanges } from "./dashboard-events";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderDetail } from "@/components/store-order-detail";
import { StoreOrderList } from "@/components/store-order-list";
import { ToastProvider } from "@/components/toast-provider";
import { api } from "@/lib/client-api";
import { farmSupplyKey } from "@/lib/farm-query";
import { stockReportKey } from "@/lib/stock-ledger-api";
import { deleteStoreOrder } from "@/lib/store-orders";
import type { StoreOrder } from "@/lib/types";
import {
  coinOrderFields,
  sourceLineFixture,
  storeOrderFixture,
} from "@/tests/store-orders-fixture";

vi.mock("@/lib/client-api", async () => {
  const { createStoreOrderApiMock } = await import("@/tests/store-orders-fixture");
  const mock = createStoreOrderApiMock();
  return {
    ...mock,
    apiEnvelope: async (...args: Parameters<typeof mock.api>) =>
      args[0].startsWith("admin/store-orders?") ? mock.api(...args) : mock.apiEnvelope(...args),
  };
});
vi.mock("@/lib/use-administrative-unit-names", () => ({
  useAdministrativeUnitNames: () => ({ provinceName: null, wardName: null }),
}));
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace, push: vi.fn() }),
  usePathname: () => "/store-orders/id",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const batchA = "00000000-0000-4000-8000-0000000000a1";
const farmA = "00000000-0000-4000-8000-0000000000b1";
const allocationA = "00000000-0000-4000-8000-0000000000c1";

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  document.body.removeAttribute("data-admin-session");
  window.history.replaceState(null, "", "/");
  vi.clearAllMocks();
  vi.restoreAllMocks();
});
beforeEach(() => {
  vi.mocked(api).mockReset();
  document.body.dataset.adminSession = "admin-delete-test-session";
  let n = 0;
  vi.stubGlobal("crypto", {
    randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
});

function adminOrder(overrides: Partial<StoreOrder> = {}): StoreOrder {
  const row = storeOrderFixture({
    status: "shipping",
    source: "admin",
    creation: { actor_id: null },
    prepared_at: "2026-10-27T09:00:00Z",
    ...overrides,
  });
  return {
    ...row,
    allocations: [
      {
        id: allocationA,
        line_id: row.lines[0].id,
        batch_id: batchA,
        quantity: 3,
        sale_mode: "unit",
        product_id: row.lines[0].product_id,
        farm_id: farmA,
        farm_name: "Vườn A",
        start_date: "2026-11-01",
        end_date: "2026-11-30",
      },
    ],
    source_inventory: {
      refresh_required_before_prepare: false,
      lines: row.lines.map((line) => sourceLineFixture(line)),
      product_reservations: [],
      candidates: [],
    },
    ...overrides,
  };
}

function apiError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function view(item: StoreOrder) {
  window.history.replaceState(null, "", `/store-orders/${item.id}`);
  vi.mocked(api).mockResolvedValueOnce(item);
  return render(
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider>
          <StoreOrderDetail orderId={item.id} />
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>,
  );
}

async function openDelete() {
  fireEvent.click(await screen.findByRole("button", { name: "Xóa đơn" }));
  return screen.getByRole("dialog");
}

function deleteCalls() {
  return vi
    .mocked(api)
    .mock.calls.filter(([path]) => String(path).endsWith("/delete"))
    .map(([, init]) => JSON.parse(String(init?.body)).idempotency_key);
}

it("offers no delete for an order the customer placed", async () => {
  view(storeOrderFixture());
  await screen.findByRole("heading", { name: /NFV-STORE-001/ });
  expect(screen.queryByRole("button", { name: "Xóa đơn" })).not.toBeInTheDocument();
});

it("does not blame a payment when an order paid only in coins cannot be deleted", async () => {
  view(
    adminOrder({
      status: "completed",
      payment_status: "received",
      payment_method: "coins",
      allowed_actions: [],
    }),
  );
  const button = await screen.findByRole("button", { name: "Xóa đơn" });
  fireEvent.mouseEnter(button.parentElement!);
  expect(await screen.findByText("Đơn này không còn xóa được.")).toBeInTheDocument();
});

it("says where the stock goes, deletes, and leaves for the order list", async () => {
  const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
  const order = adminOrder();
  view(order);
  const dialog = await openDelete();
  expect(
    within(dialog).getByText("3 kg Rau muống trả về lô Vườn A 01/11/2026 – 30/11/2026"),
  ).toBeVisible();

  vi.mocked(api).mockResolvedValueOnce({ id: order.id, deleted: true });
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));

  await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
  expect(deleteCalls()).toHaveLength(1);
  expect(await screen.findByText("Đã xóa đơn NFV-STORE-001")).toBeVisible();
  // While the page leaves, only the loading state shows: no error box, no retry.
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Thử lại" })).not.toBeInTheDocument();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: stockReportKey });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: farmSupplyKey(farmA) });
});

it.each([
  ["preparing", true],
  // Its coins went back when it was cancelled.
  ["cancelled", false],
] as const)("says a deleted %s order gives its coins back: %s", async (status, shown) => {
  view(adminOrder({ ...coinOrderFields, status, allowed_actions: ["delete"] }));
  const dialog = await openDelete();
  expect(within(dialog).queryAllByText("Xu trả lại khách: 25.000 xu")).toHaveLength(shown ? 1 : 0);
});

it("says an order that never took stock leaves the stock alone", async () => {
  const dialog = await (async () => {
    view(adminOrder({ allocations: [] }));
    return openDelete();
  })();
  expect(within(dialog).getByText("Kho không thay đổi.")).toBeVisible();
  expect(within(dialog).queryByText(/ghi thêm dòng hoàn/)).not.toBeInTheDocument();
});

it("treats an unknown outcome as deleted when the order is gone", async () => {
  const changedDashboard = observeDashboardChanges();
  const order = adminOrder();
  view(order);
  const dialog = await openDelete();
  vi.mocked(api)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockRejectedValueOnce(apiError(404, "store_order_not_found"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
  expect(changedDashboard).toHaveBeenCalledTimes(1);
});

it("keeps the same request when an unknown outcome left the order in place", async () => {
  const order = adminOrder();
  view(order);
  const dialog = await openDelete();
  vi.mocked(api).mockRejectedValueOnce(new Error("network_error")).mockResolvedValueOnce(order);
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  expect(await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.")).toBeVisible();
  expect(replace).not.toHaveBeenCalled();

  vi.mocked(api).mockResolvedValueOnce({ id: order.id, deleted: true });
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
  const [first, second] = deleteCalls();
  expect(second).toBe(first);
});

it("reads a delete receipt and a missing order as deleted", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const key = "00000000-0000-4000-8000-000000000099";
  vi.mocked(api).mockResolvedValueOnce({ id, deleted: true });
  await expect(deleteStoreOrder(id, key)).resolves.toBe("deleted");
  vi.mocked(api).mockRejectedValueOnce(apiError(404, "store_order_not_found"));
  await expect(deleteStoreOrder(id, key)).resolves.toBe("deleted");
  vi.mocked(api).mockRejectedValueOnce(apiError(409, "store_order_delete_forbidden"));
  await expect(deleteStoreOrder(id, key)).rejects.toThrow("store_order_delete_forbidden");
});

it("only rereads, never writes again, while the outcome stays unknown", async () => {
  const order = adminOrder();
  view(order);
  let dialog = await openDelete();
  vi.mocked(api)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockRejectedValueOnce(apiError(503, "upstream_unavailable"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  expect(
    await within(dialog).findByText(
      "Chưa rõ đơn đã được xóa chưa. Bấm Kiểm tra lại trước khi xóa tiếp.",
    ),
  ).toBeVisible();

  // Closing and reopening keeps the unknown outcome and its request.
  fireEvent.click(within(dialog).getByRole("button", { name: "Đóng" }));
  dialog = await openDelete();
  vi.mocked(api).mockResolvedValueOnce(order);
  fireEvent.click(within(dialog).getByRole("button", { name: "Kiểm tra lại" }));
  expect(await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.")).toBeVisible();
  expect(deleteCalls()).toHaveLength(1);

  vi.mocked(api).mockResolvedValueOnce({ id: order.id, deleted: true });
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
  const [first, second] = deleteCalls();
  expect(second).toBe(first);
});

it("lists no returns for an order cancelled earlier", async () => {
  view(adminOrder({ status: "cancelled" }));
  const dialog = await openDelete();
  expect(within(dialog).getByText("Kho không thay đổi.")).toBeVisible();
  expect(within(dialog).queryByText(/trả về lô/)).not.toBeInTheDocument();
});

it("explains why an order with credited referral points cannot be deleted", async () => {
  view(adminOrder());
  const dialog = await openDelete();
  vi.mocked(api).mockRejectedValueOnce(apiError(409, "store_order_delete_rewarded"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  expect(
    await within(dialog).findByText("Đơn đã được cộng điểm giới thiệu nên không xóa được."),
  ).toBeVisible();
  expect(replace).not.toHaveBeenCalled();
});

it("explains a paid order that Core refused to delete", async () => {
  view(adminOrder());
  const dialog = await openDelete();
  vi.mocked(api).mockRejectedValueOnce(apiError(409, "store_order_delete_paid"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  expect(
    await within(dialog).findByText(
      "Đơn đã ghi nhận thanh toán nên không xóa được. Chỉ có thể hủy đơn.",
    ),
  ).toBeVisible();
});

it("disables the delete icon of an order Core no longer lets be deleted", async () => {
  view(
    adminOrder({
      payment_status: "received",
      payment_method: "bank_transfer",
      allowed_actions: ["cancel"],
    }),
  );
  const icon = await screen.findByRole("button", { name: "Xóa đơn" });
  expect(icon).toBeDisabled();
  expect(icon).not.toHaveTextContent("Xóa");
});

it("does not leave the page an Admin moved to when a late delete succeeds", async () => {
  const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
  const order = adminOrder();
  const route = routed(order);
  const dialog = await openDelete();
  let resolve: (value: unknown) => void = () => {};
  vi.mocked(api).mockReturnValueOnce(new Promise((done) => (resolve = done)));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(deleteCalls()).toHaveLength(1));
  route.leave();
  resolve({ id: order.id, deleted: true });
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: stockReportKey }));
  expect(replace).not.toHaveBeenCalled();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: farmSupplyKey(farmA) });
});

it("shows the returns of the reread order before deleting again", async () => {
  const order = adminOrder();
  view(order);
  const dialog = await openDelete();
  expect(within(dialog).getByText(/^3 .* trả về lô Vườn A/)).toBeVisible();
  vi.mocked(api)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockResolvedValueOnce({
      ...order,
      allocations: order.allocations?.map((row) => ({ ...row, quantity: 2 })),
    });
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  expect(await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.")).toBeVisible();
  expect(within(dialog).getByText(/^2 .* trả về lô Vườn A/)).toBeVisible();
});

it("holds the other order actions while a delete outcome is unknown", async () => {
  const order = adminOrder();
  view(order);
  const dialog = await openDelete();
  vi.mocked(api)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockRejectedValueOnce(apiError(503, "upstream_unavailable"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await within(dialog).findByText(/Chưa rõ đơn đã được xóa chưa/);
  fireEvent.click(within(dialog).getByRole("button", { name: "Đóng" }));
  const actions = screen.getByRole("group", { name: "Thao tác đơn hàng" });
  expect(within(actions).getByRole("button", { name: "Xác nhận đã giao" })).toBeDisabled();
  expect(within(actions).getByRole("button", { name: "Hủy đơn" })).toBeDisabled();

  const again = await openDelete();
  vi.mocked(api).mockResolvedValueOnce(order);
  fireEvent.click(within(again).getByRole("button", { name: "Kiểm tra lại" }));
  await within(again).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.");
  expect(within(actions).getByRole("button", { name: "Xác nhận đã giao" })).toBeEnabled();
});

it.each([
  ["the delete", [apiError(403, "forbidden")]],
  ["the reread", [new Error("network_error"), apiError(403, "forbidden")]],
])("drops the order when Core refuses access on %s", async (_, errors) => {
  view(adminOrder());
  const dialog = await openDelete();
  for (const error of errors) vi.mocked(api).mockRejectedValueOnce(error);
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  expect(await screen.findByText("Tài khoản không có quyền thực hiện thao tác này.")).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: /NFV-STORE/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Xóa đơn" })).not.toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
});

it("describes the order the page read last after a refresh", async () => {
  const order = adminOrder();
  view(order);
  let dialog = await openDelete();
  vi.mocked(api).mockRejectedValueOnce(new Error("network_error")).mockResolvedValueOnce(order);
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.");
  fireEvent.click(within(dialog).getByRole("button", { name: "Đóng" }));
  vi.mocked(api).mockResolvedValueOnce({ ...order, status: "cancelled" });
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  await screen.findAllByText(/Đã hủy/);
  dialog = await openDelete();
  expect(within(dialog).getByText("Kho không thay đổi.")).toBeVisible();
  expect(within(dialog).queryByText(/trả về lô/)).not.toBeInTheDocument();
});

function routed(item: StoreOrder) {
  window.history.replaceState(null, "", `/store-orders/${item.id}`);
  const page = (show: boolean) => (
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider>{show && <StoreOrderDetail orderId={item.id} />}</AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>
  );
  vi.mocked(api).mockResolvedValueOnce(item);
  const { rerender } = render(page(true));
  return {
    leave: () => rerender(page(false)),
    back: () => {
      vi.mocked(api).mockResolvedValueOnce(item);
      rerender(page(true));
    },
  };
}

async function leaveUnknown(dialog: HTMLElement) {
  vi.mocked(api)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockRejectedValueOnce(apiError(503, "upstream_unavailable"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await within(dialog).findByText(/Chưa rõ đơn đã được xóa chưa/);
  fireEvent.click(within(dialog).getByRole("button", { name: "Đóng" }));
}

it("rechecks an unknown delete after reloading the document, using its original key", async () => {
  const order = adminOrder();
  const original = view(order);
  await leaveUnknown(await openDelete());
  original.unmount();

  view(order);
  const actions = await screen.findByRole("group", { name: "Thao tác đơn hàng" });
  expect(within(actions).getByRole("button", { name: "Xác nhận đã giao" })).toBeDisabled();
  const dialog = await openDelete();
  vi.mocked(api).mockResolvedValueOnce(order);
  fireEvent.click(within(dialog).getByRole("button", { name: "Kiểm tra lại" }));
  await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.");
  expect(deleteCalls()).toHaveLength(1);

  vi.mocked(api).mockResolvedValueOnce({ id: order.id, deleted: true });
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
  const [first, second] = deleteCalls();
  expect(second).toBe(first);
  expect(window.sessionStorage.length).toBe(0);
});

it("keeps an unresolved delete scoped to the login that sent it", async () => {
  const order = adminOrder();
  const original = view(order);
  await leaveUnknown(await openDelete());
  original.unmount();
  document.body.dataset.adminSession = "another-admin-session";

  view(order);
  const actions = await screen.findByRole("group", { name: "Thao tác đơn hàng" });
  expect(within(actions).getByRole("button", { name: "Xác nhận đã giao" })).toBeEnabled();
  const dialog = await openDelete();
  expect(within(dialog).getByRole("button", { name: "Xóa đơn" })).toBeEnabled();
  expect(within(dialog).queryByRole("button", { name: "Kiểm tra lại" })).not.toBeInTheDocument();
});

it("holds order actions and recovers the same delete key when storage becomes readable", async () => {
  const order = adminOrder();
  const original = view(order);
  await leaveUnknown(await openDelete());
  original.unmount();

  const readStorage = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  view(order);
  const actions = await screen.findByRole("group", { name: "Thao tác đơn hàng" });
  const deliver = within(actions).getByRole("button", { name: "Xác nhận đã giao" });
  expect(deliver).toBeDisabled();
  const dialog = await openDelete();
  expect(within(dialog).getByText(/Không đọc được trạng thái xóa/)).toBeVisible();
  const callsBeforeCheck = vi.mocked(api).mock.calls.length;
  fireEvent.click(within(dialog).getByRole("button", { name: "Kiểm tra lại" }));
  expect(vi.mocked(api).mock.calls).toHaveLength(callsBeforeCheck);
  expect(deliver).toBeDisabled();

  readStorage.mockRestore();
  vi.mocked(api).mockResolvedValueOnce(order);
  fireEvent.click(within(dialog).getByRole("button", { name: "Kiểm tra lại" }));
  await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.");
  expect(vi.mocked(api).mock.calls.at(-1)?.[0]).toBe(`admin/store-orders/${order.id}`);
  expect(deleteCalls()).toHaveLength(1);
  expect(deliver).toBeEnabled();

  vi.mocked(api).mockResolvedValueOnce({ id: order.id, deleted: true });
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
  const keys = deleteCalls();
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
});

it("requires a separate delete confirmation when a storage check finds no saved intent", async () => {
  const readStorage = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  view(adminOrder());
  const dialog = await openDelete();
  readStorage.mockRestore();
  fireEvent.click(within(dialog).getByRole("button", { name: "Kiểm tra lại" }));
  expect(deleteCalls()).toHaveLength(0);
  expect(within(dialog).getByRole("button", { name: "Xóa đơn" })).toBeEnabled();
});

it("does not submit a delete unless the browser can retain its recovery key", async () => {
  view(adminOrder());
  const dialog = await openDelete();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Storage blocked", "SecurityError");
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  expect(await within(dialog).findByText(/Không lưu được trạng thái xóa/)).toBeVisible();
  expect(deleteCalls()).toHaveLength(0);
});

it("leaves the new URL alone while the previous order detail is still mounted", async () => {
  const order = adminOrder();
  view(order);
  const dialog = await openDelete();
  let complete: (value: unknown) => void = () => {};
  vi.mocked(api).mockReturnValueOnce(new Promise((resolve) => (complete = resolve)));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(deleteCalls()).toHaveLength(1));

  window.history.replaceState(null, "", "/stock");
  await act(async () => complete({ id: order.id, deleted: true }));
  await waitFor(() => {
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-busy", "false");
  });
  expect(replace).not.toHaveBeenCalled();
  expect(screen.queryByText(`Đã xóa đơn ${order.reference_code}`)).not.toBeInTheDocument();
});

it.each(["the delete", "the reread"])(
  "prevents login navigation when %s returns after the URL changes",
  async (phase) => {
    const order = adminOrder();
    view(order);
    const dialog = await openDelete();
    let deny: (error: Error) => void = () => {};
    if (phase === "the reread") vi.mocked(api).mockRejectedValueOnce(new Error("network_error"));
    vi.mocked(api).mockReturnValueOnce(new Promise((_resolve, reject) => (deny = reject)));
    fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
    const callCount = phase === "the delete" ? 2 : 3;
    await waitFor(() => expect(vi.mocked(api).mock.calls).toHaveLength(callCount));
    const options = vi.mocked(api).mock.calls[callCount - 1][2];
    expect(options?.shouldRedirectToLogin?.()).toBe(true);

    window.history.replaceState(null, "", "/stock");
    expect(options?.shouldRedirectToLogin?.()).toBe(false);
    await act(async () => deny(apiError(401, "session_expired")));
  },
);

it("keeps the original key when CSRF rejects a retry of an uncertain delete", async () => {
  const order = adminOrder();
  view(order);
  const dialog = await openDelete();
  vi.mocked(api).mockRejectedValueOnce(new Error("network_error")).mockResolvedValueOnce(order);
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.");

  vi.mocked(api).mockRejectedValueOnce(apiError(403, "csrf_rejected"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  const recheck = await within(dialog).findByRole("button", { name: "Kiểm tra lại" });
  vi.mocked(api).mockResolvedValueOnce(order);
  fireEvent.click(recheck);
  await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.");
  expect(deleteCalls()).toHaveLength(2);

  vi.mocked(api).mockResolvedValueOnce({ id: order.id, deleted: true });
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
  const [first, second, third] = deleteCalls();
  expect(second).toBe(first);
  expect(third).toBe(first);
});

it("keeps an unknown delete and its key when the Admin leaves the order and comes back", async () => {
  const order = adminOrder();
  const route = routed(order);
  await leaveUnknown(await openDelete());
  route.leave();
  route.back();

  const actions = await screen.findByRole("group", { name: "Thao tác đơn hàng" });
  expect(within(actions).getByRole("button", { name: "Xác nhận đã giao" })).toBeDisabled();
  const dialog = await openDelete();
  expect(within(dialog).getByText(/Chưa rõ đơn đã được xóa chưa/)).toBeVisible();
  vi.mocked(api).mockResolvedValueOnce(order);
  fireEvent.click(within(dialog).getByRole("button", { name: "Kiểm tra lại" }));
  await within(dialog).findByText("Đơn chưa được xóa. Bạn có thể xóa lại.");
  expect(within(actions).getByRole("button", { name: "Xác nhận đã giao" })).toBeEnabled();

  route.leave();
  route.back();
  const again = await openDelete();
  vi.mocked(api).mockResolvedValueOnce({ id: order.id, deleted: true });
  fireEvent.click(within(again).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
  const [first, second] = deleteCalls();
  expect(second).toBe(first);
});

it("keeps the actions and the dialog in step after a failed reload of the order", async () => {
  const order = adminOrder();
  view(order);
  await leaveUnknown(await openDelete());
  vi.mocked(api).mockResolvedValueOnce({});
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  vi.mocked(api).mockResolvedValueOnce(order);
  fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));

  const actions = await screen.findByRole("group", { name: "Thao tác đơn hàng" });
  expect(within(actions).getByRole("button", { name: "Xác nhận đã giao" })).toBeDisabled();
  const dialog = await openDelete();
  expect(within(dialog).getByRole("button", { name: "Kiểm tra lại" })).toBeVisible();
});

it.each([false, true])(
  "uses the newest order after a delete reread finishes on a remounted page (refreshed=%s)",
  async (refreshed) => {
    const order = adminOrder();
    const route = routed(order);
    const dialog = await openDelete();
    let completeRead: (value: StoreOrder) => void = () => {};
    vi.mocked(api)
      .mockRejectedValueOnce(new Error("network_error"))
      .mockReturnValueOnce(new Promise((resolve) => (completeRead = resolve)));
    fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
    await waitFor(() => expect(vi.mocked(api).mock.calls).toHaveLength(3));

    route.leave();
    route.back();
    const deliver = await screen.findByRole("button", { name: "Xác nhận đã giao" });
    expect(deliver).toBeDisabled();

    const cancelled = {
      ...order,
      status: "cancelled",
      server_time: "2026-10-31T10:01:00Z",
    } as const;
    if (refreshed) {
      vi.mocked(api).mockResolvedValueOnce(cancelled);
      fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
      await screen.findAllByText(/Đã hủy/);
    }
    let completePageRead: (value: StoreOrder) => void = () => {};
    vi.mocked(api).mockReturnValueOnce(new Promise((resolve) => (completePageRead = resolve)));
    const beforeReread = vi.mocked(api).mock.calls.length;
    completeRead(refreshed ? { ...order, server_time: "2026-10-31T10:02:00Z" } : cancelled);
    await waitFor(() => expect(vi.mocked(api).mock.calls).toHaveLength(beforeReread + 1));
    expect(screen.getByRole("button", { name: "Xóa đơn" })).toBeDisabled();
    completePageRead(cancelled);

    await screen.findAllByText(/Đã hủy/);
    const again = await openDelete();
    expect(within(again).getByText("Kho không thay đổi.")).toBeVisible();
    expect(within(again).queryByText(/trả về lô/)).not.toBeInTheDocument();
    vi.mocked(api).mockResolvedValueOnce({ id: order.id, deleted: true });
    fireEvent.click(within(again).getByRole("button", { name: "Xóa đơn" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
    const [first, second] = deleteCalls();
    expect(second).toBe(first);
  },
);

it.each(["the delete", "the reread"])(
  "retires the active order when %s reports a late access denial",
  async (phase) => {
    const order = adminOrder();
    const route = routed(order);
    const dialog = await openDelete();
    let deny: (error: Error) => void = () => {};
    if (phase === "the reread") vi.mocked(api).mockRejectedValueOnce(new Error("network_error"));
    vi.mocked(api).mockReturnValueOnce(new Promise((_resolve, reject) => (deny = reject)));
    fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
    await waitFor(() =>
      expect(vi.mocked(api).mock.calls).toHaveLength(phase === "the reread" ? 3 : 2),
    );

    route.leave();
    route.back();
    expect(await screen.findByRole("button", { name: "Xác nhận đã giao" })).toBeDisabled();
    await act(async () => deny(apiError(403, "forbidden")));
    expect(
      await screen.findByText("Tài khoản không có quyền thực hiện thao tác này."),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { name: /NFV-STORE/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xác nhận đã giao" })).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  },
);

it("confirms the delete when the follow-up detail read finds the order missing", async () => {
  const changedDashboard = observeDashboardChanges();
  const invalidate = vi.spyOn(QueryClient.prototype, "invalidateQueries");
  const order = adminOrder();
  const route = routed(order);
  const dialog = await openDelete();
  let completeRead: (value: StoreOrder) => void = () => {};
  vi.mocked(api)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockReturnValueOnce(new Promise((resolve) => (completeRead = resolve)));
  fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
  await waitFor(() => expect(vi.mocked(api).mock.calls).toHaveLength(3));
  route.leave();
  route.back();
  expect(await screen.findByRole("button", { name: "Xác nhận đã giao" })).toBeDisabled();

  vi.mocked(api).mockRejectedValueOnce(apiError(404, "store_order_not_found"));
  await act(async () => completeRead(order));
  await waitFor(() => expect(replace).toHaveBeenCalledExactlyOnceWith("/store-orders"));
  expect(await screen.findByText(`Đã xóa đơn ${order.reference_code}`)).toBeVisible();
  expect(screen.queryByRole("heading", { name: /NFV-STORE/ })).not.toBeInTheDocument();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: stockReportKey });
  expect(invalidate).toHaveBeenCalledWith({ queryKey: farmSupplyKey(farmA) });
  expect(deleteCalls()).toHaveLength(1);
  expect(changedDashboard).toHaveBeenCalledTimes(1);
});

it("refreshes a list that was opened before the delete completed", async () => {
  const order = adminOrder();
  const path = window.location.pathname + window.location.search + window.location.hash;
  const page = (detail: boolean) => (
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider>
          {detail ? (
            <StoreOrderDetail orderId={order.id} />
          ) : (
            <StoreOrderList publicOrigin={null} />
          )}
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>
  );
  try {
    window.history.replaceState(null, "", `/store-orders/${order.id}`);
    vi.mocked(api).mockResolvedValueOnce(order);
    const { rerender } = render(page(true));
    const dialog = await openDelete();
    let completeDelete: (value: unknown) => void = () => {};
    vi.mocked(api).mockReturnValueOnce(new Promise((resolve) => (completeDelete = resolve)));
    fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));

    window.history.replaceState(null, "", "/store-orders");
    vi.mocked(api).mockResolvedValueOnce({
      data: [order],
      meta: { page: 1, page_size: 30, total: 1 },
    });
    rerender(page(false));
    expect(await screen.findByRole("link", { name: /NFV-STORE-001/ })).toBeVisible();
    vi.mocked(api).mockResolvedValueOnce({ data: [], meta: { page: 1, page_size: 30, total: 0 } });

    await act(async () => completeDelete({ id: order.id, deleted: true }));
    await waitFor(() =>
      expect(
        vi.mocked(api).mock.calls.filter(([call]) => call.startsWith("admin/store-orders?")),
      ).toHaveLength(2),
    );
    expect(screen.queryByRole("link", { name: /NFV-STORE-001/ })).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  } finally {
    window.history.replaceState(null, "", path);
  }
});

it.each([
  ["a delete receipt", (id: string) => [Promise.resolve({ id, deleted: true })]],
  [
    "a missing order on the reread",
    () => [
      Promise.reject(new Error("network_error")),
      Promise.reject(apiError(404, "store_order_not_found")),
    ],
  ],
])(
  "drops the order a late delete confirms with %s after the Admin came back",
  async (_, results) => {
    const order = adminOrder();
    const route = routed(order);
    const dialog = await openDelete();
    let send: () => void = () => {};
    vi.mocked(api).mockReturnValueOnce(
      new Promise((resolve, reject) => {
        send = () => {
          const [first, ...rest] = results(order.id);
          for (const next of rest) vi.mocked(api).mockReturnValueOnce(next);
          first.then(resolve, reject);
        };
      }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Xóa đơn" }));
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    route.leave();
    route.back();
    const actions = await screen.findByRole("group", { name: "Thao tác đơn hàng" });
    expect(within(actions).getByRole("button", { name: "Xác nhận đã giao" })).toBeDisabled();

    send();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/store-orders"));
    expect(screen.queryByRole("heading", { name: /NFV-STORE/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xác nhận đã giao" })).not.toBeInTheDocument();
    expect(await screen.findByText(`Đã xóa đơn ${order.reference_code}`)).toBeVisible();
    expect(deleteCalls()).toHaveLength(1);
  },
);

it("locks an open delete confirmation if reconciliation reports payment and releases notes", async () => {
  const row = adminOrder({ admin_note: "Old", allowed_actions: ["edit_note", "delete"] });
  view(row);
  const dialog = await openDelete();
  vi.mocked(api)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockResolvedValueOnce({
      ...row,
      payment_status: "received",
      payment_method: "bank_transfer",
      allowed_actions: ["edit_note"],
    });
  const confirm = within(dialog).getByRole("button", { name: "Xóa đơn" });
  fireEvent.click(confirm);
  await within(dialog).findByText(
    "Đơn đã ghi nhận thanh toán nên không xóa được. Chỉ có thể hủy đơn.",
  );
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(deleteCalls()).toHaveLength(1);
  fireEvent.click(within(dialog).getByRole("button", { name: "Đóng" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Ghi chú nội bộ" })).toBeEnabled());
  expect(window.sessionStorage.length).toBe(0);
});

it("releases notes on reload when a saved unknown deletion is no longer allowed", async () => {
  const order = adminOrder({ admin_note: "Old", allowed_actions: ["delete", "edit_note"] });
  const original = view(order);
  await leaveUnknown(await openDelete());
  original.unmount();
  view({
    ...order,
    payment_status: "received",
    payment_method: "bank_transfer",
    allowed_actions: ["edit_note"],
  });
  const note = await screen.findByRole("button", { name: "Ghi chú nội bộ" });
  await waitFor(() => expect(note).toBeEnabled());
  expect(screen.getByRole("button", { name: "Xóa đơn" })).toBeDisabled();
  expect(deleteCalls()).toHaveLength(1);
  expect(window.sessionStorage.length).toBe(0);
});
