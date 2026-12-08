import { selectOption } from "@/tests/select-option";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminI18nProvider, useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderDetail } from "@/components/store-order-detail";
import { ToastProvider } from "@/components/toast-provider";
import { api } from "@/lib/client-api";
import type { StoreOrder } from "@/lib/types";
import { storeOrderFixture } from "@/tests/store-orders-fixture";
vi.mock("@/lib/client-api", async () => {
  const { createStoreOrderApiMock } = await import("@/tests/store-orders-fixture");
  return createStoreOrderApiMock();
});
vi.mock("@/lib/use-administrative-unit-names", () => ({
  useAdministrativeUnitNames: () => ({ provinceName: null, wardName: null }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
beforeEach(() => {
  vi.mocked(api).mockReset();
  let n = 0;
  vi.stubGlobal("crypto", {
    randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function localeControl() {
  return <LocaleButton />;
}
function LocaleButton() {
  const { setLocale } = useAdminI18n();
  return <button onClick={() => setLocale("en")}>English</button>;
}
function tree(id: string) {
  return (
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        {localeControl()}
        <AdminQueryProvider>
          {" "}
          <StoreOrderDetail orderId={id} />{" "}
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>
  );
}
function row(overrides: Partial<StoreOrder> = {}) {
  return storeOrderFixture(overrides);
}
function delivered(overrides: Partial<StoreOrder> = {}) {
  return row({
    status: "delivered",
    approved_at: "2026-10-31T09:50:00Z",
    delivered_at: "2026-10-31T09:55:00Z",
    expires_at: null,
    ...overrides,
  });
}
const paymentConfirm =
  "Tôi xác nhận đã nhận đủ tiền. Phương thức thanh toán không sửa được sau khi lưu.";
async function dialog(label: string) {
  fireEvent.click(await screen.findByRole("button", { name: label }));
  return screen.getByRole("dialog");
}
function fillPayment(modal: HTMLElement, method = "cash") {
  selectOption(within(modal).getByRole("combobox", { name: "Phương thức thanh toán" }), method);
  fireEvent.click(within(modal).getByLabelText(paymentConfirm));
}

it("buyer cancellation before goods approval offers no payment actions", async () => {
  const item = row({ approved_at: null });
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockResolvedValueOnce({
      ...item,
      status: "cancelled",
      expires_at: null,
      cancellation_reason: "buyer_cancelled",
    });
  render(tree(item.id));
  await screen.findByRole("button", { name: "Xác nhận đủ hàng" });
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  await screen.findByText("Đã hủy", { selector: ".mantine-Badge-label" });
  expect(screen.queryByRole("button", { name: "Xác nhận thanh toán" })).toBeNull();
  expect(api).toHaveBeenCalledTimes(2);
});

it("unknown payment record keeps exact intent despite edit, locale and retry", async () => {
  const item = delivered();
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockResolvedValueOnce({
      ...item,
      status: "completed",
      payment_status: "received",
      payment_method: "cash",
      payment_received_at: "2026-10-31T10:03:00Z",
    });
  render(tree(item.id));
  const modal = await dialog("Xác nhận thanh toán");
  fillPayment(modal);
  fireEvent.change(within(modal).getByRole("textbox"), { target: { value: "Bank checked" } });
  fireEvent.click(within(modal).getByRole("button", { name: "Xác nhận thanh toán" }));
  await within(modal).findByRole("alert");
  expect(within(modal).getByRole("textbox")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "English" }));
  const next = screen.getByRole("dialog");
  fireEvent.click(within(next).getByRole("button", { name: "Confirm payment" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const writes = vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST");
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  expect(JSON.parse(String(writes[0][1]?.body))).toMatchObject({
    payment_method: "cash",
    note: "Bank checked",
  });
  expect(screen.getByText("Completed", { selector: ".mantine-Badge-label" })).toBeVisible();
});

it("late mutation from previous order never overwrites the next order", async () => {
  const first = delivered();
  const second = row({
    id: "44444444-4444-4444-8444-444444444444",
    reference_code: "NEXT-ORDER",
    status: "pending_review",
  });
  let finish!: (value: StoreOrder) => void;
  vi.mocked(api)
    .mockResolvedValueOnce(first)
    .mockImplementationOnce(
      () =>
        new Promise<StoreOrder>((resolve) => {
          finish = resolve;
        }) as never,
    )
    .mockResolvedValueOnce(second);
  const view = render(tree(first.id));
  const modal = await dialog("Xác nhận thanh toán");
  fillPayment(modal);
  fireEvent.click(within(modal).getByRole("button", { name: "Xác nhận thanh toán" }));
  view.rerender(tree(second.id));
  await screen.findByRole("heading", { name: "NEXT-ORDER" });
  await act(async () =>
    finish({
      ...first,
      status: "completed",
      payment_status: "received",
      payment_method: "cash",
      payment_received_at: "2026-10-31T10:01:00Z",
    }),
  );
  expect(screen.getByRole("heading", { name: "NEXT-ORDER" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: first.reference_code })).toBeNull();
});

it("server deadline ignores a later jump of the device wall clock", async () => {
  const wall = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2040-01-01T00:00:00Z"));
  vi.spyOn(performance, "now").mockReturnValue(1000);
  const item = row();
  vi.mocked(api).mockResolvedValue(item);
  render(tree(item.id));
  expect(await screen.findByText("Còn 8 phút")).toBeVisible();
  wall.mockReturnValue(Date.parse("2050-01-01T00:00:00Z"));
  fireEvent.click(screen.getByRole("button", { name: "English" }));
  expect(screen.getByText("8 minutes remaining")).toBeVisible();
  expect(vi.mocked(api).mock.calls.filter(([, init]) => !init?.method)).toHaveLength(1);
});

it("rechecks expiry at confirm click before the next countdown tick", async () => {
  const elapsed = vi.spyOn(performance, "now").mockReturnValue(1000);
  const item = row({ expires_at: "2026-10-31T10:01:00Z" });
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockResolvedValueOnce({ ...item, status: "cancelled", expires_at: null });
  render(tree(item.id));
  const modal = await dialog("Hủy đơn");
  fireEvent.change(within(modal).getByLabelText("Lý do hủy"), {
    target: { value: "Không đủ hàng" },
  });
  elapsed.mockReturnValue(61_000);
  fireEvent.click(within(modal).getByRole("button", { name: "Hủy đơn" }));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api).mock.calls[1][1]?.method).not.toBe("POST");
  expect(await screen.findByText("Đã hủy", { selector: ".mantine-Badge-label" })).toBeVisible();
});

it("separates terminal recovery from order actions and replays the exact unresolved request", async () => {
  const item = row({ approved_at: null, expires_at: null });
  const cancelled = { ...item, status: "cancelled", cancellation_reason: "buyer_cancelled" };
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockResolvedValueOnce(cancelled)
    .mockRejectedValueOnce(Object.assign(new Error("store_order_state_conflict"), { status: 409 }))
    .mockResolvedValueOnce(cancelled);
  render(tree(item.id));
  const modal = await dialog("Hủy đơn");
  fireEvent.change(within(modal).getByLabelText("Lý do hủy"), {
    target: { value: "Không đủ hàng" },
  });
  fireEvent.click(within(modal).getByRole("button", { name: "Hủy đơn" }));
  await within(modal).findByRole("alert");
  fireEvent.click(within(modal).getByRole("button", { name: "Đóng" }));
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  await screen.findByText("Đã hủy", { selector: ".mantine-Badge-label" });
  expect(screen.queryByRole("group", { name: "Thao tác đơn hàng" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Hủy đơn" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Thử lại yêu cầu trước" }));
  const retry = screen.getByRole("dialog");
  expect(within(retry).getByLabelText("Lý do hủy")).toHaveValue("Không đủ hàng");
  expect(within(retry).getByLabelText("Lý do hủy")).toBeDisabled();
  fireEvent.click(within(retry).getByRole("button", { name: "Thử lại yêu cầu trước" }));
  await within(retry).findByRole("alert");
  expect(vi.mocked(api).mock.calls[3]).toEqual(vi.mocked(api).mock.calls[1]);
  fireEvent.click(within(retry).getByRole("button", { name: "Tải trạng thái mới" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByRole("button", { name: "Thử lại yêu cầu trước" })).toBeNull();
  expect(screen.queryByRole("group", { name: "Thao tác đơn hàng" })).toBeNull();
});

it("keeps delivery actions when an inactive historical deadline has elapsed", async () => {
  const item = row({
    status: "pending_delivery",
    approved_at: "2026-10-31T09:00:00Z",
    expires_at: "2026-10-31T09:30:00Z",
    server_time: "2026-10-31T10:00:00Z",
  });
  vi.mocked(api).mockResolvedValue(item);
  render(tree(item.id));
  expect(await screen.findByRole("button", { name: "Xác nhận đã giao" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Hủy đơn" })).toBeEnabled();
});

it("orders admin history by timestamp across goods, delivery and payment", async () => {
  const item = row({
    status: "completed",
    expires_at: null,
    payment_status: "received",
    payment_method: "cash",
    placed_at: "2026-10-31T08:00:00Z",
    approved_at: "2026-10-31T08:10:00Z",
    delivered_at: "2026-10-31T08:20:00Z",
    payment_received_at: "2026-10-31T08:30:00Z",
  });
  vi.mocked(api).mockResolvedValue(item);
  render(tree(item.id));
  const history = await screen.findByRole("region", { name: "Lịch sử xử lý" });
  const times = [...history.querySelectorAll("dd")].map((node) => node.textContent);
  expect(times).toEqual([
    "31/10/2026 15:00",
    "31/10/2026 15:10",
    "31/10/2026 15:20",
    "31/10/2026 15:30",
  ]);
});

it("cancels unapproved goods with only a cancellation reason", async () => {
  const item = row({ approved_at: null, expires_at: null });
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockResolvedValueOnce({
      ...item,
      status: "cancelled",
      cancelled_at: "2026-10-31T10:03:00Z",
    });
  render(tree(item.id));
  const modal = await dialog("Hủy đơn");
  expect(within(modal).getAllByRole("textbox")).toHaveLength(1);
  fireEvent.change(within(modal).getByLabelText("Lý do hủy"), {
    target: { value: "Không có hàng" },
  });
  fireEvent.click(within(modal).getByRole("button", { name: "Hủy đơn" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(JSON.parse(String(vi.mocked(api).mock.calls[1][1]?.body))).toEqual({
    idempotency_key: expect.any(String),
    reason: "Không có hàng",
  });
});
