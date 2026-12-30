import { selectOption } from "@/tests/select-option";
import { focusManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderDetail } from "@/components/store-order-detail";
import { StoreOrderReturnPanel } from "@/components/store-order-return";
import { ToastProvider } from "@/components/toast-provider";
import { isAllowedBackendRequest } from "@/lib/backend-target";
import { api } from "@/lib/client-api";
import type { StoreOrder, StoreReturnPreview } from "@/lib/types";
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
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
});

const rau = {
  ...storeOrderFixture().lines[0],
  name: "Rau cải",
  quantity: 2,
  cash_quantity: 2,
  cash_subtotal_vnd: "60000",
};
const dau = {
  ...rau,
  id: "44444444-4444-4444-8444-444444444444",
  product_id: "55555555-5555-4555-8555-555555555555",
  name: "Dầu ăn",
  quantity: 1,
  cash_quantity: 1,
  cash_subtotal_vnd: "30000",
};

type RequestLine = NonNullable<StoreOrder["return_request"]>["lines"][number];
const asked = (line_id: string, requested_quantity: number, taken?: [number, string]) =>
  ({
    line_id,
    requested_quantity,
    approved_quantity: taken ? taken[0] : null,
    refund_vnd: taken ? taken[1] : null,
  }) satisfies RequestLine;

function completed(overrides: Partial<StoreOrder> = {}): StoreOrder {
  return storeOrderFixture({
    status: "completed",
    payment_status: "received",
    payment_method: "cash",
    payment_received_at: "2026-10-31T09:55:00Z",
    prepared_at: "2026-10-31T09:50:00Z",
    delivered_at: "2026-10-31T09:55:00Z",
    lines: [rau, dau],
    allowed_actions: ["approve_return", "reject_return"],
    partially_returned: false,
    return_request: {
      status: "pending",
      reason: "Rau bị dập",
      rejection_reason: null,
      created_at: "2026-10-31T10:00:00Z",
      decided_at: null,
      refund_vnd: "0",
      refund_coins: "0",
      lines: [asked(rau.id, 1), asked(dau.id, 1)],
      images: [{ url: "https://media.test/returns/1.webp" }],
    },
    ...overrides,
  });
}

function partlyReturned(coins = "115000") {
  return completed({
    allowed_actions: [],
    partially_returned: true,
    return_request: {
      ...completed().return_request!,
      status: "approved",
      decided_at: "2026-10-31T11:00:00Z",
      refund_vnd: "115000",
      refund_coins: coins,
      lines: [asked(rau.id, 1, [1, "25000"]), asked(dau.id, 1, [1, "90000"])],
    },
  });
}

/** What Core answers for the lines asked: 25,000 a unit of Rau cải, 90,000 for Dầu ăn. */
function corePreview(body: string, changes: Partial<StoreReturnPreview> = {}): StoreReturnPreview {
  const lines = (
    JSON.parse(body) as { lines: Array<{ line_id: string; quantity: number }> }
  ).lines.map(({ line_id, quantity }) => ({
    line_id,
    quantity,
    refund_vnd: String((line_id === rau.id ? 25000 : 90000) * quantity),
    takes_stock: true,
    can_restock: true,
    blocked_reason: null,
  }));
  return {
    refund_vnd: String(lines.reduce((total, line) => total + Number(line.refund_vnd), 0)),
    refund_method: "coins",
    referral_points: 0,
    lines,
    ...changes,
  };
}

type Answer = (body: string) => unknown;
/** Answers by path, so that the number of previews does not matter. */
function serve(order: StoreOrder, answers: { preview?: Answer; approve?: Answer } = {}) {
  vi.mocked(api).mockImplementation(async (path, init) => {
    const body = String(init?.body);
    if (path.endsWith("/return/preview")) return (answers.preview ?? corePreview)(body);
    if (path.endsWith("/return/approve"))
      return answers.approve ? answers.approve(body) : partlyReturned();
    return order;
  });
}

const calls = (path: string) =>
  vi
    .mocked(api)
    .mock.calls.filter(([url]) => url.endsWith(path))
    .map(([, init]) => JSON.parse(String(init?.body)));

function show(order: StoreOrder) {
  render(
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider>
          <StoreOrderDetail orderId={order.id} />
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>,
  );
}

async function open(order: StoreOrder, button: string) {
  show(order);
  fireEvent.click(await screen.findByRole("button", { name: button }));
  return screen.getByRole("dialog");
}

