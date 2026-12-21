import { selectOption } from "@/tests/select-option";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderDetail } from "@/components/store-order-detail";
import { ToastProvider } from "@/components/toast-provider";
import { isAllowedBackendRequest } from "@/lib/backend-target";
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
  vi.stubGlobal("crypto", { randomUUID: () => "00000000-0000-4000-8000-000000000001" });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const allocationId = "88888888-8888-4888-8888-888888888888";

function completed(overrides: Partial<StoreOrder> = {}): StoreOrder {
  const base = storeOrderFixture();
  return storeOrderFixture({
    status: "completed",
    payment_status: "received",
    payment_method: "cash",
    payment_received_at: "2026-10-31T09:55:00Z",
    prepared_at: "2026-10-31T09:50:00Z",
    delivered_at: "2026-10-31T09:55:00Z",
    allowed_actions: ["approve_return", "reject_return"],
    allocations: [
      {
        id: allocationId,
        line_id: base.lines[0].id,
        product_id: base.lines[0].product_id,
        sale_mode: "unit",
        batch_id: "99999999-9999-4999-8999-999999999999",
        farm_id: "77777777-7777-4777-8777-777777777777",
        farm_name: "Trang trại A",
        start_date: "2026-10-20",
        end_date: "2026-10-25",
        quantity: 3,
      },
    ],
    return_request: {
      status: "pending",
      reason: "Rau bị dập",
      rejection_reason: null,
      created_at: "2026-10-31T10:00:00Z",
      decided_at: null,
      refund_vnd: "0",
      images: [{ url: "https://media.test/returns/1.webp" }],
    },
    return_preview: {
      refund_vnd: "90000",
      quota_units: "0",
      referral_points: 100,
      allocations: [{ allocation_id: allocationId, can_restock: false, blocked_reason: "expired" }],
    },
    ...overrides,
  });
}

function returned() {
  return storeOrderFixture({
    status: "returned",
    payment_status: "refunded",
    allowed_actions: [],
    return_request: {
      ...completed().return_request!,
      status: "approved",
      decided_at: "2026-10-31T11:00:00Z",
      refund_vnd: "90000",
    },
  });
}

async function open(order: StoreOrder, button: string) {
  render(
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider>
          <StoreOrderDetail orderId={order.id} />
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: button }));
  return screen.getByRole("dialog");
}

const sent = () => JSON.parse(String(vi.mocked(api).mock.calls[1][1]?.body));

it("approves a return with a choice for each batch after the refund is confirmed", async () => {
  const order = completed();
  vi.mocked(api).mockResolvedValueOnce(order).mockResolvedValueOnce(returned());
  const modal = await open(order, "Duyệt trả hàng");
  expect(within(modal).getByText(/90\.000/)).toBeTruthy();
  expect(within(modal).getByText("Lô đã hết hạn, chỉ xuất hủy.")).toBeTruthy();
  const confirm = within(modal).getByRole("button", { name: "Duyệt trả hàng" });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(within(modal).getByRole("checkbox"));
  fireEvent.click(confirm);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api).mock.calls[1][0]).toBe(`admin/store-orders/${order.id}/return/approve`);
  expect(sent().allocations).toEqual([{ allocation_id: allocationId, disposition: "discard" }]);
  expect(sent().refund_confirmed).toBe(true);
  await screen.findAllByText("Trả hàng", { selector: ".mantine-Badge-label" });
});

it("asks which way goods of an open batch go, and a reason for a guest", async () => {
  const order = completed({
    allowed_actions: ["approve_return"],
    return_request: null,
    return_preview: {
      refund_vnd: "0",
      quota_units: "4",
      referral_points: 0,
      allocations: [{ allocation_id: allocationId, can_restock: true, blocked_reason: null }],
    },
  });
  vi.mocked(api).mockResolvedValueOnce(order).mockResolvedValueOnce(returned());
  const modal = await open(order, "Duyệt trả hàng");
  const confirm = within(modal).getByRole("button", { name: "Duyệt trả hàng" });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  selectOption(within(modal).getByRole("combobox"), "restock");
  fireEvent.change(within(modal).getByRole("textbox", { name: "Lý do trả hàng" }), {
    target: { value: "Khách gọi báo" },
  });
  fireEvent.click(confirm);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(sent()).toMatchObject({
    reason: "Khách gọi báo",
    allocations: [{ allocation_id: allocationId, disposition: "restock" }],
  });
});

it("rejects a return only with a reason", async () => {
  const order = completed();
  vi.mocked(api).mockResolvedValueOnce(order).mockResolvedValueOnce(order);
  const modal = await open(order, "Từ chối trả hàng");
  const confirm = within(modal).getByRole("button", { name: "Từ chối trả hàng" });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(within(modal).getByRole("textbox", { name: "Lý do từ chối" }), {
    target: { value: "Quá hạn" },
  });
  fireEvent.click(confirm);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api).mock.calls[1][0]).toBe(`admin/store-orders/${order.id}/return/reject`);
  expect(sent().reason).toBe("Quá hạn");
});

it("lets the BFF forward only the two return decisions and the returned filter", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  for (const decision of ["approve", "reject"])
    expect(isAllowedBackendRequest("POST", ["admin", "store-orders", id, "return", decision])).toBe(
      true,
    );
  expect(isAllowedBackendRequest("POST", ["admin", "store-orders", id, "return", "undo"])).toBe(
    false,
  );
});
