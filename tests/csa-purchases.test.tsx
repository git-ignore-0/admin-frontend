import { observeDashboardChanges } from "./dashboard-events";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { NextRouter } from "next/router";
import { selectOption } from "./select-option";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AdminBreadcrumbProvider,
  useAdminBreadcrumbs,
} from "@/components/admin-breadcrumb-context";
import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { CSAPurchaseRequestDetail } from "@/components/csa-purchase-request-detail";
import { CSAPurchaseRequestList } from "@/components/csa-purchase-request-list";
import { MembershipPaymentSettingsForm } from "@/components/membership-payment-settings-form";
import { ToastProvider } from "@/components/toast-provider";
import { api, apiEnvelope } from "@/lib/client-api";
import type { CSAPurchaseRequest, MembershipPaymentSettings, PaginationMeta } from "@/lib/types";
import { deferred } from "./deferred";

const navigation = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn() }));

vi.mock("@/lib/client-api", () => ({ api: vi.fn(), apiEnvelope: vi.fn() }));
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore } = await import("react");
  const subscribe = (notify: () => void) => {
    window.addEventListener("popstate", notify);
    return () => window.removeEventListener("popstate", notify);
  };
  return {
    useRouter: () => ({ push: navigation.push, refresh: vi.fn() }),
    usePathname: () => "/csa-purchase-requests",
    useSearchParams: () => {
      const search = useSyncExternalStore(subscribe, () => window.location.search);
      return useMemo(() => new URLSearchParams(search), [search]);
    },
  };
});