function showPanel(order: StoreOrder) {
  return render(
    <AdminI18nProvider initialLocale="vi">
      <StoreOrderReturnPanel order={order} />
    </AdminI18nProvider>,
  );
}

/** What stands beside, then below, a label of the panel. */
const panelRow = (panel: HTMLElement, label: string) =>
  [...within(panel).getByText(label).parentElement!.querySelectorAll("dd")].map(
    (value) => value.textContent ?? "",
  );

const sent = () => JSON.parse(String(vi.mocked(api).mock.calls[1][1]?.body));
const approveButton = (modal: HTMLElement, name = "Duyệt trả hàng") =>
  within(modal).getByRole<HTMLButtonElement>("button", { name });
const coinsTick = "Hoàn 115.000 xu vào tài khoản khách. Không thể hoàn tác.";
const quantityOf = (modal: HTMLElement, name: string) =>
  within(modal).getByRole<HTMLInputElement>("textbox", { name: `Nhận lại · ${name}` });
const goodsOf = (modal: HTMLElement, name: string) =>
  within(modal).findByRole("combobox", { name: `Xử lý hàng · ${name}` });

it("fills in the request, previews it and sends exactly what was shown", async () => {
  const order = completed();
  serve(order);
  const modal = await open(order, "Duyệt trả hàng");
  expect(quantityOf(modal, "Rau cải").value).toBe("1");
  expect(within(modal).getByText("Khách báo 1 / 2")).toBeTruthy();
  const tick = await within(modal).findByRole("checkbox", { name: coinsTick });
  expect(calls("/return/preview")[0]).toEqual({
    lines: [
      { line_id: rau.id, quantity: 1 },
      { line_id: dau.id, quantity: 1 },
    ],
  });
  expect(within(modal).getByText("Hoàn xu cho khách")).toBeTruthy();
  expect(within(modal).getByText("115.000 xu")).toBeTruthy();
  // Every amount is in xu, like the total.
  expect(within(modal).getByText("25.000 xu")).toBeTruthy();
  expect(within(modal).getByText("90.000 xu")).toBeTruthy();
  fireEvent.click(tick);
  expect(approveButton(modal).disabled).toBe(true);
  selectOption(await goodsOf(modal, "Rau cải"), "discard");
  expect(approveButton(modal).disabled).toBe(true);
  selectOption(await goodsOf(modal, "Dầu ăn"), "restock");
  fireEvent.click(within(modal).getByRole("checkbox", { name: coinsTick }));
  fireEvent.click(approveButton(modal));
  await waitFor(() => expect(calls("/return/approve")).toHaveLength(1));
  expect(calls("/return/approve")[0]).toEqual({
    idempotency_key: "00000000-0000-4000-8000-000000000001",
    lines: [
      { line_id: rau.id, quantity: 1, disposition: "discard" },
      { line_id: dau.id, quantity: 1, disposition: "restock" },
    ],
    expected_refund_vnd: "115000",
  });
});

it("takes the tick back when the products change, until the new amount is known", async () => {
  const order = completed();
  serve(order);
  const modal = await open(order, "Duyệt trả hàng");
  await within(modal).findByRole("checkbox", { name: coinsTick });
  selectOption(await goodsOf(modal, "Rau cải"), "discard");
  selectOption(await goodsOf(modal, "Dầu ăn"), "discard");
  fireEvent.click(within(modal).getByRole("checkbox", { name: coinsTick }));
  expect(approveButton(modal).disabled).toBe(false);
  fireEvent.change(quantityOf(modal, "Rau cải"), { target: { value: "2" } });
  expect(approveButton(modal).disabled).toBe(true);
  expect(within(modal).queryByText("115.000 xu")).toBeNull();
  const next = await within(modal).findByRole<HTMLInputElement>("checkbox", {
    name: "Hoàn 140.000 xu vào tài khoản khách. Không thể hoàn tác.",
  });
  expect(next.checked).toBe(false);
  fireEvent.click(within(modal).getByRole("checkbox", { name: "Rau cải" }));
  await within(modal).findByRole("checkbox", {
    name: "Hoàn 90.000 xu vào tài khoản khách. Không thể hoàn tác.",
  });
  fireEvent.click(within(modal).getByRole("checkbox", { name: "Dầu ăn" }));
  expect(within(modal).getByText("Chọn món trả và số lượng.")).toBeTruthy();
  expect(approveButton(modal).disabled).toBe(true);
});

