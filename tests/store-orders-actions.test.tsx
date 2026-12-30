import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderDetail } from "@/components/store-order-detail";
import { ToastProvider } from "@/components/toast-provider";
import type { AdminLocale } from "@/lib/admin-i18n";
import { api } from "@/lib/client-api";
import type { StoreOrder } from "@/lib/types";
import { selectOption } from "@/tests/select-option";
import {
  coinOrderFields,
  sourceLineFixture,
  storeOrderFixture,
} from "@/tests/store-orders-fixture";

vi.mock("@/components/stock-receipt-dialog", () => import("@/tests/stock-receipt-dialog-mock"));
vi.mock("@/lib/client-api", async () => {
  const { createStoreOrderApiMock } = await import("@/tests/store-orders-fixture");
  return createStoreOrderApiMock();
});
vi.mock("@/lib/use-administrative-unit-names", () => ({
  useAdministrativeUnitNames: () => ({ provinceName: null, wardName: null }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/store-orders/id",
}));

const batchA = "00000000-0000-4000-8000-0000000000a1";
const farmA = "00000000-0000-4000-8000-0000000000b1";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
beforeEach(() => {
  vi.mocked(api).mockReset();
  let n = 0;
  vi.stubGlobal("crypto", {
    randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
});

function preparing(overrides: Partial<StoreOrder> = {}) {
  const row = storeOrderFixture({ status: "preparing", ...overrides });
  return {
    ...row,
    allocation_suggestion: [{ line_id: row.lines[0].id, batch_id: batchA, quantity: 3 }],
    source_inventory: {
      refresh_required_before_prepare: true,
      lines: [
        sourceLineFixture(
          row.lines[0],
          [{ farm_id: farmA, farm_name: "Vườn A", available_quantity: 3, eligible: true }],
          farmA,
        ),
      ],
      product_reservations: [],
      candidates: [
        {
          line_id: row.lines[0].id,
          product_id: row.lines[0].product_id,
          farm_id: farmA,
          farm_name: "Vườn A",
          batch_id: batchA,
          start_date: "2026-10-30",
          end_date: "2026-11-02",
          available_quantity: 3,
        },
      ],
    },
  };
}

function view(item: StoreOrder = preparing(), locale: AdminLocale = "vi") {
  vi.mocked(api).mockResolvedValueOnce(item);
  return render(
    <AdminI18nProvider initialLocale={locale}>
      <ToastProvider>
        <AdminQueryProvider>
          {" "}
          <StoreOrderDetail orderId={item.id} />{" "}
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>,
  );
}

async function open(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }));
  return screen.getByRole("dialog");
}

function body(call: number) {
  return JSON.parse(String(vi.mocked(api).mock.calls[call][1]?.body));
}

