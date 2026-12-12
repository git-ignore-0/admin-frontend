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
    prepared_at: "2026-10-31T09:50:00Z",
    delivered_at: "2026-10-31T09:55:00Z",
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

it("buyer cancellation before preparation offers no payment actions", async () => {
  const item = row({ status: "preparing" });
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockResolvedValueOnce(row({ status: "cancelled", cancellation_reason: "buyer_cancelled" }));
  render(tree(item.id));
  await screen.findByRole("button", { name: "Chuẩn bị hàng" });
  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
  await screen.findByText("Đã hủy", { selector: ".mantine-Badge-label" });
  expect(screen.queryByRole("button", { name: "Ghi nhận thanh toán" })).toBeNull();
  expect(api).toHaveBeenCalledTimes(2);
});

it("unknown payment record keeps exact intent despite edit, locale and retry", async () => {
  const item = delivered();
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockResolvedValueOnce(
      row({
        status: "completed",
        payment_status: "received",
        payment_method: "cash",
        payment_received_at: "2026-10-31T10:03:00Z",
      }),
    );
  render(tree(item.id));
  const modal = await dialog("Ghi nhận thanh toán");
  fillPayment(modal);
  fireEvent.change(within(modal).getByRole("textbox"), { target: { value: "Bank checked" } });
  fireEvent.click(within(modal).getByRole("button", { name: "Ghi nhận thanh toán" }));
  await within(modal).findByRole("alert");
  expect(within(modal).getByRole("textbox")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "English" }));
  const next = screen.getByRole("dialog");
  fireEvent.click(within(next).getByRole("button", { name: "Record payment" }));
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
  const modal = await dialog("Ghi nhận thanh toán");
  fillPayment(modal);
  fireEvent.click(within(modal).getByRole("button", { name: "Ghi nhận thanh toán" }));
  view.rerender(tree(second.id));
  await screen.findByRole("heading", { name: "NEXT-ORDER" });
  await act(async () =>
    finish(
      row({
        status: "completed",
        payment_status: "received",
        payment_method: "cash",
        payment_received_at: "2026-10-31T10:01:00Z",
      }),
    ),
  );
  expect(screen.getByRole("heading", { name: "NEXT-ORDER" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: first.reference_code })).toBeNull();
});