it("lets goods of a closed batch only be written off", async () => {
  const order = completed();
  serve(order, {
    preview: (body) => {
      const data = corePreview(body);
      return {
        ...data,
        lines: data.lines.map((line) => ({
          ...line,
          can_restock: false,
          blocked_reason: "expired",
        })),
      };
    },
  });
  const modal = await open(order, "Duyệt trả hàng");
  fireEvent.click(await within(modal).findByRole("checkbox", { name: coinsTick }));
  expect(within(modal).getAllByText("Lô đã hết hạn, chỉ xuất hủy.")).toHaveLength(2);
  fireEvent.click(approveButton(modal));
  await waitFor(() => expect(calls("/return/approve")).toHaveLength(1));
  expect(
    calls("/return/approve")[0].lines.map((line: { disposition: string }) => line.disposition),
  ).toEqual(["discard", "discard"]);
});

it("takes the tick back when a batch closes while the dialog is open", async () => {
  const order = completed();
  let closed = false;
  serve(order, {
    preview: (body) => {
      const data = corePreview(body);
      const lines = data.lines.map((line) => ({
        ...line,
        can_restock: !closed,
        blocked_reason: closed ? ("cancelled" as const) : null,
      }));
      return { ...data, lines };
    },
  });
  const modal = await open(order, "Duyệt trả hàng");
  await within(modal).findByRole("checkbox", { name: coinsTick });
  selectOption(await goodsOf(modal, "Rau cải"), "restock");
  selectOption(await goodsOf(modal, "Dầu ăn"), "restock");
  fireEvent.click(within(modal).getByRole("checkbox", { name: coinsTick }));
  const readAgain = async () => {
    const before = calls("/return/preview").length;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(calls("/return/preview").length).toBeGreaterThan(before));
  };
  await readAgain();
  expect(approveButton(modal).disabled).toBe(false);
  closed = true;
  await readAgain();
  expect(await within(modal).findAllByText("Lô đã hủy, chỉ xuất hủy.")).toHaveLength(2);
  expect(approveButton(modal).disabled).toBe(true);
  fireEvent.click(within(modal).getByRole("checkbox", { name: coinsTick }));
  expect(approveButton(modal).disabled).toBe(false);
});

it("asks for a reason and a paid-by-hand tick when a guest has no account", async () => {
  const order = completed({
    allowed_actions: ["approve_return"],
    return_request: null,
    lines: [dau],
  });
  serve(order, { preview: (body) => corePreview(body, { refund_method: "manual" }) });
  const modal = await open(order, "Trả hàng");
  const tick = await within(modal).findByRole("checkbox", {
    name: /^Tôi đã trả 90\.000\s₫ cho Nguyễn An\. Không thể hoàn tác\.$/u,
  });
  expect(within(modal).getByText("Trả tiền ngoài cho khách")).toBeTruthy();
  selectOption(await goodsOf(modal, "Dầu ăn"), "restock");
  fireEvent.click(tick);
  expect(approveButton(modal, "Trả hàng").disabled).toBe(true);
  fireEvent.change(within(modal).getByRole("textbox", { name: "Lý do trả hàng" }), {
    target: { value: "Khách gọi báo" },
  });
  fireEvent.click(approveButton(modal, "Trả hàng"));
  await waitFor(() => expect(calls("/return/approve")).toHaveLength(1));
  expect(calls("/return/approve")[0]).toMatchObject({
    reason: "Khách gọi báo",
    refund_confirmed: true,
    expected_refund_vnd: "90000",
  });
});

it("records a return for an account that sent no request, starting with nothing picked", async () => {
  const order = completed({ allowed_actions: ["approve_return"], return_request: null });
  serve(order);
  const modal = await open(order, "Trả hàng");
  // Nobody asked, so nothing on the page speaks of approving a request.
  expect(within(modal).getByRole("heading", { name: "Trả hàng" })).toBeTruthy();
  expect(approveButton(modal, "Trả hàng")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Duyệt|Yêu cầu trả hàng/u);
  expect(within(modal).getByText("Đã mua 2")).toBeTruthy();
  expect(within(modal).queryByRole("textbox", { name: /Nhận lại/u })).toBeNull();
  expect(calls("/return/preview")).toHaveLength(0);
  fireEvent.click(within(modal).getByRole("checkbox", { name: "Rau cải" }));
  expect(quantityOf(modal, "Rau cải").value).toBe("2");
  expect(within(modal).getByRole("textbox", { name: "Lý do trả hàng" })).toBeTruthy();
});