beforeEach(() => {
  window.history.replaceState(null, "", "/csa-purchase-requests");
  navigation.prefetch.mockResolvedValue(undefined);
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((data, unused, url) => {
    replaceState(data, unused, url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const purchaser = {
  id: "58cbea40-4749-4400-9fa3-188de573abaf",
  name: "Original buyer",
  email: null,
};
const membershipId = "87703641-2dce-4cac-8fc4-91e55f03e95f";
const approvedMembershipPath = `admin/memberships/${membershipId}?locale=vi`;
function approvedMembership(start_date: string): never {
  return {
    id: membershipId,
    user_id: purchaser.id,
    user: { ...purchaser, phone: null },
    start_date,
  } as never;
}
const request: CSAPurchaseRequest = {
  id: "24803641-2dce-4cac-8fc4-91e55f03e95f",
  request_code: "CSA-20260910-ABC",
  status: "payment_confirmed",
  user: purchaser,
  membership_id: null,
  name: "Nguyễn Văn An",
  phone: "+84901234567",
  province_code: "66",
  ward_code: "22015",
  address: "Số 12, ngõ 5",
  package_snapshot: { id: "package-id", name: "Gói rau mùa" },
  price_option_snapshot: { id: "option-id", name: "3 tháng", duration_months: 3 },
  amount: "1200000",
  currency: "VND",
  transfer_content: "CSAABC123",
  bank_bin: "970436",
  bank_name: "Vietcombank",
  account_number: "123456789",
  account_name: "NFV",
  payment_config_version: 2,
  expires_at: "2026-09-17T01:00:00Z",
  expired_at: null,
  expired_reason: null,
  payment_confirmed_at: "2026-09-10T02:00:00Z",
  approved_at: null,
  rejected_at: null,
  approved_by: null,
  rejected_by: null,
  rejection_reason: "",
  refund_status: "not_applicable",
  refund_marked_at: null,
  refund_marked_by: null,
  refund_note: null,
  created_at: "2026-09-10T01:00:00Z",
  updated_at: "2026-09-10T02:00:00Z",
};

const installmentRequest: CSAPurchaseRequest = {
  ...request,
  status: "approved",
  membership_id: "87703641-2dce-4cac-8fc4-91e55f03e95f",
  payment_plan: {
    id: "plan-id",
    name: "Trả góp 3 lần",
    payment_type: "installment",
    total_amount: "1200000",
    installment_count: 3,
    initial_payment_amount: "400000",
    installments: [
      { sequence: 1, amount: "400000", cycle_count: 1 },
      { sequence: 2, amount: "400000", cycle_count: 1 },
      { sequence: 3, amount: "400000", cycle_count: 1 },
    ],
  },
  payment_summary: {
    total_amount: "1200000",
    paid_amount: "400000",
    remaining_amount: "800000",
    confirmed_installments: 1,
    installment_count: 3,
    paid_cycles: 1,
    total_cycles: 3,
  },
  payments: [
    {
      id: "payment-3",
      installment_sequence: 3,
      amount_due: "400000",
      amount_paid: null,
      cycle_count: 1,
      status: "overdue",
      due_at: "2026-12-01T18:00:00Z",
      confirmed_at: null,
      confirmed_by: null,
      rejected_at: null,
      rejection_reason: null,
      note: "",
    },
    {
      id: "payment-1",
      installment_sequence: 1,
      amount_due: "400000",
      amount_paid: "400000",
      cycle_count: 1,
      status: "confirmed",
      due_at: "2026-10-01T18:00:00Z",
      confirmed_at: "2026-10-02T01:00:00Z",
      confirmed_by: { id: "admin-id", name: "Admin A" },
      rejected_at: null,
      rejection_reason: null,
      note: "Đã đối soát",
    },
    {
      id: "payment-2",
      installment_sequence: 2,
      amount_due: "400000",
      amount_paid: null,
      cycle_count: 1,
      status: "reported",
      due_at: "2026-11-01T18:00:00Z",
      confirmed_at: null,
      confirmed_by: null,
      rejected_at: null,
      rejection_reason: null,
      note: "",
    },
  ],
};

function renderWithProviders(node: React.ReactNode, locale: "vi" | "en" = "vi") {
  return render(
    <RouterContext.Provider value={navigation as unknown as NextRouter}>
      <AdminI18nProvider initialLocale={locale}>
        <AdminQueryProvider>
          <ToastProvider>{node}</ToastProvider>
        </AdminQueryProvider>
      </AdminI18nProvider>
    </RouterContext.Provider>,
  );
}

function mockDetailApi(item = request) {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === `admin/csa-purchase-requests/${item.id}`) return item as never;
    if (path === "administrative-units/provinces")
      return [{ code: "66", name: "Đồng Tháp" }] as never;
    if (path.startsWith("administrative-units/wards"))
      return [{ code: "22015", name: "Cao Lãnh" }] as never;
    throw new Error(`unexpected:${path}`);
  });
}

describe("CSA purchase request admin", () => {
  it("shows the request code in the breadcrumb and preserves the filtered list link", async () => {
    const list = "/csa-purchase-requests";
    const detail = `${list}/${request.id}`;
    const search = "?search=Lan&status=payment_confirmed&page=2";
    window.history.replaceState(null, "", detail + search);
    mockDetailApi();

    function BreadcrumbTrail() {
      const [parent, current] = useAdminBreadcrumbs([{ label: "Purchase list", href: list }]);
      return (
        <nav aria-label="Breadcrumb">
          <a href={parent.href}>{parent.label}</a>
          <span aria-current="page">{current?.label}</span>
        </nav>
      );
    }

    renderWithProviders(
      <AdminBreadcrumbProvider pathname={detail} search={search}>
        <BreadcrumbTrail />
        <CSAPurchaseRequestDetail requestId={request.id} backHref={list + search} />
      </AdminBreadcrumbProvider>,
    );
    const breadcrumb = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
    expect(breadcrumb.getByRole("link", { name: "Yêu cầu mua CSA" })).toHaveAttribute(
      "href",
      list + search,
    );
    expect(await breadcrumb.findByText(request.request_code)).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("shows full payment without adding a list column or installment actions", async () => {
    const fullRequest: CSAPurchaseRequest = {
      ...request,
      price_option_snapshot: { ...request.price_option_snapshot, name: "3 months" },
      payment_plan: {
        id: "full-plan",
        name: "Trả thẳng",
        payment_type: "full",
        total_amount: "1200000",
        installment_count: 1,
        initial_payment_amount: "1200000",
        installments: [{ sequence: 1, amount: "1200000", cycle_count: 3 }],
      },
      payment_summary: null,
      payments: [],
    };
    vi.mocked(apiEnvelope).mockResolvedValueOnce({
      data: [fullRequest],
      meta: { page: 1, page_size: 30, total: 1 },
    });
    const list = renderWithProviders(<CSAPurchaseRequestList />);
    expect(await screen.findByText("Trả thẳng")).toBeVisible();
    expect(screen.getByText("3 tháng")).toBeVisible();
    expect(screen.queryByText("3 months")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Phương thức thanh toán" })).toBeNull();
    list.unmount();
    mockDetailApi(fullRequest);
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    expect(await screen.findByText("Trả thẳng")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Các khoản thanh toán" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Xác nhận thanh toán" })).toBeNull();
  });

  it("shows a single reported payment without repeated totals or progress counters", async () => {
    const payment = installmentRequest.payments!.find((row) => row.status === "reported")!;
    mockDetailApi({
      ...request,
      status: "approved",
      membership_id: membershipId,
      amount: "1000000",
      payments: [{ ...payment, installment_sequence: 1, amount_due: "1000000", due_at: null }],
      payment_summary: {
        total_amount: "1000000",
        paid_amount: "0",
        remaining_amount: "1000000",
        confirmed_installments: 0,
        installment_count: 1,
        paid_cycles: 0,
        total_cycles: 1,
      },
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);

    const heading = await screen.findByRole("heading", { name: "Các khoản thanh toán" });
    const schedule = within(heading.closest("section")!);
    expect(schedule.getByRole("heading", { name: /1\.000\.000/ })).toBeVisible();
    expect(schedule.getAllByText(/1\.000\.000/)).toHaveLength(1);
    expect(schedule.getByText("Đã báo thanh toán")).toBeVisible();
    expect(schedule.getByText("Số kỳ nhận hàng theo khoản này · 1")).toBeVisible();
    expect(schedule.queryByText("Lần thanh toán 1")).not.toBeInTheDocument();
    expect(schedule.queryByText("0/1")).not.toBeInTheDocument();
    expect(schedule.getByRole("button", { name: "Xác nhận thanh toán" })).toBeVisible();
  });

  it("shows reported installments first with their actions, states and history", async () => {
    mockDetailApi(installmentRequest);
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    expect(await screen.findByText("Các khoản thanh toán")).toBeVisible();
    expect(screen.getByText("Trả góp 3 lần")).toBeVisible();
    expect(screen.getByText(/Đã trả · 400\.000/)).toBeVisible();
    expect(screen.getByText(/Còn lại · 800\.000/)).toBeVisible();
    expect(screen.queryByText("1/3")).not.toBeInTheDocument();
    const schedule = screen.getByRole("list", { name: "Các khoản thanh toán" });
    const rows = within(schedule).getAllByRole("listitem");
    expect(rows.map((row) => within(row).getByRole("heading").textContent)).toEqual([
      "Lần thanh toán 2",
      "Lần thanh toán 1",
      "Lần thanh toán 3",
    ]);
    expect(rows[0]).toHaveTextContent("Đã báo thanh toán");
    expect(rows[0]).toHaveTextContent("02/11/2026 01:00");
    expect(within(rows[0]).getAllByRole("button")).toHaveLength(2);
    expect(rows[1]).toHaveTextContent("Đã xác nhận");
    expect(rows[1]).toHaveTextContent("Admin A");
    expect(rows[1]).toHaveTextContent("Đã đối soát");
    expect(within(rows[1]).queryByRole("button")).toBeNull();
    expect(rows[2]).toHaveTextContent("Quá hạn");
    expect(within(rows[2]).queryByRole("button")).toBeNull();
    const transfer = screen.getByRole("heading", { name: "Thông tin chuyển khoản" });
    expect(
      transfer.compareDocumentPosition(schedule) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("confirms a reported payment once and uses the returned detail", async () => {
    const confirmed: CSAPurchaseRequest = {
      ...installmentRequest,
      payments: installmentRequest.payments?.map((entry) =>
        entry.installment_sequence === 2
          ? { ...entry, status: "confirmed" as const, amount_paid: "400000", note: "Đối soát" }
          : entry,
      ),
    };
    let resolveMutation!: (value: CSAPurchaseRequest) => void;
    const mutation = new Promise<CSAPurchaseRequest>((resolve) => {
      resolveMutation = resolve;
    });
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return installmentRequest as never;
      if (path === `admin/csa-purchase-requests/${request.id}/payments/2/confirm`)
        return mutation as never;
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    const confirm = await screen.findByRole("button", { name: "Xác nhận thanh toán" });
    const scheduleHeading = screen.getByRole("heading", { name: "Các khoản thanh toán" });
    const transferHeading = screen.getByRole("heading", { name: "Thông tin chuyển khoản" });
    confirm.focus();
    fireEvent.click(confirm);
    const dialog = screen.getByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "Xác nhận thanh toán" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Số tiền thực nhận"), {
      target: { value: "399999" },
    });
    expect(submit).toBeDisabled();
    const amount = within(dialog).getByLabelText<HTMLInputElement>("Số tiền thực nhận");
    fireEvent.focus(amount);
    fireEvent.change(amount, { target: { value: "400000" } });
    fireEvent.change(amount, { target: { value: "400000a" } });
    expect(amount).toHaveValue("400000");
    expect(amount).toBeInvalid();
    expect(submit).toBeDisabled();
    amount.select();
    fireEvent.paste(amount, { clipboardData: { getData: () => "390.000" } });
    expect(amount).toHaveValue("390000");
    expect(submit).toBeDisabled();
    fireEvent.blur(amount);
    expect(amount).toHaveValue("390.000");
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => String(path).endsWith("/payments/2/confirm")),
    ).toHaveLength(0);
    fireEvent.focus(amount);
    amount.select();
    fireEvent.paste(amount, { clipboardData: { getData: () => "400,000" } });
    expect(amount).toHaveValue("400000");
    expect(amount).not.toBeInvalid();
    fireEvent.blur(amount);
    expect(amount).toHaveValue("400.000");
    expect(submit).toBeEnabled();
    fireEvent.change(within(dialog).getByLabelText("Ghi chú"), { target: { value: "Đối soát" } });
    fireEvent.click(submit);
    fireEvent.click(submit);
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => String(path).endsWith("/payments/2/confirm")),
    ).toHaveLength(1);
    expect(vi.mocked(api)).toHaveBeenCalledWith(
      `admin/csa-purchase-requests/${request.id}/payments/2/confirm`,
      { method: "POST", body: JSON.stringify({ amount_paid: "400000", note: "Đối soát" }) },
    );
    expect(submit).toBeDisabled();
    await act(async () => resolveMutation(confirmed));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: "Xác nhận thanh toán" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Các khoản thanh toán" })).toBe(scheduleHeading);
    expect(
      transferHeading.compareDocumentPosition(scheduleHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await waitFor(() => expect(scheduleHeading).toHaveFocus());
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(
          ([path, init]) => path === `admin/csa-purchase-requests/${request.id}` && !init?.method,
        ).length,
    ).toBe(1);
  });

  it("requires a rejection reason and refreshes on a payment race conflict", async () => {
    let loaded = installmentRequest;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return loaded as never;
      if (path.endsWith("/payments/2/reject")) {
        loaded = {
          ...installmentRequest,
          payments: installmentRequest.payments?.map((entry) =>
            entry.installment_sequence === 2 ? { ...entry, status: "confirmed" as const } : entry,
          ),
        };
        throw Object.assign(new Error("csa_payment_state_conflict"), { status: 409 });
      }
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Từ chối khoản thanh toán" }));
    const dialog = screen.getByRole("dialog");
    const submit = within(dialog).getByRole("button", { name: "Từ chối khoản thanh toán" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Lý do từ chối"), {
      target: { value: "Sai giao dịch" },
    });
    fireEvent.click(submit);
    expect(vi.mocked(api)).toHaveBeenCalledWith(
      `admin/csa-purchase-requests/${request.id}/payments/2/reject`,
      { method: "POST", body: JSON.stringify({ rejection_reason: "Sai giao dịch" }) },
    );
    expect(await screen.findByText(/Khoản thanh toán đã thay đổi/)).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Từ chối khoản thanh toán" })).toBeNull();
  });

  it("keeps the schedule visible with a read-only retry after a refresh failure", async () => {
    let reads = 0;
    const retryResponse = deferred<CSAPurchaseRequest>();
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method) {
        if (++reads === 2) throw new Error("network_error");
        if (reads === 3) return retryResponse.promise as never;
        return installmentRequest as never;
      }
      if (path.endsWith("/payments/2/reject"))
        throw Object.assign(new Error("csa_payment_state_conflict"), { status: 409 });
      return [] as never;
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Từ chối khoản thanh toán" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Lý do từ chối"), {
      target: { value: "Sai giao dịch" },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Từ chối khoản thanh toán" }));

    const retry = await screen.findByRole("button", { name: "Thử lại" });
    expect(screen.getByRole("list", { name: "Các khoản thanh toán" })).toBeVisible();
    const reject = screen.getByRole("button", { name: "Từ chối khoản thanh toán" });
    expect(reject).toBeDisabled();
    fireEvent.click(retry);
    expect(reject).toBeDisabled();
    fireEvent.click(reject);
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => retryResponse.resolve(installmentRequest));
    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(reject).toBeEnabled();
    expect(reads).toBe(3);
    expect(vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("shows installment rejection history from the mutation response", async () => {
    const rejected: CSAPurchaseRequest = {
      ...installmentRequest,
      payments: installmentRequest.payments?.map((entry) =>
        entry.installment_sequence === 2
          ? {
              ...entry,
              status: "rejected" as const,
              rejection_reason: "Sai mã",
              rejected_at: "2026-11-03T01:00:00Z",
            }
          : entry,
      ),
    };
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return installmentRequest as never;
      if (path.endsWith("/payments/2/reject")) return rejected as never;
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Từ chối khoản thanh toán" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Từ chối khoản thanh toán" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Lý do từ chối"), {
      target: { value: "Sai mã" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Từ chối khoản thanh toán" }));
    expect(await screen.findByText(/Lý do từ chối: Sai mã/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Từ chối khoản thanh toán" })).toBeNull();
    expect(vi.mocked(api)).toHaveBeenCalledWith(
      `admin/csa-purchase-requests/${request.id}/payments/2/reject`,
      { method: "POST", body: JSON.stringify({ rejection_reason: "Sai mã" }) },
    );
    expect(
      vi
        .mocked(api)
        .mock.calls.filter(([path]) => path === `admin/csa-purchase-requests/${request.id}`),
    ).toHaveLength(1);
  });

  it.each([
    ["reject", "Từ chối", "Xác nhận từ chối", "Lý do từ chối"],
    [
      "mark-refunded",
      "Đánh dấu đã hoàn tiền",
      "Xác nhận đánh dấu đã hoàn tiền",
      "Ghi chú hoàn tiền",
    ],
    ["payments/2/reject", "Từ chối khoản thanh toán", "Từ chối khoản thanh toán", "Lý do từ chối"],
    ["payments/2/confirm", "Xác nhận thanh toán", "Xác nhận thanh toán", "Số tiền thực nhận"],
  ])(
    "requires readback after losing the response for %s",
    async (endpoint, label, confirmLabel, inputLabel) => {
      const changedDashboard = observeDashboardChanges();
      const initial: CSAPurchaseRequest = endpoint.startsWith("payments/")
        ? installmentRequest
        : endpoint === "mark-refunded"
          ? { ...request, status: "rejected", refund_status: "pending" }
          : request;
      const readback = deferred<CSAPurchaseRequest>();
      let reads = 0;
      const path = `admin/csa-purchase-requests/${request.id}`;
      vi.mocked(api).mockImplementation(async (url) => {
        if (url === path) {
          if (++reads === 1) return initial as never;
          if (reads === 2 && endpoint === "reject") throw new Error("network_error");
          return readback.promise as never;
        }
        if (url === `${path}/${endpoint}`)
          throw Object.assign(new Error("upstream_timeout"), { status: 504 });
        return [] as never;
      });
      renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
      const trigger = await screen.findByRole("button", { name: label });
      fireEvent.click(trigger);
      const dialog = within(screen.getByRole("dialog"));
      fireEvent.change(dialog.getByLabelText(inputLabel), {
        target: { value: endpoint.endsWith("/confirm") ? "400000" : "Đối soát lần một" },
      });
      fireEvent.click(dialog.getByRole("button", { name: confirmLabel }));
      const check = await screen.findByRole("button", { name: "Đọc lại yêu cầu" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(trigger).toBeDisabled();
      fireEvent.click(check);
      expect(trigger).toBeDisabled();
      if (endpoint === "reject") {
        expect(await screen.findByText(/Không thể kết nối/)).toBeVisible();
        expect(trigger).toBeDisabled();
        fireEvent.click(screen.getByRole("button", { name: "Đọc lại yêu cầu" }));
      }
      if (endpoint === "payments/2/confirm") {
        await act(async () =>
          readback.resolve({
            ...initial,
            payments: initial.payments?.map((payment) =>
              payment.installment_sequence === 2
                ? { ...payment, status: "confirmed", amount_paid: "400000" }
                : payment,
            ),
          }),
        );
        await waitFor(() => expect(screen.queryByRole("button", { name: label })).toBeNull());
        expect(screen.queryByText("Đã xác nhận khoản thanh toán.")).toBeNull();
      } else {
        await act(async () => readback.resolve(initial));
        await waitFor(() => expect(screen.getByRole("button", { name: label })).toBeEnabled());
      }
      expect(
        vi.mocked(api).mock.calls.filter(([url]) => url === `${path}/${endpoint}`),
      ).toHaveLength(1);
      expect(changedDashboard).toHaveBeenCalledTimes(endpoint === "payments/2/confirm" ? 1 : 0);
    },
  );

  it("shows the reason Core retained when a payment rejection was already recorded", async () => {
    const rejected: CSAPurchaseRequest = {
      ...installmentRequest,
      payments: installmentRequest.payments?.map((entry) =>
        entry.installment_sequence === 2
          ? { ...entry, status: "rejected" as const, rejection_reason: "Lý do đã ghi nhận" }
          : entry,
      ),
    };
    vi.mocked(api).mockImplementation(async (path) => {
      if (path.endsWith("/payments/2/reject")) return rejected as never;
      if (path === `admin/csa-purchase-requests/${request.id}`) return installmentRequest as never;
      return [] as never;
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Từ chối khoản thanh toán" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Lý do từ chối"), { target: { value: "Lý do mới" } });
    fireEvent.click(dialog.getByRole("button", { name: "Từ chối khoản thanh toán" }));
    expect(await screen.findByText(/Lý do từ chối: Lý do đã ghi nhận/)).toBeVisible();
    expect(screen.getByText(/Dữ liệu Core trả về khác nội dung vừa gửi/)).toBeVisible();
    expect(screen.queryByText("Đã từ chối khoản thanh toán.")).toBeNull();
  });

  it("keeps a reported payment visible and localizes backend amount errors", async () => {
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return installmentRequest as never;
      if (path.endsWith("/payments/2/confirm"))
        throw Object.assign(new Error("csa_payment_amount_mismatch"), { status: 400 });
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận thanh toán" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Số tiền thực nhận"), {
      target: { value: "400000" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Xác nhận thanh toán" }));
    expect(
      await within(dialog).findByText("Số tiền thực nhận phải bằng số tiền phải trả."),
    ).toBeVisible();
    expect(within(dialog).getByLabelText("Số tiền thực nhận")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByText("Đã báo thanh toán")).toBeVisible();
    expect(screen.queryByText("csa_payment_amount_mismatch")).toBeNull();
  });

  it.each(["payment_confirmed", "expired", "rejected"] as const)(
    "shows %s payment allocations without installment actions",
    async (status) => {
      mockDetailApi({ ...installmentRequest, status, membership_id: null });
      renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
      expect(await screen.findByText("Các khoản thanh toán")).toBeVisible();
      expect(screen.getAllByText("Số kỳ nhận hàng theo khoản này · 1")).toHaveLength(3);
      expect(screen.queryByText(/Xác nhận khoản này sẽ mở/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Xác nhận thanh toán" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Từ chối khoản thanh toán" })).toBeNull();
    },
  );

  it("uses English installment copy without leaking sensitive API fields", async () => {
    mockDetailApi({
      ...installmentRequest,
      guest_confirmation_token: "secret" as never,
      storage_key: "private/contract.pdf" as never,
    } as CSAPurchaseRequest);
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />, "en");
    expect(await screen.findByText("Payments")).toBeVisible();
    expect(screen.getByText("Installments (3)")).toBeVisible();
    expect(screen.getByText("Payment reported")).toBeVisible();
    expect(screen.queryByText("secret")).toBeNull();
    expect(screen.queryByText("private/contract.pdf")).toBeNull();
  });

  it("renders loading, empty and permission error states", async () => {
    vi.mocked(apiEnvelope).mockResolvedValueOnce({
      data: [],
      meta: { page: 1, page_size: 30, total: 0 },
    });
    const first = renderWithProviders(<CSAPurchaseRequestList />);
    expect(screen.getByText("Đang tải yêu cầu mua CSA…")).toBeInTheDocument();
    expect(await screen.findByText("Không tìm thấy yêu cầu mua CSA.")).toBeInTheDocument();
    first.unmount();

    vi.mocked(apiEnvelope).mockRejectedValueOnce(new Error("forbidden"));
    renderWithProviders(<CSAPurchaseRequestList />);
    expect(
      await screen.findByText("Tài khoản không có quyền thực hiện thao tác này."),
    ).toBeInTheDocument();
  });

  it("renders a native detail link and opens it from the row", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [request],
      meta: { page: 1, page_size: 30, total: 31 } satisfies PaginationMeta,
    });
    renderWithProviders(<CSAPurchaseRequestList />);

    const link = await screen.findByRole("link", {
      name: `${request.request_code}: ${request.name}`,
    });
    expect(link.tagName).toBe("A");
    expect(link).toHaveAttribute("href", `/csa-purchase-requests/${request.id}`);
    expect(screen.getByText("0901234567")).toBeVisible();
    expect(screen.queryByRole("columnheader", { name: "Số tiền" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Thao tác" })).not.toBeInTheDocument();
    expect(screen.queryByText("1.200.000 ₫")).not.toBeInTheDocument();

    const row = link.closest("tr")!;
    fireEvent.click(row);
    expect(navigation.push.mock.lastCall?.[0]).toBe(`/csa-purchase-requests/${request.id}`);
  });

  it("clears only the draft without navigating or reloading purchase requests", async () => {
    window.history.replaceState(null, "", "/csa-purchase-requests?search=Lan&page=2");
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [request],
      meta: { page: 2, page_size: 30, total: 31 },
    });
    renderWithProviders(<CSAPurchaseRequestList />);
    await screen.findByText(request.request_code);
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    const filters = within(screen.getByRole("dialog"));
    selectOption(filters.getByRole("textbox", { name: "Trạng thái" }), "approved");
    fireEvent.click(filters.getByRole("button", { name: "Xóa bộ lọc" }));
    expect(window.location.search).toBe("?search=Lan&page=2");
    expect(apiEnvelope).toHaveBeenCalledTimes(1);
    expect(filters.getByRole("button", { name: "Áp dụng" })).toBeDisabled();
  });

  it("hides purchase requests from the previous filter until matching results arrive", async () => {
    const meta = { page: 1, page_size: 30, total: 1 };
    let finish!: (result: { data: CSAPurchaseRequest[]; meta: PaginationMeta }) => void;
    const filtered = new Promise<{ data: CSAPurchaseRequest[]; meta: PaginationMeta }>(
      (resolve) => {
        finish = resolve;
      },
    );
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce({ data: [request], meta })
      .mockReturnValueOnce(filtered);
    renderWithProviders(<CSAPurchaseRequestList />, "en");

    const name = `${request.request_code}: ${request.name}`;
    await screen.findByRole("link", { name });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const filters = within(screen.getByRole("dialog"));
    selectOption(filters.getByRole("textbox", { name: "Status" }), "approved");
    fireEvent.click(filters.getByRole("button", { name: "Apply" }));

    expect(window.location.search).toBe("?status=approved");
    expect(screen.queryByRole("link", { name })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading CSA purchase requests");
    finish({ data: [{ ...request, name: "Approved buyer", status: "approved" }], meta });
    expect(
      await screen.findByRole("link", { name: `${request.request_code}: Approved buyer` }),
    ).toBeVisible();
  });

  it("refreshes the request list without losing the URL filters", async () => {
    window.history.replaceState(null, "", "/csa-purchase-requests?search=ABC&status=approved");
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [request],
      meta: { page: 1, page_size: 30, total: 1 },
    });
    renderWithProviders(<CSAPurchaseRequestList />, "en");

    const link = await screen.findByRole("link", {
      name: `${request.request_code}: ${request.name}`,
    });
    expect(link).toHaveAttribute(
      "href",
      `/csa-purchase-requests/${request.id}?search=ABC&status=approved`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh CSA purchase requests" }));
    await waitFor(() => expect(apiEnvelope).toHaveBeenCalledTimes(2));
    expect(vi.mocked(apiEnvelope).mock.lastCall?.[0]).toContain("search=ABC&status=approved");
  });

  it("keeps the loaded request page on a recoverable refresh error and clears it after access loss", async () => {
    let rejectRefresh!: (cause: Error) => void;
    const refreshResponse = new Promise<never>((_, reject) => {
      rejectRefresh = reject;
    });
    vi.mocked(apiEnvelope)
      .mockResolvedValueOnce({ data: [request], meta: { page: 1, page_size: 30, total: 31 } })
      .mockReturnValueOnce(refreshResponse)
      .mockRejectedValueOnce(Object.assign(new Error("forbidden"), { status: 403 }));
    renderWithProviders(<CSAPurchaseRequestList />, "en");

    const link = await screen.findByRole("link", {
      name: `${request.request_code}: ${request.name}`,
    });
    const list = link.closest("[data-list-paper]") as HTMLElement;
    const refresh = screen.getByRole("button", { name: "Refresh CSA purchase requests" });
    fireEvent.click(refresh);
    expect(refresh).toHaveAttribute("aria-busy", "true");
    expect(link).toBeVisible();
    expect(within(list).queryByRole("status")).not.toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Next" })).toBeDisabled();

    await act(async () => rejectRefresh(new Error("network_error")));
    const alert = await within(list).findByRole("alert");
    expect(list).toContainElement(link);
    expect(within(list).getByText("31 results")).toBeVisible();
    expect(refresh).toBeEnabled();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    await waitFor(() => expect(link).not.toBeInTheDocument());
    expect(within(list).queryByText("31 results")).not.toBeInTheDocument();
    expect(within(list).getByRole("alert")).toBeVisible();
    expect(apiEnvelope).toHaveBeenCalledTimes(3);
  });

  it("retains a semantic heading and groups the available detail actions", async () => {
    mockDetailApi();
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);

    await screen.findByRole("heading", { level: 1, name: request.request_code });
    expect(screen.queryByRole("link", { name: "Yêu cầu mua CSA" })).not.toBeInTheDocument();
    const approve = screen.getByRole("button", { name: "Duyệt" });
    const reject = screen.getByRole("button", { name: "Từ chối" });
    const actions = screen.getByRole("group", { name: "Thao tác" });
    const review = screen
      .getByRole("heading", { name: "Thông tin chuyển khoản" })
      .closest("section");
    expect(review).toContainElement(actions);
    expect(review).not.toHaveTextContent(request.request_code);
    expect(actions).toContainElement(approve);
    expect(actions).toContainElement(reject);
    expect(screen.getByText("10/09/2026 08:00")).toBeInTheDocument();
    expect(screen.queryByText(request.created_at)).not.toBeInTheDocument();
  });

  it.each(["pending", "payment_confirmed", "approved", "rejected", "expired"] as const)(
    "shows all transfer information for %s requests without a toggle",
    async (status) => {
      mockDetailApi({ ...request, status });
      renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);

      const heading = await screen.findByRole("heading", { name: "Thông tin chuyển khoản" });
      const transfer = within(heading.parentElement!);
      expect(transfer.getByText(`${request.bank_name} (${request.bank_bin})`)).toBeVisible();
      expect(transfer.getByText(request.account_number)).toBeVisible();
      expect(transfer.getByText(request.account_name)).toBeVisible();
      expect(transfer.getByText(request.transfer_content)).toBeVisible();
      expect(transfer.queryByText("Phiên bản cấu hình thanh toán")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Thông tin chuyển khoản" })).toBeNull();
    },
  );

  it.each([
    ["400000", "400.000"],
    [null, "—"],
  ] as const)(
    "uses the initial payment from Core for reconciliation when the value is %s",
    async (initialAmount, expected) => {
      mockDetailApi({ ...request, initial_payment_amount: initialAmount });
      renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);

      const heading = await screen.findByRole("heading", { name: "Thông tin chuyển khoản" });
      const transfer = within(heading.parentElement!);
      expect(transfer.getByText("Số tiền cần đối soát").nextElementSibling).toHaveTextContent(
        expected,
      );
      expect(transfer.getByText("Số tiền").nextElementSibling).toHaveTextContent("1.200.000");
    },
  );

  it("validates dd/mm/yyyy approval dates and submits an ISO date", async () => {
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === approvedMembershipPath) return approvedMembership("2099-12-01");
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return request as never;
      if (path.endsWith("/approve"))
        return { ...request, status: "approved", membership_id: membershipId } as never;
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);

    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    const dialog = screen.getByRole("dialog");
    const input = within(dialog).getByLabelText("Ngày bắt đầu");
    const confirm = within(dialog).getByRole("button", { name: "Xác nhận duyệt" });
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("inputmode", "numeric");
    expect(input).toHaveAttribute("placeholder", "dd/mm/yyyy");
    const pickerButton = within(dialog).getByRole("button", {
      name: "Mở lịch chọn ngày bắt đầu",
    });
    expect(pickerButton).toBeEnabled();
    fireEvent.change(input, { target: { value: "29112099" } });
    fireEvent.click(pickerButton);
    fireEvent.click(screen.getByRole("button", { name: "30 November 2099" }));
    expect(input).toHaveValue("30/11/2099");

    fireEvent.change(input, { target: { value: "31022099" } });
    expect(input).toHaveValue("31/02/2099");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(
      within(dialog).getByText("Ngày bắt đầu phải đúng định dạng dd/mm/yyyy và là ngày hợp lệ."),
    ).toHaveClass("field-error");
    expect(confirm).toBeDisabled();

    fireEvent.change(input, { target: { value: "01012020" } });
    expect(within(dialog).getByText(/ngày hợp lệ tiếp theo/i)).toHaveClass("field-error");
    expect(confirm).toBeDisabled();

    fireEvent.change(input, { target: { value: "01122099" } });
    expect(input).toHaveValue("01/12/2099");
    expect(input).toHaveAttribute("aria-invalid", "false");
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `admin/csa-purchase-requests/${request.id}/approve`,
        expect.objectContaining({ body: JSON.stringify({ start_date: "2099-12-01" }) }),
      ),
    );
  });

  it("applies search, status and pagination", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [request],
      meta: { page: 1, page_size: 30, total: 31 } satisfies PaginationMeta,
    });
    renderWithProviders(<CSAPurchaseRequestList />);
    await screen.findByText(request.request_code);

    fireEvent.change(
      screen.getByRole("searchbox", { name: "Tìm theo mã yêu cầu, tên hoặc số điện thoại" }),
      {
        target: { value: "ABC" },
      },
    );
    fireEvent.submit(screen.getByRole("button", { name: "Tìm kiếm" }).closest("form")!);
    await waitFor(() =>
      expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("search=ABC"),
    );
    const filter = screen.getByRole("button", { name: "Bộ lọc" });
    await waitFor(() => expect(filter).toBeEnabled());
    fireEvent.click(filter);
    selectOption(
      within(screen.getByRole("dialog")).getByRole("textbox", { name: "Trạng thái" }),
      "approved",
    );
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() =>
      expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("status=approved"),
    );
    const next = screen.getByRole("button", { name: "Sau" });
    await waitFor(() => expect(next).toBeEnabled());
    fireEvent.click(next);
    await waitFor(() => expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("page=2"));
  });

  it("renders and filters expired requests without changing row navigation", async () => {
    const expiredRequest: CSAPurchaseRequest = {
      ...request,
      status: "expired",
      expired_at: "2026-09-18T03:00:00Z",
      expired_reason: "request_expiry_elapsed",
    };
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [expiredRequest],
      meta: { page: 1, page_size: 30, total: 1 },
    });
    renderWithProviders(<CSAPurchaseRequestList />);

    const row = await screen.findByRole("link", {
      name: `${expiredRequest.request_code}: ${expiredRequest.name}`,
    });
    expect(within(row.closest("tr")!).getByText("Đã hết hạn")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    selectOption(
      within(screen.getByRole("dialog")).getByRole("textbox", { name: "Trạng thái" }),
      "expired",
    );
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() =>
      expect(vi.mocked(apiEnvelope).mock.calls.at(-1)?.[0]).toContain("status=expired"),
    );
    expect(
      await screen.findByRole("link", {
        name: `${expiredRequest.request_code}: ${expiredRequest.name}`,
      }),
    ).toHaveAttribute("href", `/csa-purchase-requests/${expiredRequest.id}?status=expired`);
  });

  it("renders immutable detail sections and hides actions for terminal requests", async () => {
    mockDetailApi({
      ...request,
      status: "approved",
      membership_id: membershipId,
      price_option_snapshot: {
        ...request.price_option_snapshot,
        name: "1 months",
        duration_months: 1,
      },
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);

    expect(await screen.findByRole("heading", { name: "Thông tin người mua" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: purchaser.name })).toHaveAttribute(
      "href",
      `/csa-customers/${purchaser.id}`,
    );
    expect(screen.queryByText(request.name)).not.toBeInTheDocument();
    expect(screen.queryByText("Người mua ban đầu")).not.toBeInTheDocument();
    const packageHeading = screen.getByRole("heading", { name: "Thông tin gói tại thời điểm mua" });
    const packageInfo = within(packageHeading.closest("section")!);
    expect(packageInfo.getByText("1 tháng")).toBeVisible();
    expect(packageInfo.getByText("Trả thẳng")).toBeVisible();
    expect(packageInfo.queryByText("1 months")).not.toBeInTheDocument();
    expect(await screen.findByText(`${request.address}, Cao Lãnh, Đồng Tháp`)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Duyệt" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Từ chối" })).not.toBeInTheDocument();
    expect(screen.queryByText(/guest_confirmation_token/i)).not.toBeInTheDocument();
  });

  it.each([
    ["pending", "pending"],
    ["payment_confirmed", "pending"],
    ["approved", "pending"],
    ["expired", "pending"],
    ["rejected", "completed"],
    ["rejected", "not_applicable"],
  ] as const)("hides the refund action for %s / %s", async (status, refundStatus) => {
    mockDetailApi({ ...request, status, refund_status: refundStatus });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    await screen.findByRole("heading", { level: 1, name: request.request_code });
    expect(screen.queryByRole("button", { name: "Đánh dấu đã hoàn tiền" })).not.toBeInTheDocument();
  });

  it("marks a pending refund once and uses the returned detail", async () => {
    const awaitingRefund: CSAPurchaseRequest = {
      ...request,
      status: "rejected",
      refund_status: "pending",
    };
    const completed: CSAPurchaseRequest = {
      ...awaitingRefund,
      refund_status: "completed",
      refund_marked_at: "2026-09-12T03:00:00Z",
      refund_marked_by: { id: "admin-id", name: "Quản trị viên" },
      refund_note: "Đã chuyển lại tiền",
    };
    let resolveMutation!: (value: CSAPurchaseRequest) => void;
    const mutation = new Promise<CSAPurchaseRequest>((resolve) => {
      resolveMutation = resolve;
    });
    let detailLoads = 0;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method) {
        detailLoads += 1;
        return (detailLoads === 1 ? awaitingRefund : completed) as never;
      }
      if (path === `admin/csa-purchase-requests/${request.id}/mark-refunded`)
        return mutation as never;
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Đánh dấu đã hoàn tiền" }));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Xác nhận đánh dấu đã hoàn tiền" }),
    ).toBeVisible();
    fireEvent.change(within(dialog).getByLabelText("Ghi chú hoàn tiền"), {
      target: { value: " Đã chuyển lại tiền " },
    });
    const confirm = within(dialog).getByRole("button", { name: "Xác nhận đánh dấu đã hoàn tiền" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `admin/csa-purchase-requests/${request.id}/mark-refunded`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ refund_note: "Đã chuyển lại tiền" }),
        }),
      ),
    );
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => path.endsWith("/mark-refunded")),
    ).toHaveLength(1);
    expect(within(dialog).getByRole("button", { name: "Đang đánh dấu hoàn tiền…" })).toBeDisabled();
    expect(within(dialog).getByLabelText("Ghi chú hoàn tiền")).toBeDisabled();

    await act(async () => resolveMutation(completed));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(detailLoads).toBe(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const refundEvent = screen.getByText("Đã hoàn tiền").closest("dd");
    expect(refundEvent).toBeVisible();
    expect(within(refundEvent!).getByText("Đã chuyển lại tiền")).toBeVisible();
    expect(within(refundEvent!).getByText(/Quản trị viên/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Đánh dấu đã hoàn tiền" })).not.toBeInTheDocument();
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => path.endsWith("/mark-refunded")),
    ).toHaveLength(1);
  });

  it("shows a localized refund error without exposing backend details", async () => {
    const awaitingRefund: CSAPurchaseRequest = {
      ...request,
      status: "rejected",
      refund_status: "pending",
    };
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return awaitingRefund as never;
      if (path.endsWith("/mark-refunded"))
        throw Object.assign(new Error("internal_refund_secret"), { status: 400 });
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Đánh dấu đã hoàn tiền" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Xác nhận đánh dấu đã hoàn tiền",
      }),
    );
    expect(
      await within(screen.getByRole("dialog")).findByText(
        "Không thể đánh dấu đã hoàn tiền. Vui lòng thử lại.",
      ),
    ).toBeVisible();
    expect(screen.queryByText("internal_refund_secret")).not.toBeInTheDocument();
  });

  it("renders expiry metadata and exposes no workflow mutation for an expired request", async () => {
    const expiredRequest: CSAPurchaseRequest = {
      ...request,
      status: "expired",
      expires_at: "2026-09-17T01:00:00Z",
      expired_at: "2026-09-18T03:00:00Z",
      expired_reason: "request_expiry_elapsed",
      payment_confirmed_at: null,
    };
    mockDetailApi(expiredRequest);
    renderWithProviders(<CSAPurchaseRequestDetail requestId={expiredRequest.id} />);

    expect(await screen.findByText("Đã hết hạn")).toBeVisible();
    expect(
      screen.getByRole("heading", { level: 1, name: expiredRequest.request_code }),
    ).toBeInTheDocument();
    expect(screen.getByText("17/09/2026 08:00")).toBeVisible();
    const expirationEvent = screen.getByText("18/09/2026 10:00").closest("dd");
    expect(expirationEvent).toBeVisible();
    expect(within(expirationEvent!).getByText("Đã quá thời hạn xử lý yêu cầu.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Duyệt" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Từ chối" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Ngày bắt đầu")).not.toBeInTheDocument();
    expect(screen.queryByText(/xử lý khác biệt thông tin khách hàng/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/hoàn tiền/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /PDF/i })).not.toBeInTheDocument();
    expect(
      vi
        .mocked(api)
        .mock.calls.some(([, init]) => init?.method === "POST" || init?.method === "PATCH"),
    ).toBe(false);
  });

  it("explains a request the customer cancelled", async () => {
    const cancelled: CSAPurchaseRequest = {
      ...request,
      status: "expired",
      expired_at: "2026-09-18T03:00:00Z",
      expired_reason: "customer_cancelled",
      payment_confirmed_at: null,
    };
    mockDetailApi(cancelled);
    renderWithProviders(<CSAPurchaseRequestDetail requestId={cancelled.id} />);

    expect(await screen.findByText("Khách hàng đã hủy yêu cầu.")).toBeVisible();
    expect(screen.queryByText("customer_cancelled")).not.toBeInTheDocument();
  });

  it("localizes an expiry race and reloads the terminal request", async () => {
    const expiredRequest: CSAPurchaseRequest = {
      ...request,
      status: "expired",
      expired_at: "2026-09-18T03:00:00Z",
      expired_reason: "request_expiry_elapsed",
    };
    let detailLoads = 0;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method) {
        detailLoads += 1;
        return (detailLoads === 1 ? request : expiredRequest) as never;
      }
      if (path.endsWith("/approve")) {
        throw Object.assign(new Error("csa_purchase_request_expired"), { status: 409 });
      }
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);

    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận duyệt" }));

    expect(
      await screen.findByText("Yêu cầu đã hết hạn. Dữ liệu mới nhất đã được tải lại."),
    ).toBeVisible();
    expect(await screen.findByText("Đã hết hạn")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(detailLoads).toBe(2);
    expect(vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("requires a rejection reason and submits it once", async () => {
    mockDetailApi();
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return request as never;
      if (path.endsWith("/reject")) return { ...request, status: "rejected" } as never;
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Từ chối" }));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Xác nhận từ chối" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Lý do từ chối"), {
      target: { value: "Sai giao dịch" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Xác nhận từ chối" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `admin/csa-purchase-requests/${request.id}/reject`,
        expect.objectContaining({ body: JSON.stringify({ rejection_reason: "Sai giao dịch" }) }),
      ),
    );
  });

  it("keeps overlap feedback and approves only the fixed purchaser using the start date", async () => {
    let approveCalls = 0;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === approvedMembershipPath) return approvedMembership("2099-12-01");
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return request as never;
      if (path.endsWith("/approve")) {
        if (++approveCalls === 1)
          throw Object.assign(new Error("membership_overlap"), { status: 409 });
        return { ...request, status: "approved", membership_id: membershipId } as never;
      }
      return [] as never;
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Ngày bắt đầu"), { target: { value: "01/12/2099" } });
    fireEvent.click(dialog.getByRole("button", { name: "Xác nhận duyệt" }));
    expect(await dialog.findByText("Ngày bắt đầu bị trùng với gói CSA hiện có.")).toBeVisible();
    expect(dialog.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Xác nhận duyệt" }));
    expect(await screen.findByRole("link", { name: purchaser.name })).toHaveAttribute(
      "href",
      `/csa-customers/${purchaser.id}`,
    );
    const posts = vi.mocked(api).mock.calls.filter(([path]) => path.endsWith("/approve"));
    expect(posts.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { start_date: "2099-12-01" },
      { start_date: "2099-12-01" },
    ]);
  });

  it.each(["response", "readback"])(
    "checks the actual approval start date through %s",
    async (outcome) => {
      const changedDashboard = observeDashboardChanges();
      let approvalSent = false;
      vi.mocked(api).mockImplementation(async (path) => {
        if (path.endsWith("/approve")) {
          approvalSent = true;
          if (outcome === "readback")
            throw Object.assign(new Error("upstream_timeout"), { status: 504 });
          return { ...request, status: "approved", membership_id: membershipId } as never;
        }
        if (path === approvedMembershipPath) return approvedMembership("2099-12-02");
        if (path === `admin/csa-purchase-requests/${request.id}`) {
          return (
            approvalSent ? { ...request, status: "approved", membership_id: membershipId } : request
          ) as never;
        }
        return [] as never;
      });
      renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
      fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
      fireEvent.change(screen.getByLabelText("Ngày bắt đầu"), { target: { value: "01/12/2099" } });
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận duyệt" }));
      expect(await screen.findByText(/được duyệt với ngày bắt đầu 02\/12\/2099/)).toBeVisible();
      expect(await screen.findByRole("link", { name: purchaser.name })).toHaveAttribute(
        "href",
        `/csa-customers/${purchaser.id}`,
      );
      expect(vi.mocked(api).mock.calls.filter(([path]) => path.endsWith("/approve"))).toHaveLength(
        1,
      );
      expect(screen.queryByText("Đã duyệt yêu cầu mua CSA.")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(changedDashboard).toHaveBeenCalledTimes(outcome === "readback" ? 1 : 0);
    },
  );

  it("keeps approval read-only when the membership verification fails after an approved response", async () => {
    let membershipReads = 0;
    let purchaseReads = 0;
    const approved = { ...request, status: "approved", membership_id: membershipId };
    vi.mocked(api).mockImplementation(async (path) => {
      if (path.endsWith("/approve")) return approved as never;
      if (path === approvedMembershipPath) {
        if (++membershipReads === 1) throw Object.assign(new Error("not_found"), { status: 404 });
        return approvedMembership("2099-12-01");
      }
      if (path === `admin/csa-purchase-requests/${request.id}`) {
        return (++purchaseReads <= 2 ? request : approved) as never;
      }
      return [] as never;
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Ngày bắt đầu"), { target: { value: "01/12/2099" } });
    const confirm = dialog.getByRole("button", { name: "Xác nhận duyệt" });
    fireEvent.click(confirm);
    expect(await dialog.findByText(/Không thể kiểm tra kết quả duyệt/)).toBeVisible();
    const check = dialog.getByRole("button", { name: "Kiểm tra kết quả duyệt" });
    fireEvent.click(check);
    await waitFor(() => expect(purchaseReads).toBe(2));
    expect(confirm).toBeDisabled();
    await waitFor(() => expect(check).toBeEnabled());
    fireEvent.click(check);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(vi.mocked(api).mock.calls.filter(([path]) => path.endsWith("/approve"))).toHaveLength(1);
  });

  it("replays only the original date when readback still shows payment confirmed", async () => {
    const sent: unknown[] = [];
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === approvedMembershipPath) return approvedMembership("2099-12-01");
      if (path.endsWith("/approve")) {
        sent.push(JSON.parse(String(init?.body)));
        if (sent.length === 1) throw Object.assign(new Error("upstream_timeout"), { status: 504 });
        return { ...request, status: "approved", membership_id: membershipId } as never;
      }
      if (path === `admin/csa-purchase-requests/${request.id}`) return request as never;
      return [] as never;
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Ngày bắt đầu"), { target: { value: "01/12/2099" } });
    fireEvent.click(dialog.getByRole("button", { name: "Xác nhận duyệt" }));

    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Xác nhận duyệt" })).toBeEnabled(),
    );
    expect(dialog.getByLabelText("Ngày bắt đầu")).toBeDisabled();
    expect(sent).toEqual([{ start_date: "2099-12-01" }]);
    fireEvent.click(dialog.getByRole("button", { name: "Xác nhận duyệt" }));
    expect(await screen.findByRole("link", { name: purchaser.name })).toBeVisible();
    expect(sent).toEqual([{ start_date: "2099-12-01" }, { start_date: "2099-12-01" }]);
  });

  it("keeps the same unresolved approval when the request URL changes UUID casing", async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path.endsWith("/approve"))
        throw Object.assign(new Error("upstream_timeout"), { status: 504 });
      if (path.toLowerCase() === `admin/csa-purchase-requests/${request.id}`)
        return request as never;
      return [] as never;
    });
    function Record({ uppercase }: { uppercase?: boolean }) {
      return (
        <CSAPurchaseRequestDetail requestId={uppercase ? request.id.toUpperCase() : request.id} />
      );
    }
    const { rerender } = render(
      <AdminI18nProvider initialLocale="vi">
        <AdminQueryProvider>
          <ToastProvider>
            <Record />
          </ToastProvider>
        </AdminQueryProvider>
      </AdminI18nProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận duyệt" }));
    await screen.findByText(/Bạn có thể xác nhận lại/);
    rerender(
      <AdminI18nProvider initialLocale="vi">
        <AdminQueryProvider>
          <ToastProvider>
            <Record uppercase />
          </ToastProvider>
        </AdminQueryProvider>
      </AdminI18nProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    expect(screen.getByLabelText("Ngày bắt đầu")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Từ chối" })).toBeNull();
  });

  it("keeps checking terminal results while blocking replay after Core rejects the original date", async () => {
    let posts = 0;
    let approved = false;
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === approvedMembershipPath) return approvedMembership("2099-12-01");
      if (path.endsWith("/approve")) {
        if (++posts === 1) throw Object.assign(new Error("upstream_timeout"), { status: 504 });
        throw Object.assign(new Error("membership_overlap"), { status: 409 });
      }
      if (path === `admin/csa-purchase-requests/${request.id}`)
        return (
          approved ? { ...request, status: "approved", membership_id: membershipId } : request
        ) as never;
      return [] as never;
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Ngày bắt đầu"), { target: { value: "01/12/2099" } });
    const confirm = dialog.getByRole("button", { name: "Xác nhận duyệt" });
    fireEvent.click(confirm);
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    expect(await dialog.findByText(/Core đã từ chối ngày/)).toBeVisible();
    const check = dialog.getByRole("button", { name: "Kiểm tra kết quả duyệt" });
    fireEvent.click(check);
    await waitFor(() => expect(check).toBeEnabled());
    expect(confirm).toBeDisabled();
    expect(posts).toBe(2);
    approved = true;
    fireEvent.click(check);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows a readback failure in the open approval dialog and revokes stale replay permission", async () => {
    let reads = 0;
    vi.mocked(api).mockImplementation(async (path) => {
      if (path.endsWith("/approve"))
        throw Object.assign(new Error("upstream_timeout"), { status: 504 });
      if (path === `admin/csa-purchase-requests/${request.id}`) {
        if (++reads === 3) throw Object.assign(new Error("upstream_unavailable"), { status: 503 });
        return request as never;
      }
      return [] as never;
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    const dialog = within(screen.getByRole("dialog"));
    const confirm = dialog.getByRole("button", { name: "Xác nhận duyệt" });
    fireEvent.click(confirm);
    expect(await dialog.findByText(/Bạn có thể xác nhận lại/)).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "Kiểm tra kết quả duyệt" }));
    expect(await dialog.findByText(/Không thể kiểm tra kết quả duyệt/)).toBeVisible();
    expect(dialog.queryByText(/Bạn có thể xác nhận lại/)).toBeNull();
    expect(confirm).toBeDisabled();
  });

  it.each([403, 404])(
    "can close the approval dialog after a %s readback and successful retry",
    async (status) => {
      let reads = 0;
      vi.mocked(api).mockImplementation(async (path) => {
        if (path.endsWith("/approve"))
          throw Object.assign(new Error("upstream_timeout"), { status: 504 });
        if (path === `admin/csa-purchase-requests/${request.id}`) {
          if (++reads === 2)
            throw Object.assign(new Error(status === 403 ? "forbidden" : "not_found"), { status });
          return request as never;
        }
        return [] as never;
      });
      renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
      fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận duyệt" }));
      fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
      fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
      const dialog = within(screen.getByRole("dialog"));
      expect(dialog.getByRole("button", { name: "Kiểm tra kết quả duyệt" })).toBeEnabled();
      fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it.each(["payment_confirmed", "approved"] as const)(
    "keeps %s historical null purchasers visible without an owner link or approval",
    async (status) => {
      mockDetailApi({
        ...request,
        status,
        user: null,
        membership_id: status === "approved" ? membershipId : null,
      });
      renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
      expect(await screen.findByText(request.name)).toBeVisible();
      expect(screen.getByRole("heading", { name: "Thông tin người mua" })).toBeVisible();
      expect(screen.queryByRole("button", { name: "Duyệt" })).toBeNull();
      expect(
        screen
          .queryAllByRole("link")
          .some((link) => link.getAttribute("href")?.startsWith("/csa-customers/")),
      ).toBe(false);
      expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    },
  );

  it.each([
    ["account_inactive", "Tài khoản này không thể được gán gói CSA."],
    [
      "membership_shipping_address_unavailable",
      "Tài khoản cần có địa chỉ giao hàng được hỗ trợ và thông tin liên hệ hợp lệ.",
    ],
  ])("localizes purchaser errors from %s", async (code, message) => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path.endsWith("/approve"))
        throw Object.assign(new Error(code), { status: code === "account_inactive" ? 403 : 400 });
      if (path === `admin/csa-purchase-requests/${request.id}`) return request as never;
      return [] as never;
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận duyệt" }));
    expect(await screen.findByText(message)).toBeVisible();
  });

  it.each([
    [
      "csa_contract_pdf_snapshot_incomplete",
      "Dữ liệu hợp đồng hoặc lịch thanh toán chưa nhất quán. Yêu cầu chưa được duyệt.",
    ],
    [
      "csa_contract_pdf_storage_error",
      "Không thể tạo hoặc lưu PDF hợp đồng Việt/Anh. Yêu cầu chưa được duyệt, vui lòng thử lại.",
    ],
    [
      "csa_contract_pdf_error",
      "Không thể tạo hoặc lưu PDF hợp đồng Việt/Anh. Yêu cầu chưa được duyệt, vui lòng thử lại.",
    ],
  ])("maps %s to actionable localized contract copy", async (code, message) => {
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === `admin/csa-purchase-requests/${request.id}` && !init?.method)
        return request as never;
      if (path.endsWith("/approve")) throw new Error(code);
      if (
        path === "administrative-units/provinces" ||
        path.startsWith("administrative-units/wards")
      )
        return [] as never;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<CSAPurchaseRequestDetail requestId={request.id} />);

    fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận duyệt" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByText(code)).not.toBeInTheDocument();
  });
});