it("separates terminal recovery from order actions and replays the exact unresolved request", async () => {
  const item = row({ status: "preparing" });
  const cancelled = row({ status: "cancelled", cancellation_reason: "buyer_cancelled" });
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

it("orders admin history by timestamp across goods, delivery and payment", async () => {
  const item = row({
    status: "completed",
    payment_status: "received",
    payment_method: "cash",
    placed_at: "2026-10-31T08:00:00Z",
    prepared_at: "2026-10-31T08:10:00Z",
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

it("cancels unprepared goods with only a cancellation reason", async () => {
  const item = row({ status: "preparing" });
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockResolvedValueOnce(row({ status: "cancelled", cancelled_at: "2026-10-31T10:03:00Z" }));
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

it("edits an internal note on a customer order using the version opened", async () => {
  const item = row({ admin_note: "Cũ", allowed_actions: ["edit_note"] });
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockResolvedValueOnce({ ...item, admin_note: "Giao chiều" });
  render(tree(item.id));
  expect(await screen.findByText("Cũ")).toBeVisible();
  const icon = screen.getByRole("button", { name: "Ghi chú nội bộ" });
  expect(icon).toHaveTextContent(/^$/);
  expect(icon.querySelector("svg")).toBeTruthy();
  const modal = await dialog("Ghi chú nội bộ");
  const input = within(modal).getByRole("textbox");
  expect(input).toHaveValue("Cũ");
  fireEvent.change(input, { target: { value: "  Giao chiều " } });
  fireEvent.click(within(modal).getByRole("button", { name: "Lưu ghi chú" }));
  await screen.findByText("Giao chiều");
  const [path, init] = vi.mocked(api).mock.calls[1];
  expect(path).toBe(`admin/store-orders/${item.id}/edit-note`);
  expect(JSON.parse(String(init?.body))).toMatchObject({
    admin_note: "Giao chiều",
    expected_updated_at: item.updated_at,
  });
});

it("clears the internal note on a cancelled order without sending a payment note", async () => {
  const item = row({
    status: "cancelled",
    cancellation_reason: "buyer_cancelled",
    admin_note: "Cần gọi lại",
    allowed_actions: ["edit_note"],
  });
  vi.mocked(api)
    .mockResolvedValueOnce(item)
    .mockResolvedValueOnce({ ...item, admin_note: "" });
  render(tree(item.id));
  const modal = await dialog("Ghi chú nội bộ");
  const save = within(modal).getByRole("button", { name: "Lưu ghi chú" });
  expect(save).toBeDisabled();
  fireEvent.change(within(modal).getByRole("textbox"), { target: { value: "" } });
  fireEvent.click(save);
  expect(await screen.findByText("Chưa có ghi chú")).toBeVisible();
  expect(JSON.parse(String(vi.mocked(api).mock.calls[1][1]?.body))).toEqual({
    idempotency_key: expect.any(String),
    admin_note: "",
    expected_updated_at: item.updated_at,
  });
});

it("places the caret at the end on each open and respects subsequent cursor moves", async () => {
  const note = "Gọi trước\nGiao chiều 🌿";
  const item = row({ admin_note: note, allowed_actions: ["edit_note"] });
  vi.mocked(api).mockResolvedValue(item);
  render(tree(item.id));
  for (let i = 0; i < 2; i++) {
    const modal = await dialog("Ghi chú nội bộ");
    const input = within(modal).getByRole<HTMLTextAreaElement>("textbox");
    await waitFor(() => expect(input).toHaveFocus());
    expect([input.selectionStart, input.selectionEnd]).toEqual([note.length, note.length]);
    input.setSelectionRange(2, 2);
    input.blur();
    input.focus();
    expect(input.selectionStart).toBe(2);
    fireEvent.click(within(modal).getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
});

async function rejectNoteSave(status: 403 | 409) {
  const order = row({ admin_note: "Ghi chú cũ", allowed_actions: ["edit_note", "confirm"] });
  const fresh = {
    ...order,
    admin_note: "Ghi chú mới",
    updated_at: "2026-11-01T08:00:00Z",
    allowed_actions: ["edit_note"],
  };
  const code = status === 403 ? "forbidden" : "store_order_state_conflict";
  vi.mocked(api)
    .mockResolvedValueOnce(order)
    .mockRejectedValueOnce(Object.assign(new Error(code), { status }))
    .mockResolvedValue(fresh);
  render(tree(order.id));
  const modal = within(await dialog("Ghi chú nội bộ"));
  fireEvent.change(modal.getByRole("textbox"), { target: { value: "Bản nháp" } });
  fireEvent.click(modal.getByRole("button", { name: "Lưu ghi chú" }));
  await screen.findByRole("alert");
  return modal;
}

it("restores only newly verified actions after a denied note save", async () => {
  await rejectNoteSave(403);
  expect(screen.queryByText("Ghi chú cũ")).toBeNull();
  expect(screen.queryByRole("button", { name: "Ghi chú nội bộ" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  await screen.findByText("Ghi chú mới");
  expect(screen.queryByRole("button", { name: "Xác nhận đơn" })).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: "Ghi chú nội bộ" })).toBeEnabled());
  const modal = within(await dialog("Ghi chú nội bộ"));
  expect(modal.getByRole("textbox")).toHaveValue("Ghi chú mới");
  expect(api).toHaveBeenCalledTimes(3);
});

it("keeps the detail locked after dismissing a note conflict until a fresh read succeeds", async () => {
  const modal = await rejectNoteSave(409);
  expect(modal.getByRole("button", { name: "Lưu ghi chú" })).toBeDisabled();
  fireEvent.click(modal.getByRole("button", { name: "Đóng" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("button", { name: "Xác nhận đơn" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Ghi chú nội bộ" })).toBeDisabled();
  vi.mocked(api).mockRejectedValueOnce(new Error("network_error"));
  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
  expect(screen.getByRole("button", { name: "Xác nhận đơn" })).toBeDisabled();
  fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
  await screen.findByText("Ghi chú mới");
  expect(screen.getByRole("button", { name: "Ghi chú nội bộ" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Xác nhận đơn" })).toBeNull();
});

it("can reload directly from the note conflict dialog", async () => {
  const modal = await rejectNoteSave(409);
  fireEvent.click(modal.getByRole("button", { name: "Tải trạng thái mới" }));
  await screen.findByText("Ghi chú mới");
  expect(screen.getByRole("button", { name: "Ghi chú nội bộ" })).toBeEnabled();
  expect(api).toHaveBeenCalledTimes(3);
});