it("names a finished return after who started it", () => {
  const { unmount } = showPanel(partlyReturned());
  expect(screen.getByText("Yêu cầu trả hàng")).toBeTruthy();
  unmount();
  const order = partlyReturned();
  order.return_request!.lines = [asked(rau.id, 0, [1, "25000"])];
  showPanel(order);
  expect(screen.getByText("Trả hàng")).toBeTruthy();
  expect(screen.queryByText("Yêu cầu trả hàng")).toBeNull();
});

it("does not ask which way goods go when the order took no stock, nor claims a refund of 0", async () => {
  const order = completed({
    return_request: { ...completed().return_request!, lines: [asked(dau.id, 1)] },
  });
  serve(order, {
    preview: (body) =>
      corePreview(body, {
        refund_vnd: "0",
        lines: corePreview(body).lines.map((line) => ({
          ...line,
          refund_vnd: "0",
          takes_stock: false,
          can_restock: false,
        })),
      }),
  });
  const modal = await open(order, "Duyệt trả hàng");
  fireEvent.click(
    await within(modal).findByRole("checkbox", {
      name: "Nhận lại hàng, không hoàn tiền. Không thể hoàn tác.",
    }),
  );
  expect(within(modal).queryByRole("combobox")).toBeNull();
  fireEvent.click(approveButton(modal));
  await waitFor(() => expect(calls("/return/approve")).toHaveLength(1));
  expect(calls("/return/approve")[0].lines).toEqual([{ line_id: dau.id, quantity: 1 }]);
});

it("cannot approve while the preview fails, and reads it again on request", async () => {
  const order = completed();
  let fail = true;
  serve(order, {
    preview: (body) => {
      if (fail) throw Object.assign(new Error("server_error"), { status: 500 });
      return corePreview(body);
    },
  });
  const modal = await open(order, "Duyệt trả hàng");
  const retry = await within(modal).findByRole("button", { name: "Thử lại" });
  expect(approveButton(modal).disabled).toBe(true);
  fail = false;
  fireEvent.click(retry);
  await within(modal).findByRole("checkbox", { name: coinsTick });
});

it("resends the same products and amount under the same key after a lost answer", async () => {
  const order = completed();
  let lost = true;
  serve(order, {
    approve: () => {
      if (lost) throw new TypeError("Failed to fetch");
      return partlyReturned();
    },
  });
  const modal = await open(order, "Duyệt trả hàng");
  await within(modal).findByRole("checkbox", { name: coinsTick });
  selectOption(await goodsOf(modal, "Rau cải"), "discard");
  selectOption(await goodsOf(modal, "Dầu ăn"), "restock");
  fireEvent.click(within(modal).getByRole("checkbox", { name: coinsTick }));
  fireEvent.click(approveButton(modal));
  await waitFor(() => expect(calls("/return/approve")).toHaveLength(1));
  await waitFor(() => expect(within(modal).getByRole("alert")).toBeTruthy());
  // What was sent stays on screen as it was ticked.
  expect(within(modal).getByRole<HTMLInputElement>("checkbox", { name: coinsTick }).checked).toBe(
    true,
  );
  fireEvent.click(within(modal).getByRole("button", { name: "Đóng" }));
  fireEvent.click(await screen.findByRole("button", { name: "Duyệt trả hàng" }));
  const again = screen.getByRole("dialog");
  expect(quantityOf(again, "Rau cải").value).toBe("1");
  expect(quantityOf(again, "Rau cải").disabled).toBe(true);
  expect(within(again).getByText("115.000 xu")).toBeTruthy();
  lost = false;
  fireEvent.click(approveButton(again));
  await waitFor(() => expect(calls("/return/approve")).toHaveLength(2));
  const [first, second] = calls("/return/approve");
  expect(second).toEqual(first);
});