describe("Store order actions", () => {
  it("confirms a waiting order without moving stock or recording payment", async () => {
    const item = storeOrderFixture();
    view(item);
    expect(await screen.findByRole("button", { name: "Xác nhận đơn" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Ghi nhận thanh toán" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Chuẩn bị hàng" })).not.toBeInTheDocument();
    vi.mocked(api).mockResolvedValueOnce({
      ...storeOrderFixture({ status: "preparing" }),
      confirmed_at: "2026-10-31T10:00:00Z",
    });
    const dialog = await open("Xác nhận đơn");
    expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Xác nhận đơn" }));
    expect(await screen.findByRole("button", { name: "Chuẩn bị hàng" })).toBeVisible();
    expect(vi.mocked(api).mock.calls[1][0]).toBe(`admin/store-orders/${item.id}/confirm`);
    expect(body(1)).toEqual({ idempotency_key: "00000000-0000-4000-8000-000000000001" });
  });

  it("fills in the Farm Core suggests once the order is confirmed", async () => {
    // Core suggests no Farm while the order waits, however much stock there is.
    const waiting = storeOrderFixture();
    const source = sourceLineFixture(
      waiting.lines[0],
      [{ farm_id: farmA, farm_name: "Vườn A", available_quantity: 3, eligible: false }],
      null,
      farmA,
    );
    view({
      ...waiting,
      source_inventory: {
        refresh_required_before_prepare: true,
        lines: [source],
        product_reservations: [],
        candidates: [],
      },
    });
    const dialog = await open("Xác nhận đơn");
    vi.mocked(api).mockResolvedValueOnce(preparing({ confirmed_at: "2026-10-31T10:00:00Z" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Xác nhận đơn" }));
    expect(await screen.findByRole("button", { name: "Chuẩn bị hàng" })).toBeEnabled();
    const farm = screen.getByRole("combobox", { name: /Trang trại cung cấp/ });
    expect(farm).toHaveValue("Vườn A · Còn 3");
    expect(farm).not.toHaveAttribute("aria-invalid", "true");
  });

  it("prepares a zero-total order without recording payment", async () => {
    view(
      preparing({
        coupon: {
          code: "FREE",
          discount_type: "percent",
          discount_value: "100.00",
          maximum_discount_amount: null,
        },
        discount_amount_vnd: "90000",
        ordered_discount_amount_vnd: "90000",
        shipping_fee_vnd: "0",
        total_vnd: "0",
        ordered_total_vnd: "0",
        payment_status: "not_required",
      }),
    );
    const dialog = await open("Chuẩn bị hàng");
    expect(within(dialog).getByRole("button", { name: "Chuẩn bị hàng" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Ghi nhận thanh toán" })).not.toBeInTheDocument();
  });

  it("prepares the full order with its Farm and one synchronous submit", async () => {
    const item = preparing();
    let resolve!: (value: unknown) => void;
    view(item);
    vi.mocked(api).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }) as never,
    );
    const dialog = await open("Chuẩn bị hàng");
    const confirm = within(dialog).getByRole("button", { name: "Chuẩn bị hàng" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api).mock.calls[1][0]).toBe(`admin/store-orders/${item.id}/prepare`);
    expect(body(1)).toEqual({
      idempotency_key: "00000000-0000-4000-8000-000000000001",
      lines: [{ line_id: item.lines[0].id, quantity: 3, farm_id: farmA }],
    });
    resolve({ ...item, status: "pending_delivery", prepared_at: "2026-10-31T10:00:00Z" });
  });

  it("lists each changed line and the new total before preparing fewer goods", async () => {
    const item = preparing();
    view(item);
    const quantity = await screen.findByRole("textbox", { name: "Số lượng thực tế · Rau muống" });
    expect(quantity).toHaveValue("3");
    fireEvent.change(quantity, { target: { value: "2" } });
    vi.mocked(api).mockResolvedValueOnce({
      ...item,
      status: "pending_delivery",
      prepared_at: "2026-10-31T10:00:00Z",
    });
    const dialog = await open("Chuẩn bị hàng");
    expect(within(dialog).getByText("Rau muống · Đặt 3 → thực tế 2")).toBeVisible();
    expect(within(dialog).getByText(/105\.000.*→.*75\.000/)).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Chuẩn bị hàng" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(body(1).lines).toEqual([{ line_id: item.lines[0].id, quantity: 2, farm_id: farmA }]);
  });

  it("lets the Admin prepare more than ordered while the Farm holds it", async () => {
    const base = preparing();
    const item = {
      ...base,
      source_inventory: {
        ...base.source_inventory,
        lines: base.source_inventory.lines.map((line) => ({
          ...line,
          farms: line.farms.map((farm) => ({ ...farm, available_quantity: 5 })),
        })),
      },
    };
    view(item);
    const quantity = await screen.findByRole("textbox", { name: "Số lượng thực tế · Rau muống" });
    fireEvent.change(quantity, { target: { value: "5" } });
    expect(quantity).not.toHaveAccessibleDescription();
    vi.mocked(api).mockResolvedValueOnce({
      ...item,
      status: "pending_delivery",
      prepared_at: "2026-10-31T10:00:00Z",
    });
    const dialog = await open("Chuẩn bị hàng");
    expect(within(dialog).getByText("Rau muống · Đặt 3 → thực tế 5")).toBeVisible();
    expect(within(dialog).getByText(/105\.000.*→.*165\.000/)).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Chuẩn bị hàng" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(body(1).lines).toEqual([{ line_id: item.lines[0].id, quantity: 5, farm_id: farmA }]);
    expect(within(dialog).queryByText(/trừ điểm trước nếu khách còn điểm/)).toBeNull();
  });

  it("notes that a raised points line spends points first", async () => {
    const row = storeOrderFixture({ status: "preparing" });
    const pointsLine = {
      ...row.lines[0],
      quota_group_id: "77777777-7777-4777-8777-777777777777",
      quota_cost: 1,
      quota_quantity: 3,
      quota_units: 3,
      cash_quantity: 0,
      cash_subtotal_vnd: "0",
      ordered_quota_quantity: 3,
      ordered_cash_quantity: 0,
      ordered_cash_subtotal_vnd: "0",
    };
    const base = preparing({
      lines: [pointsLine],
      subtotal_vnd: "0",
      ordered_subtotal_vnd: "0",
      total_vnd: "15000",
      ordered_total_vnd: "15000",
    });
    const item = {
      ...base,
      source_inventory: {
        ...base.source_inventory,
        lines: base.source_inventory.lines.map((line) => ({
          ...line,
          farms: line.farms.map((farm) => ({ ...farm, available_quantity: 5 })),
        })),
      },
    };
    view(item);
    const quantity = await screen.findByRole("textbox", { name: "Số lượng thực tế · Rau muống" });
    fireEvent.change(quantity, { target: { value: "4" } });
    const dialog = await open("Chuẩn bị hàng");
    expect(within(dialog).getByText(/trừ điểm trước nếu khách còn điểm/)).toBeVisible();
    expect(within(dialog).getByText(/15\.000.*→.*45\.000/)).toBeVisible();
  });

  it("does not note points for units already saved above the order", async () => {
    const [line] = storeOrderFixture().lines;
    // Saved at 4 while preparing; Core paid the extra unit in points then.
    const saved = {
      ...line,
      quota_group_id: "77777777-7777-4777-8777-777777777777",
      quota_cost: 1,
      quantity: 4,
      quota_quantity: 4,
      quota_units: 4,
      cash_quantity: 0,
      cash_subtotal_vnd: "0",
      ordered_quota_quantity: 3,
      ordered_cash_quantity: 0,
      ordered_cash_subtotal_vnd: "0",
    };
    const base = preparing({
      lines: [saved],
      subtotal_vnd: "0",
      ordered_subtotal_vnd: "0",
      total_vnd: "15000",
      ordered_total_vnd: "15000",
      updated_at: "2026-10-31T09:00:00Z",
      allowed_actions: ["prepare", "cancel", "edit_lines"],
    });
    const item = {
      ...base,
      source_inventory: {
        ...base.source_inventory,
        lines: base.source_inventory.lines.map((row) => ({
          ...row,
          farms: row.farms.map((farm) => ({ ...farm, available_quantity: 5 })),
        })),
      },
    };
    view(item);
    const dialog = await open("Chuẩn bị hàng");
    expect(within(dialog).queryByText(/trừ điểm trước nếu khách còn điểm/)).toBeNull();
  });

  it.each(["0", "1000", ""])("blocks preparing a line with the quantity %j", async (raw) => {
    view(preparing());
    const quantity = await screen.findByRole("textbox", { name: "Số lượng thực tế · Rau muống" });
    fireEvent.change(quantity, { target: { value: raw } });
    expect(screen.getByRole("button", { name: "Chuẩn bị hàng" })).toBeDisabled();
    expect(quantity).toHaveAccessibleDescription("Nhập số nguyên từ 1 đến 999.");
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("starts a ready order's delivery", async () => {
    const item = storeOrderFixture({ status: "pending_delivery" });
    view(item);
    vi.mocked(api).mockResolvedValueOnce({
      ...storeOrderFixture({ status: "shipping" }),
      shipping_at: "2026-10-31T10:00:00Z",
    });
    const dialog = await open("Bắt đầu giao");
    fireEvent.click(within(dialog).getByRole("button", { name: "Bắt đầu giao" }));
    expect(await screen.findByRole("button", { name: "Xác nhận đã giao" })).toBeEnabled();
    expect(vi.mocked(api).mock.calls[1][0]).toBe(`admin/store-orders/${item.id}/start-delivery`);
    expect(body(1)).toEqual({ idempotency_key: expect.any(String) });
  });

  it("requires a cancel reason and preserves the reason after a network failure with the same retry key", async () => {
    const item = preparing();
    view(item);
    vi.mocked(api).mockRejectedValue(new Error("network_error"));
    const dialog = await open("Hủy đơn");
    expect(within(dialog).getByRole("button", { name: "Hủy đơn" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Lý do hủy"), { target: { value: "Hết hàng" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hủy đơn" }));
    expect(await within(dialog).findByText(/Không thể kết nối/)).toBeVisible();
    expect(within(dialog).getByLabelText("Lý do hủy")).toHaveValue("Hết hàng");
    const firstPayload = body(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Hủy đơn" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
    expect(body(2).idempotency_key).toBe(firstPayload.idempotency_key);
  });

  it.each([
    ["pending_review", false],
    ["preparing", false],
    ["pending_delivery", true],
    ["shipping", true],
  ] as const)(
    "tells the Admin when cancelling a %s order returns stock",
    async (status, returns) => {
      view(storeOrderFixture({ status }));
      const dialog = await open("Hủy đơn");
      const note = "Hàng đã xuất kho sẽ tự hoàn về đúng lô cũ.";
      if (returns) expect(within(dialog).getByText(note)).toBeVisible();
      else expect(within(dialog).queryByText(note)).not.toBeInTheDocument();
    },
  );

  it("changes the delivery date to a day from today on", async () => {
    const item = storeOrderFixture({ delivery_date: "2099-11-04" });
    view(item);
    vi.mocked(api).mockResolvedValueOnce({ ...item, delivery_date: "2099-11-05" });
    const dialog = await open("Đổi ngày giao");
    const date = within(dialog).getByRole("textbox", { name: /Ngày giao mới/ });
    const confirm = within(dialog).getByRole("button", { name: "Đổi ngày giao" });
    expect(date).toHaveValue("04/11/2099");
    expect(confirm).toBeDisabled();
    fireEvent.change(date, { target: { value: "01/01/2020" } });
    expect(within(dialog).getByText("Chọn ngày giao từ hôm nay trở đi.")).toBeVisible();
    expect(confirm).toBeDisabled();
    fireEvent.change(date, { target: { value: "05/11/2099" } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api).mock.calls[1][0]).toBe(`admin/store-orders/${item.id}/delivery-date`);
    expect(body(1)).toEqual({ idempotency_key: expect.any(String), delivery_date: "2099-11-05" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("offers no delivery-date change for a CSA round order", async () => {
    view(storeOrderFixture({ source: "csa_round" }));
    await screen.findByRole("button", { name: "Hủy đơn" });
    expect(screen.queryByRole("button", { name: "Đổi ngày giao" })).not.toBeInTheDocument();
  });

  it("records payment on a delivered order with its method and an explicit confirmation", async () => {
    const item = storeOrderFixture({
      status: "delivered",
      prepared_at: "2026-10-30T10:00:00Z",
      delivered_at: "2026-10-31T09:00:00Z",
    });
    view(item);
    vi.mocked(api).mockResolvedValueOnce(
      storeOrderFixture({
        status: "completed",
        payment_status: "received",
        payment_method: "cash",
        payment_received_at: "2026-10-31T10:00:00Z",
      }),
    );
    const dialog = await open("Ghi nhận thanh toán");
    const confirm = within(dialog).getByRole("button", { name: "Ghi nhận thanh toán" });
    expect(confirm).toBeDisabled();
    selectOption(within(dialog).getByRole("combobox", { name: "Phương thức thanh toán" }), "cash");
    expect(confirm).toBeDisabled();
    fireEvent.click(
      within(dialog).getByLabelText(
        "Tôi xác nhận đã nhận đủ tiền. Phương thức thanh toán không sửa được sau khi lưu.",
      ),
    );
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api).mock.calls[1][0]).toBe(`admin/store-orders/${item.id}/record-payment`);
    expect(body(1)).toEqual({
      idempotency_key: expect.any(String),
      payment_method: "cash",
      note: "",
    });
    expect(
      await screen.findByText("Hoàn thành", { selector: ".mantine-Badge-label" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Ghi nhận thanh toán" })).not.toBeInTheDocument();
  });

  it("keeps a 400 validation failure distinct from a 409 reload conflict", async () => {
    view();
    vi.mocked(api).mockRejectedValueOnce(
      Object.assign(new Error("validation_error"), { status: 400, field: "lines" }),
    );
    const dialog = await open("Hủy đơn");
    fireEvent.change(within(dialog).getByLabelText("Lý do hủy"), {
      target: { value: "Hết hàng" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hủy đơn" }));

    expect(await within(dialog).findByText(/lines/)).toBeVisible();
    expect(within(dialog).queryByRole("button", { name: "Tải trạng thái mới" })).toBeNull();
    expect(within(dialog).getByLabelText("Lý do hủy")).toHaveValue("Hết hàng");
  });

  it("leaves a line removed while preparing out of the weights to deliver", async () => {
    const [line] = storeOrderFixture().lines;
    const item = storeOrderFixture({
      status: "shipping",
      payment_status: "received",
      lines: [
        {
          ...line,
          sale_mode: "weight",
          price_basis_quantity: 1000,
          name: "Cà chua",
          quantity: 800,
          cash_quantity: 800,
          cash_subtotal_vnd: "24000",
          ordered_quantity: 800,
          ordered_cash_quantity: 800,
          ordered_cash_subtotal_vnd: "24000",
        },
        {
          ...line,
          id: "55555555-5555-4555-8555-555555555555",
          product_id: "66666666-6666-4666-8666-666666666666",
          name: "Cải ngọt",
          quantity: 0,
          cash_quantity: 0,
          cash_subtotal_vnd: "0",
        },
      ],
      subtotal_vnd: "24000",
      ordered_subtotal_vnd: "114000",
      total_vnd: "39000",
      ordered_total_vnd: "129000",
    });
    view(item);
    const dialog = await open("Xác nhận đã giao");
    expect(within(dialog).getByText(/Cà chua/)).toBeVisible();
    expect(within(dialog).queryByText(/Cải ngọt/)).toBeNull();
  });

  it("delivers a shipping order and reloads intentionally on a 409 conflict", async () => {
    const item = storeOrderFixture({ status: "shipping", payment_status: "received" });
    view(item);
    vi.mocked(api)
      .mockRejectedValueOnce(
        Object.assign(new Error("store_order_state_conflict"), { status: 409 }),
      )
      .mockResolvedValueOnce({ ...item, status: "delivered" });
    const dialog = await open("Xác nhận đã giao");
    fireEvent.click(within(dialog).getByLabelText("Tôi xác nhận khách đã nhận hàng."));
    fireEvent.click(within(dialog).getByRole("button", { name: "Xác nhận đã giao" }));
    expect(await within(dialog).findByText(/đã thay đổi/)).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Tải trạng thái mới" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
  });

  it("refreshes preparation after a stock coverage conflict without replaying the mutation", async () => {
    const item = preparing();
    const [candidate] = item.source_inventory.candidates;
    view(item);
    vi.mocked(api)
      .mockRejectedValueOnce(
        Object.assign(new Error("store_allocation_stale"), {
          status: 409,
          payload: {
            errors: [
              {
                code: "store_allocation_stale",
                context: {
                  line_id: item.lines[0].id,
                  farm_id: farmA,
                  product_id: candidate.product_id,
                  available_quantity: 1,
                },
              },
            ],
          },
        }),
      )
      .mockResolvedValueOnce({
        ...item,
        allocation_suggestion: [{ ...item.allocation_suggestion[0], quantity: 1 }],
        source_inventory: {
          ...item.source_inventory,
          candidates: [{ ...candidate, available_quantity: 1 }],
          lines: [
            sourceLineFixture(
              item.lines[0],
              [{ farm_id: farmA, farm_name: "Vườn A", available_quantity: 1, eligible: false }],
              null,
              farmA,
            ),
          ],
        },
      });

    const dialog = await open("Chuẩn bị hàng");
    const confirm = within(dialog).getByRole("button", { name: "Chuẩn bị hàng" });
    fireEvent.click(confirm);
    const reload = await within(dialog).findByRole("button", { name: "Tải trạng thái mới" });
    expect(confirm).toBeDisabled();
    expect(api).toHaveBeenCalledTimes(2);

    fireEvent.click(reload);
    const editor = screen.getByRole("region", { name: "Sản phẩm" });
    await waitFor(() =>
      expect(within(editor).getByRole("combobox")).toHaveAttribute("aria-invalid", "true"),
    );
    expect(screen.getByRole("button", { name: "Chuẩn bị hàng" })).toBeDisabled();
    // The Admin can lower the line so the Farm that has only 1 left serves it.
    fireEvent.change(within(editor).getByRole("textbox"), { target: { value: "1" } });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Chuẩn bị hàng" })).toBeEnabled(),
    );
    expect(
      vi.mocked(api).mock.calls.map(([path, init]) => [path, ...(init ? [init] : [])]),
    ).toEqual([
      [`admin/store-orders/${item.id}`, { signal: expect.any(AbortSignal) }],
      [`admin/store-orders/${item.id}/prepare`, expect.objectContaining({ method: "POST" })],
      [`admin/store-orders/${item.id}`, { signal: expect.any(AbortSignal) }],
    ]);
  });

  it("shows a stale snapshot warning and locks mutations when conflict reload fails", async () => {
    const item = preparing();
    vi.mocked(api)
      .mockResolvedValueOnce(item)
      .mockRejectedValueOnce(
        Object.assign(new Error("store_order_state_conflict"), { status: 409 }),
      )
      .mockRejectedValueOnce(new Error("network_error"))
      .mockResolvedValueOnce({ ...item, updated_at: "2026-10-31T10:03:00Z" });
    render(
      <AdminI18nProvider initialLocale="vi">
        <ToastProvider>
          <AdminQueryProvider>
            {" "}
            <StoreOrderDetail orderId={item.id} />{" "}
          </AdminQueryProvider>
        </ToastProvider>
      </AdminI18nProvider>,
    );

    const dialog = await open("Hủy đơn");
    fireEvent.change(within(dialog).getByLabelText("Lý do hủy"), {
      target: { value: "Hết hàng" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Hủy đơn" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Tải trạng thái mới" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/chưa được làm mới/i);
    expect(screen.getByRole("button", { name: "Chuẩn bị hàng" })).toBeDisabled();
    fireEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByRole("button", { name: "Chuẩn bị hàng" })).toBeEnabled();
  });
});

it("cancels an order whose payment was received only after the refund is confirmed", async () => {
  const item = preparing({ payment_status: "received", payment_method: "cash" });
  view(item);
  const dialog = await open("Hủy đơn");
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Lý do hủy" }), {
    target: { value: "Khách đổi ý" },
  });
  const confirm = within(dialog).getByRole("button", { name: "Hủy đơn" });
  expect(confirm).toBeDisabled();
  vi.mocked(api).mockResolvedValueOnce({
    ...item,
    status: "cancelled",
    payment_status: "refunded",
    cancelled_at: "2026-10-31T10:00:00Z",
  });
  fireEvent.click(within(dialog).getByRole("checkbox", { name: /đã hoàn tiền cho khách/ }));
  fireEvent.click(confirm);
  await waitFor(() => expect(vi.mocked(api).mock.calls).toHaveLength(2));
  expect(vi.mocked(api).mock.calls[1][0]).toBe(`admin/store-orders/${item.id}/cancel`);
  expect(body(1)).toEqual({
    idempotency_key: "00000000-0000-4000-8000-000000000001",
    reason: "Khách đổi ý",
    refund_confirmed: true,
  });
});

it("cancels an unpaid order without a refund confirmation", async () => {
  view(preparing());
  const dialog = await open("Hủy đơn");
  expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
});

it("counts Unicode code points in a cancel reason and validates the full paste before sending", async () => {
  const item = preparing();
  view(item);
  const dialog = await open("Hủy đơn");
  const reason = within(dialog).getByRole("textbox", { name: "Lý do hủy" });
  const confirm = within(dialog).getByRole("button", { name: "Hủy đơn" });
  fireEvent.change(reason, { target: { value: " \n\t " } });
  expect(confirm).toBeDisabled();
  const atLimit = `Hủy 31/10 ${"🌱".repeat(990)}`;
  fireEvent.change(reason, { target: { value: ` \n${atLimit}  ` } });
  expect(Array.from(atLimit)).toHaveLength(1000);
  expect(confirm).toBeEnabled();

  fireEvent.change(reason, { target: { value: `${atLimit}!` } });
  expect(reason).toHaveValue(`${atLimit}!`);
  expect(reason).toHaveAttribute("aria-invalid", "true");
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(api).toHaveBeenCalledTimes(1);

  fireEvent.change(reason, { target: { value: `  ${atLimit}\n` } });
  expect(reason).not.toHaveAttribute("aria-invalid", "true");
  vi.mocked(api).mockResolvedValueOnce({ ...item, status: "cancelled" });
  fireEvent.click(confirm);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(vi.mocked(api).mock.calls[1][1]?.body))).toMatchObject({
    reason: atLimit,
  });
});

it("enforces the record-payment note contract and submits its trimmed field only", async () => {
  const order = storeOrderFixture({
    status: "delivered",
    delivered_at: "2026-10-31T09:00:00Z",
  });
  const label = "Ghi nhận thanh toán";
  const max = 2000;
  view(order);
  const dialog = await open(label);
  selectOption(
    within(dialog).getByRole("combobox", { name: "Phương thức thanh toán" }),
    "bank_transfer",
  );
  fireEvent.click(
    within(dialog).getByLabelText(
      "Tôi xác nhận đã nhận đủ tiền. Phương thức thanh toán không sửa được sau khi lưu.",
    ),
  );
  const input = within(dialog).getByRole("textbox", { name: "Ghi chú thanh toán" });
  const confirm = within(dialog).getByRole("button", { name: label });
  fireEvent.change(input, { target: { value: " \n\t " } });
  expect(confirm).toBeEnabled();

  const prefix = "Đã đối soát 31/10. ";
  const text = prefix + "🌱".repeat(max - Array.from(prefix).length);
  fireEvent.input(input, { target: { value: text + "." }, inputType: "insertFromPaste" });
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveValue(text + ".");
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(api).toHaveBeenCalledTimes(1);

  fireEvent.change(input, { target: { value: `  ${text} \n` } });
  expect(input).not.toHaveAttribute("aria-invalid", "true");
  expect(confirm).toBeEnabled();
  vi.mocked(api).mockRejectedValueOnce(
    Object.assign(new Error("validation_error"), { status: 400 }),
  );
  fireEvent.click(confirm);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api).mock.lastCall?.[0]).toBe(`admin/store-orders/${order.id}/record-payment`);
  expect(JSON.parse(String(vi.mocked(api).mock.lastCall?.[1]?.body))).toEqual({
    idempotency_key: expect.any(String),
    payment_method: "bank_transfer",
    note: text,
  });
});

describe("Editing lines while preparing", () => {
  const second = "55555555-5555-4555-8555-555555555555";

  function editable(overrides: Partial<StoreOrder> = {}) {
    const [line] = storeOrderFixture().lines;
    return storeOrderFixture({
      status: "preparing",
      updated_at: "2026-10-31T09:00:00Z",
      lines: [
        line,
        {
          ...line,
          id: second,
          product_id: "66666666-6666-4666-8666-666666666666",
          name: "Cải ngọt",
        },
      ],
      allowed_actions: ["prepare", "cancel", "change_delivery_date", "edit_lines"],
      ...overrides,
    });
  }

  it("removes a line, previews the total and saves before preparing", async () => {
    const item = editable();
    view(item);
    fireEvent.click(await screen.findByRole("button", { name: "Xóa Cải ngọt" }));
    expect(screen.queryByText("Cải ngọt")).toBeNull();
    expect(screen.getByRole("button", { name: "Chuẩn bị hàng" })).toBeDisabled();
    expect(screen.getByText("Lưu thay đổi trước khi chuẩn bị xong.")).toBeVisible();
    // Beside "Add product", above the lines.
    expect(
      screen
        .getByRole("button", { name: "Thêm sản phẩm" })
        .compareDocumentPosition(screen.getByRole("button", { name: "Lưu thay đổi" })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
      screen
        .getByRole("button", { name: "Lưu thay đổi" })
        .compareDocumentPosition(screen.getAllByRole("listitem")[0]),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    const [kept, removed] = item.lines;
    const saved = editable({
      updated_at: "2026-10-31T09:05:00Z",
      lines: [kept, { ...removed, quantity: 0, cash_quantity: 0, cash_subtotal_vnd: "0" }],
      subtotal_vnd: "90000",
      total_vnd: "105000",
    });
    vi.mocked(api).mockResolvedValueOnce({
      data: saved,
      meta: { quota_eligible_product_ids: [] },
    });
    expect(await screen.findByText(/Tổng tiền sau khi lưu: .* → 105\.000/)).toBeVisible();
    expect(vi.mocked(api).mock.calls[1][0]).toBe(
      `admin/store-orders/${item.id}/edit-lines/preview`,
    );
    const request = {
      expected_updated_at: item.updated_at,
      lines: [{ line_id: kept.id, quantity: 3 }],
    };
    expect(body(1)).toEqual(request);

    vi.mocked(api).mockResolvedValueOnce(saved);
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
    expect(vi.mocked(api).mock.calls[2][0]).toBe(`admin/store-orders/${item.id}/edit-lines`);
    expect(body(2)).toEqual({ idempotency_key: expect.any(String), ...request });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Chuẩn bị hàng" })).toBeEnabled(),
    );
    expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
    expect(screen.queryByText("Cải ngọt")).toBeNull();
  });

  it.each([
    ["store_stock_changed", 409, "Kho không còn đủ cho số lượng này."],
    [
      "store_quantity_invalid",
      400,
      "Số lượng nằm ngoài mức mua tối thiểu hoặc tối đa của sản phẩm này.",
    ],
  ])("shows %s under the Product it concerns and keeps the edits", async (code, status, text) => {
    const item = editable();
    view(item);
    const quantity = (
      await screen.findAllByRole("textbox", { name: "Số lượng thực tế · Cải ngọt" })
    )[0];
    vi.mocked(api).mockRejectedValueOnce(
      Object.assign(new Error(code), {
        status,
        payload: {
          errors: [
            {
              code,
              context: { product_id: item.lines[1].product_id, available_quantity: 4 },
            },
          ],
        },
      }),
    );
    fireEvent.change(quantity, { target: { value: "9" } });
    const item2 = screen.getAllByRole("listitem")[1];
    expect(await within(item2).findByRole("alert")).toHaveTextContent(text);
    expect(quantity).toHaveValue("9");
    expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeEnabled();
  });

  it("shows a problem about a Product no row holds above the list", async () => {
    const item = editable();
    view(item);
    const quantity = (
      await screen.findAllByRole("textbox", { name: "Số lượng thực tế · Cải ngọt" })
    )[0];
    vi.mocked(api).mockRejectedValueOnce(
      Object.assign(new Error("store_stock_changed"), {
        status: 409,
        payload: {
          errors: [
            {
              code: "store_stock_changed",
              context: { product_id: "99999999-9999-4999-8999-999999999999" },
            },
          ],
        },
      }),
    );
    fireEvent.change(quantity, { target: { value: "9" } });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Kho không còn đủ cho số lượng này.");
    expect(alert.compareDocumentPosition(screen.getAllByRole("listitem")[0])).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("reads the Farms of the order's own lines again once stock came in", async () => {
    const item = editable();
    const [short, other] = item.lines;
    const stocked = (available: number) => ({
      ...item,
      source_inventory: {
        refresh_required_before_prepare: true,
        product_reservations: [],
        candidates: [],
        lines: [short, other].map((line) => {
          const count = line === short ? available : 9;
          const eligible = count >= line.quantity;
          return sourceLineFixture(
            line,
            [{ farm_id: farmA, farm_name: "Vườn A", available_quantity: count, eligible }],
            eligible ? farmA : null,
            farmA,
          );
        }),
      },
    });
    view(stocked(1));
    const farm = await screen.findByRole("combobox", { name: /Trang trại cung cấp Rau muống/ });
    expect(farm).toHaveAttribute("aria-invalid", "true");
    // An edit not saved yet stays.
    vi.mocked(api).mockResolvedValue(stocked(5));
    const quantity = screen.getByRole("textbox", { name: "Số lượng thực tế · Cải ngọt" });
    fireEvent.change(quantity, { target: { value: "2" } });

    fireEvent.click(screen.getByRole("button", { name: "Nhập hàng cho Rau muống" }));
    fireEvent.click(screen.getByRole("button", { name: "Received enough" }));
    await waitFor(() => expect(farm).toHaveValue("Vườn A · Còn 5"));
    expect(farm).not.toHaveAttribute("aria-invalid", "true");
    expect(quantity).toHaveValue("2");
  });

  it("keeps the last item: it cannot be removed", async () => {
    const item = editable();
    view(item);
    fireEvent.click(await screen.findByRole("button", { name: "Xóa Cải ngọt" }));
    const last = screen.getByRole("button", { name: "Xóa Rau muống" });
    expect(last).toHaveAttribute("aria-disabled", "true");
    expect(last).toHaveAccessibleDescription(
      "Đơn phải còn ít nhất một món. Muốn bỏ hết thì hủy đơn.",
    );
    fireEvent.click(last);
    expect(screen.getByText("Rau muống")).toBeVisible();
  });

  it("drops the edits when the order is withdrawn and read again", async () => {
    const item = editable();
    view(item);
    vi.mocked(api).mockImplementation((path) =>
      String(path).endsWith("/preview")
        ? Promise.reject(Object.assign(new Error("store_order_not_found"), { status: 404 }))
        : Promise.resolve(item),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Xóa Cải ngọt" }));
    const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
    fireEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("button", { name: "Xóa Cải ngọt" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
  });

  it("keeps a line another Admin added when a refresh lands on edits", async () => {
    const item = editable();
    view(item);
    const quantity = await screen.findByRole("textbox", { name: "Số lượng thực tế · Rau muống" });
    // The preview of the edit stays pending; only the refresh is answered.
    vi.mocked(api).mockImplementation((path) =>
      String(path).endsWith("/preview") ? new Promise(() => {}) : Promise.resolve(newer),
    );
    const newer = editable({
      updated_at: "2026-10-31T09:10:00Z",
      lines: [
        ...item.lines,
        {
          ...item.lines[0],
          id: "99999999-9999-4999-8999-999999999999",
          product_id: "44444444-4444-4444-8444-444444444444",
          name: "Mồng tơi",
          ordered_quantity: 0,
          ordered_cash_quantity: 0,
          ordered_cash_subtotal_vnd: "0",
        },
      ],
    });
    fireEvent.change(quantity, { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));
    expect(await screen.findByText("Mồng tơi")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Số lượng thực tế · Rau muống" })).toHaveValue("5");
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));
    await waitFor(() =>
      expect(vi.mocked(api).mock.calls.some(([path]) => String(path).endsWith("/edit-lines"))).toBe(
        true,
      ),
    );
    const save = vi
      .mocked(api)
      .mock.calls.findIndex(([path]) => String(path).endsWith("/edit-lines"));
    expect(body(save)).toMatchObject({
      expected_updated_at: newer.updated_at,
      lines: [
        { line_id: item.lines[0].id, quantity: 5 },
        { line_id: item.lines[1].id, quantity: 3 },
        { line_id: "99999999-9999-4999-8999-999999999999", quantity: 3 },
      ],
    });
  });

  it("shows what coins leave to collect after the save, as Core counts them", async () => {
    const item = editable({
      subtotal_vnd: "180000",
      total_vnd: "195000",
      coins_used: "150000",
      amount_due_vnd: "45000",
    });
    view(item);
    fireEvent.click(await screen.findByRole("button", { name: "Xóa Cải ngọt" }));
    vi.mocked(api).mockResolvedValueOnce({
      data: editable({ total_vnd: "105000", coins_used: "105000", amount_due_vnd: "0" }),
      meta: { quota_eligible_product_ids: [] },
    });
    expect(await screen.findByText(/^Còn phải thu: 0\D*$/u)).toBeVisible();
    expect(screen.getByText("Xu trả lại khách: 45.000 xu")).toBeVisible();
  });

  it("keeps the customer's CSA round order to quantities and Farms", async () => {
    const item = editable({ allowed_actions: ["prepare", "cancel"] });
    view(item);
    expect(
      await screen.findByRole("textbox", { name: "Số lượng thực tế · Cải ngọt" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Thêm sản phẩm" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Xóa Cải ngọt" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Lưu thay đổi" })).toBeNull();
  });
});

it.each([
  { quantity: "2", due: /^Còn phải thu\D*0\D*$/u, returned: "25.000 xu" },
  { quantity: "5", due: /65\.000/u, returned: null },
])("shows what coins leave to collect when $quantity are prepared", async (expected) => {
  const item = preparing({ coins_used: "100000", amount_due_vnd: "5000" });
  item.source_inventory.lines[0].farms[0].available_quantity = 5;
  view(item);
  fireEvent.change(await screen.findByRole("textbox", { name: "Số lượng thực tế · Rau muống" }), {
    target: { value: expected.quantity },
  });
  const dialog = await open("Chuẩn bị hàng");
  const row = (label: string) =>
    within(dialog).queryByText(label, { selector: "dt" })?.parentElement ?? null;
  expect(row("Còn phải thu")).toHaveTextContent(expected.due);
  if (expected.returned) expect(row("Xu trả lại khách")).toHaveTextContent(expected.returned);
  else expect(row("Xu trả lại khách")).toBeNull();
});

it("asks only for the money coins did not cover", async () => {
  view(
    storeOrderFixture({
      ...coinOrderFields,
      status: "delivered",
      delivered_at: "2026-10-31T09:00:00Z",
    }),
  );
  const dialog = await open("Ghi nhận thanh toán");
  const due = within(dialog).getByText("Còn phải thu", { selector: "dt" }).parentElement!;
  expect(due).toHaveTextContent(/80.000/);
  fireEvent.click(within(dialog).getByRole("combobox", { name: "Phương thức thanh toán" }));
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
    "Tiền mặt",
    "Chuyển khoản",
  ]);
});

it("cancels an order paid only in coins without asking about money", async () => {
  const item = preparing({
    coins_used: "105000",
    amount_due_vnd: "0",
    payment_status: "received",
    payment_method: "coins",
  });
  view(item);
  const dialog = await open("Hủy đơn");
  expect(within(dialog).queryByRole("checkbox")).not.toBeInTheDocument();
  const coins = within(dialog).getByText("Xu trả lại khách", { selector: "dt" }).parentElement!;
  expect(coins).toHaveTextContent("105.000 xu");
  expect(within(dialog).queryByText("Tiền trả lại khách")).not.toBeInTheDocument();
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Lý do hủy" }), {
    target: { value: "Khách đổi ý" },
  });
  vi.mocked(api).mockResolvedValueOnce({ ...item, status: "cancelled" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Hủy đơn" }));
  await waitFor(() => expect(vi.mocked(api).mock.calls).toHaveLength(2));
  expect(body(1)).toEqual({ idempotency_key: expect.any(String), reason: "Khách đổi ý" });
});

it("splits what a cancelled order gives back into coins and money", async () => {
  view(preparing({ ...coinOrderFields, payment_status: "received", payment_method: "cash" }));
  const dialog = await open("Hủy đơn");
  expect(
    within(dialog).getByRole("checkbox", { name: /đã hoàn tiền cho khách/ }),
  ).not.toBeChecked();
  const value = (label: string) =>
    within(dialog).getByText(label, { selector: "dt" }).parentElement!;
  expect(value("Xu trả lại khách")).toHaveTextContent("25.000 xu");
  expect(value("Tiền trả lại khách")).toHaveTextContent(/80.000/);
});