describe("CSA bank settings", () => {
  const settings: MembershipPaymentSettings = {
    key: "default",
    direct_transfer_enabled: false,
    bank_bin: "",
    bank_name: "",
    account_number: "",
    account_name: "",
    version: 0,
    updated_at: null,
  };

  it("loads the bank directory, validates inline and saves without local storage", async () => {
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === "admin/membership-payment-settings" && !init?.method) return settings as never;
      if (path === "admin/membership-banks")
        return [{ bin: "970436", name: "Vietcombank", short_name: "VCB", code: "VCB" }] as never;
      if (path === "admin/membership-payment-settings" && init?.method === "PATCH")
        return {
          ...settings,
          bank_bin: "970436",
          bank_name: "Vietcombank",
          account_number: "123456789",
          account_name: "NFV",
          version: 1,
        } as never;
      throw new Error(`unexpected:${path}`);
    });
    const localStorageSpy = vi.spyOn(Storage.prototype, "setItem");
    renderWithProviders(<MembershipPaymentSettingsForm />);

    const save = await screen.findByRole("button", { name: "Lưu cấu hình" });
    fireEvent.click(save);
    expect(await screen.findByText("Hãy chọn ngân hàng.")).toBeInTheDocument();
    expect(screen.getByText("Số tài khoản phải gồm 6–19 chữ số.")).toBeInTheDocument();
    const bank = screen.getByRole("combobox", { name: /Ngân hàng/ });
    expect(bank).toHaveAccessibleDescription("Hãy chọn ngân hàng.");
    selectOption(bank, "970436");
    fireEvent.change(screen.getByLabelText(/Số tài khoản/), {
      target: { value: "123456789" },
    });
    fireEvent.change(screen.getByLabelText(/Tên chủ tài khoản/), {
      target: { value: "NFV" },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "admin/membership-payment-settings",
        expect.objectContaining({
          method: "PATCH",
          body: expect.stringContaining('"bank_bin":"970436"'),
        }),
      ),
    );
    expect(localStorageSpy).not.toHaveBeenCalled();
    localStorageSpy.mockRestore();
  });

  it("maps a bank directory backend error without exposing internals", async () => {
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === "admin/membership-payment-settings") return settings as never;
      throw new Error("membership_bank_directory_unavailable");
    });
    renderWithProviders(<MembershipPaymentSettingsForm />);

    expect(
      await screen.findByText("Không tải được danh sách ngân hàng. Vui lòng thử lại."),
    ).toBeInTheDocument();
    expect(screen.queryByText("membership_bank_directory_unavailable")).not.toBeInTheDocument();
  });

  it("maps backend bank validation back to inline fields", async () => {
    const invalidSettings = Object.assign(new Error("invalid_membership_payment_settings"), {
      status: 400,
      payload: {
        errors: [
          {
            code: "invalid_membership_payment_settings",
            fields: { bank_name: ["Bank name does not match the selected BIN."] },
          },
        ],
      },
    });
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path === "admin/membership-payment-settings" && !init?.method)
        return { ...settings, bank_bin: "970436", bank_name: "Vietcombank" } as never;
      if (path === "admin/membership-banks")
        return [{ bin: "970436", name: "Vietcombank", short_name: "VCB", code: "VCB" }] as never;
      if (path === "admin/membership-payment-settings" && init?.method === "PATCH")
        throw invalidSettings;
      throw new Error(`unexpected:${path}`);
    });
    renderWithProviders(<MembershipPaymentSettingsForm />);

    fireEvent.change(await screen.findByLabelText(/Số tài khoản/), {
      target: { value: "123456789" },
    });
    fireEvent.change(screen.getByLabelText(/Tên chủ tài khoản/), {
      target: { value: "NFV" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu cấu hình" }));

    expect(
      await screen.findByText("Ngân hàng không hợp lệ hoặc không còn được VietQR hỗ trợ."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Bank name does not match/)).not.toBeInTheDocument();
  });
});