it("starts over with a new key after Core refused an amount that had changed", async () => {
  let keys = 0;
  vi.stubGlobal("crypto", { randomUUID: () => `00000000-0000-4000-8000-00000000000${++keys}` });
  const order = completed();
  let changed = false;
  serve(order, {
    preview: (body) => corePreview(body, changed ? { refund_vnd: "110000" } : {}),
    approve: () => {
      if (changed) return partlyReturned("110000");
      changed = true;
      throw Object.assign(new Error("store_return_refund_changed"), { status: 409 });
    },
  });
  const choose = async (modal: HTMLElement, tick: string) => {
    await within(modal).findByRole("checkbox", { name: tick });
    selectOption(await goodsOf(modal, "Rau cải"), "discard");
    selectOption(await goodsOf(modal, "Dầu ăn"), "restock");
    fireEvent.click(within(modal).getByRole("checkbox", { name: tick }));
    fireEvent.click(approveButton(modal));
  };
  const modal = await open(order, "Duyệt trả hàng");
  await choose(modal, coinsTick);
  fireEvent.click(await within(modal).findByRole("button", { name: "Tải trạng thái mới" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Duyệt trả hàng" }).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Duyệt trả hàng" }));
  await choose(
    screen.getByRole("dialog"),
    "Hoàn 110.000 xu vào tài khoản khách. Không thể hoàn tác.",
  );
  await waitFor(() => expect(calls("/return/approve")).toHaveLength(2));
  const [first, second] = calls("/return/approve");
  expect(second.expected_refund_vnd).toBe("110000");
  expect(second.idempotency_key).not.toBe(first.idempotency_key);
});

it("shows what a partial return took back and gave", async () => {
  serve(partlyReturned());
  show(partlyReturned());
  expect(
    await screen.findByText("Đã trả một phần", { selector: ".mantine-Badge-label" }),
  ).toBeTruthy();
  const panel = screen.getByRole("note");
  expect(panelRow(panel, "Rau cải")).toEqual(["Nhận lại 1 · 25.000 xu", "Khách báo 1 / 2"]);
  expect(panelRow(panel, "Hoàn xu cho khách")).toEqual(["115.000 xu"]);
  expect(screen.getByText("Trả hàng lúc")).toBeTruthy();
});

it("says a refund given by hand was not coins", async () => {
  serve(partlyReturned("0"));
  show(partlyReturned("0"));
  const panel = await screen.findByRole("note");
  expect(panelRow(panel, "Trả tiền ngoài cho khách")[0]).toMatch(/^115\.000\s?₫$|^115\.000đ$/u);
  expect(panelRow(panel, "Rau cải")[0]).not.toMatch(/xu/u);
});

it("shows when and why a return was asked for, above its products", () => {
  const request = completed().return_request!;
  showPanel(completed());
  const panel = screen.getByRole("note");
  expect([...panel.querySelectorAll("dt")].map((term) => term.textContent)).toEqual([
    "Gửi lúc",
    "Lý do trả hàng",
    "Rau cải",
    "Dầu ăn",
  ]);
  expect(panel.querySelector("time")?.getAttribute("datetime")).toBe(request.created_at);
  expect(panelRow(panel, "Lý do trả hàng")).toEqual(["Rau bị dập"]);
  expect(panelRow(panel, "Rau cải")).toEqual(["Khách báo 1 / 2"]);
});

it("names a product that was asked for but not taken back", () => {
  const order = partlyReturned();
  order.return_request!.lines = [asked(rau.id, 1, [1, "25000"]), asked(dau.id, 1, [0, "0"])];
  showPanel(order);
  expect(panelRow(screen.getByRole("note"), "Dầu ăn")).toEqual([
    "Không nhận trả",
    "Khách báo 1 / 1",
  ]);
});

it("says no time of sending for a return nobody asked for", () => {
  const order = partlyReturned();
  order.return_request!.lines = [asked(rau.id, 0, [1, "25000"])];
  showPanel(order);
  const panel = screen.getByRole("note");
  expect(within(panel).queryByText("Gửi lúc")).toBeNull();
  expect(panelRow(panel, "Rau cải")).toEqual(["Nhận lại 1 · 25.000 xu"]);
});

it("shows why a return was declined", () => {
  const order = completed();
  Object.assign(order.return_request!, { status: "rejected", rejection_reason: "Quá hạn" });
  showPanel(order);
  expect(panelRow(screen.getByRole("note"), "Lý do từ chối")).toEqual(["Quá hạn"]);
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

it("lets the BFF forward only the return preview, its decisions and the returned filter", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  for (const decision of ["preview", "approve", "reject"])
    expect(isAllowedBackendRequest("POST", ["admin", "store-orders", id, "return", decision])).toBe(
      true,
    );
  expect(isAllowedBackendRequest("POST", ["admin", "store-orders", id, "return", "undo"])).toBe(
    false,
  );
});
