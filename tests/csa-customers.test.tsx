import { observeDashboardChanges } from "./dashboard-events";
import { focusManager, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DirectDetailPage from "@/app/(admin)/csa-customers/[id]/page";
import DrawerDetailPage from "@/app/(admin)/csa-customers/@detail/(.)[id]/page";
import AssignMembershipPage from "@/app/(admin)/memberships/assign/page";
import { CSACustomerDetail } from "@/components/csa-customer-detail";
import { CSACustomerList } from "@/components/csa-customer-list";
import {
  AdminBreadcrumbProvider,
  useAdminBreadcrumbs,
} from "@/components/admin-breadcrumb-context";
import { AdminHeaderContent } from "@/components/admin-header";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { MembershipAssignmentForm } from "@/components/membership-assignment-form";
import { ToastProvider } from "@/components/toast-provider";
import { api, apiEnvelope } from "@/lib/client-api";
import type {
  AdminMembership,
  AdminUserDetail,
  MembershipPackage,
  PaginationMeta,
  UserShippingAddress,
} from "@/lib/types";
import { deferred } from "./deferred";
import { selectOption } from "./select-option";

const navigation = vi.hoisted(() => ({ replace: vi.fn(), back: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/client-api", () => ({ api: vi.fn(), apiEnvelope: vi.fn() }));
vi.mock("@/lib/admin-locale", () => ({ getAdminLocale: async () => "en" }));
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore } = await import("react");
  const subscribe = (notify: () => void) => {
    window.addEventListener("popstate", notify);
    return () => window.removeEventListener("popstate", notify);
  };
  return {
    useRouter: () => ({ ...navigation, refresh: vi.fn() }),
    usePathname: () => useSyncExternalStore(subscribe, () => window.location.pathname),
    useSearchParams: () => {
      const search = useSyncExternalStore(subscribe, () => window.location.search);
      return useMemo(() => new URLSearchParams(search), [search]);
    },
  };
});

const meta: PaginationMeta = { page: 1, page_size: 30, total: 1 };
const userId = "24803641-2dce-4cac-8fc4-91e55f03e95f";
const owner = { id: userId, name: "Lan Nguyen", phone: "+84912345678", email: null };
const shippingAddress: UserShippingAddress = {
  id: "a9319b81-4cef-4bc8-abdf-b3ee499375a7",
  recipient_name: owner.name,
  phone_number: owner.phone,
  province_code: "79",
  ward_code: "001",
  address: "50 New Street",
  created_at: "2026-09-01T00:00:00Z",
  updated_at: "2026-09-01T00:00:00Z",
  is_supported: true,
  shipping_fee_vnd: "30000",
};
const membership: AdminMembership = {
  id: "87703641-2dce-4cac-8fc4-91e55f03e95f",
  user_id: userId,
  user: owner,
  status: "frozen",
  package_id: "package",
  price_option_id: "option",
  package_name: "CSA garden package",
  package_description: "",
  duration_months: 3,
  price_option: { duration_months: 3, monthly_price_vnd: "500000", total_price_vnd: "1500000" },
  monthly_price_vnd: "500000",
  total_price_vnd: "1500000",
  quota_policy: "expire",
  start_date: "2098-10-01",
  end_date: "2099-01-01",
  activated_at: "2098-10-01T00:00:00Z",
  farmbrite_order_reference: "FB-100",
};
const summary = {
  membership_id: membership.id,
  package_name: membership.package_name,
  duration_months: 3,
  status: membership.status,
  start_date: membership.start_date,
  end_date: membership.end_date,
  last_receipt_date: "2098-12-31",
};
const customer: AdminUserDetail = {
  ...owner,
  status: "active",
  email_verified: false,
  login_phone_number: owner.phone,
  address: "Historical address",
  province_code: "",
  ward_code: "",
  date_joined: "2026-09-01T00:00:00Z",
  points_balance: 0,
  store_order_count: 0,
  has_csa_membership: true,
  csa_summary: summary,
  account_actions: [],
  can_edit_shipping_address: true,
  shipping_address: shippingAddress,
  referral_code: "sample-code",
  source: "organic",
  referrer: null,
  invited_count: 0,
  note: "Private CSA note",
  sales_rep: "CSA sales owner",
  customer_support: "CSA support owner",
};
const packageRecord: MembershipPackage = {
  id: "available-package",
  name: "Available package",
  description: "",
  translations: [],
  items: [],
  is_active: true,
  created_at: "",
  updated_at: "",
  price_options: [
    {
      id: "available-price",
      duration_months: 3,
      monthly_price_vnd: "500000",
      total_price_vnd: "1500000",
      is_active: true,
      sort_order: 0,
      created_at: "",
      updated_at: "",
    },
  ],
};
const packageApi = vi.fn<typeof apiEnvelope>();
const packageDetail = vi.fn<(id: string) => Promise<MembershipPackage>>();
const envelope = vi.mocked(apiEnvelope);
let detail: AdminUserDetail;
let groupRows: Record<"ongoing" | "history", AdminMembership[]>;
let suggestedDate: string;

beforeEach(() => {
  window.history.replaceState(null, "", "/csa-customers");
  const replaceState = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((data, unused, url) => {
    replaceState(data, unused, url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  detail = customer;
  groupRows = { ongoing: [], history: [] };
  suggestedDate = "2099-04-01";
  packageApi.mockReset();
  packageApi.mockResolvedValue({ data: [packageRecord], meta });
  packageDetail.mockReset();
  packageDetail.mockImplementation(async (id) => {
    const catalog = await packageApi.mock.results.at(-1)?.value;
    const item = (catalog?.data as MembershipPackage[] | undefined)?.find((row) => row.id === id);
    if (!item) throw new Error(`Unexpected package detail ${id}`);
    return item;
  });
  envelope.mockImplementation(async (path, init) => {
    if (path.startsWith("admin/membership-packages?")) return packageApi(path, init) as never;
    if (path.startsWith("admin/membership-packages/"))
      return { data: await packageDetail(path.split("/").at(-1)!) } as never;
    if (path.startsWith("admin/users/")) return { data: detail } as never;
    if (path.startsWith("admin/users?") && path.includes("include_csa=true")) {
      const params = new URLSearchParams(path.split("?")[1]);
      return { data: [customer], meta: { ...meta, page: Number(params.get("page")) } } as never;
    }
    if (path.startsWith("admin/memberships?")) {
      const params = new URLSearchParams(path.split("?")[1]);
      const rows = params.get("group") === "history" ? groupRows.history : groupRows.ongoing;
      return {
        data: rows,
        meta: {
          ...meta,
          total: rows.length,
          page: Number(params.get("page")),
          next_available_start_date: suggestedDate,
        },
      } as never;
    }
    throw new Error(`Unexpected GET ${path}`);
  });
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === "administrative-units/provinces")
      return [{ code: "79", name: "Ho Chi Minh City" }] as never;
    if (path === "administrative-units/wards?province=79")
      return [{ code: "001", name: "Ben Nghe Ward" }] as never;
    throw new Error(`Unexpected request ${path}`);
  });
});

afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function providers(child: React.ReactNode, initialLocale: "en" | "vi" = "en") {
  return render(
    <AdminI18nProvider initialLocale={initialLocale}>
      <ToastProvider>
        <AdminQueryProvider>{child}</AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>,
  );
}

function AssignmentBreadcrumbs() {
  return <AdminHeaderContent items={useAdminBreadcrumbs([])} />;
}

describe("User-backed CSA operations", () => {
  it.each(["frozen", "scheduled", "ended", "revoked"] as const)(
    "loads the representative %s through one paginated Users query and keeps the detail context",
    async (status) => {
      window.history.replaceState(
        null,
        "",
        `/csa-customers?search=Lan&membership_status=${status}&page=2`,
      );
      envelope.mockResolvedValue({
        data: [{ ...customer, status: "suspended", csa_summary: { ...summary, status } }],
        meta: { ...meta, page: 2, total: 31 },
      });
      providers(<CSACustomerList />);
      const link = await screen.findByRole("link", { name: /Lan Nguyen/ });
      expect(link).toHaveAttribute(
        "href",
        `/csa-customers/${userId}?search=Lan&membership_status=${status}&page=2`,
      );
      expect(screen.getByText(summary.package_name)).toBeVisible();
      expect(screen.getByText("31/12/2098")).toBeVisible();
      expect(screen.queryByRole("columnheader", { name: /website account/i })).toBeNull();
      expect(envelope).toHaveBeenCalledOnce();
      const query = new URLSearchParams(envelope.mock.calls[0][0].split("?")[1]);
      expect(Object.fromEntries(query)).toEqual({
        page: "2",
        search: "Lan",
        has_csa_membership: "true",
        include_csa: "true",
        locale: "en",
        csa_status: status,
      });
      expect(screen.getByRole("button", { name: "Assign CSA package" })).toHaveAttribute(
        "aria-haspopup",
        "dialog",
      );
    },
  );

  it("keeps the applied search when adding and clearing a CSA status filter", async () => {
    window.history.replaceState(null, "", "/csa-customers?search=Lan&page=2");
    envelope.mockImplementation(async (path) => {
      const params = new URLSearchParams(path.split("?")[1]);
      return {
        data: [customer],
        meta: { ...meta, page: Number(params.get("page")), total: 31 },
      } as never;
    });
    providers(<CSACustomerList />);
    await screen.findByRole("link", { name: /Lan Nguyen/ });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    const filter = within(screen.getByRole("dialog", { name: "Filter" }));
    selectOption(filter.getByRole("textbox", { name: "CSA package status" }), "frozen");
    fireEvent.click(filter.getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(window.location.search).toBe("?search=Lan&membership_status=frozen"),
    );
    await screen.findByRole("link", { name: /Lan Nguyen/ });
    fireEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Filter (1)" })).getByRole("button", {
        name: "Clear filters",
      }),
    );
    await waitFor(() => expect(window.location.search).toBe("?search=Lan"));
    expect(screen.getByRole("searchbox")).toHaveValue("Lan");
    await waitFor(() =>
      expect(envelope.mock.calls.map(([path]) => path)).toEqual([
        "admin/users?page=2&search=Lan&has_csa_membership=true&include_csa=true&locale=en",
        "admin/users?page=1&search=Lan&has_csa_membership=true&include_csa=true&locale=en&csa_status=frozen",
        "admin/users?page=1&search=Lan&has_csa_membership=true&include_csa=true&locale=en",
      ]),
    );
  });

  it("opens assignment on an eligible result click after the exact User read", async () => {
    const context = "search=Lan&membership_status=frozen&page=2";
    window.history.replaceState(null, "", `/csa-customers?${context}`);
    const candidate = {
      ...customer,
      has_csa_membership: false,
      csa_summary: null,
      shipping_address: null,
    };
    const verification = deferred<{ data: AdminUserDetail }>();
    const read = envelope.getMockImplementation()!;
    envelope.mockImplementation(async (path, init) => {
      if (path === `admin/users/${userId}?locale=en`) return verification.promise as never;
      if (path.includes("include_csa=true"))
        return { data: [customer], meta: { ...meta, page: 2, total: 31 } } as never;
      if (path.includes("has_csa_membership=false")) {
        const params = new URLSearchParams(path.split("?")[1]);
        const page = Number(params.get("page"));
        return {
          data: page === 1 ? [{ ...candidate, name: "First result" }] : [candidate],
          meta: { ...meta, page, total: 31 },
        } as never;
      }
      return read(path, init);
    });
    providers(<CSACustomerList />);
    await screen.findByRole("link", { name: /Lan Nguyen/ });
    const opener = screen.getByRole("button", { name: "Assign CSA package" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = within(await screen.findByRole("dialog", { name: "Select account" }));
    expect(window.location.pathname + window.location.search).toBe(`/csa-customers?${context}`);
    expect(dialog.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(envelope).toHaveBeenCalledTimes(1);
    const input = dialog.getByRole("combobox", { name: "Search users" });
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(dialog.queryByRole("listbox")).toBeNull();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "0912" } });
    expect(await dialog.findByRole("option", { name: /First result/ })).toBeVisible();
    fireEvent.blur(input, { relatedTarget: dialog.getByRole("button", { name: "Close" }) });
    expect(dialog.getByRole("listbox")).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "Next" }));
    const option = await dialog.findByRole("option", { name: /Lan Nguyen/ });
    fireEvent.click(option);
    fireEvent.click(option);
    await waitFor(() =>
      expect(envelope).toHaveBeenCalledWith(`admin/users/${userId}?locale=en`, expect.anything()),
    );
    expect(navigation.push).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("readonly");
    expect(dialog.queryByRole("button", { name: "Change user" })).toBeNull();
    expect(envelope.mock.calls.filter(([path]) => path.startsWith("admin/users/"))).toHaveLength(1);

    await act(async () => verification.resolve({ data: candidate }));
    await waitFor(() =>
      expect(navigation.push).toHaveBeenCalledExactlyOnceWith(
        `/memberships/assign?${context}&userId=${userId}&first=1`,
      ),
    );
    const pickerReads = envelope.mock.calls.filter(([path]) =>
      path.includes("has_csa_membership=false"),
    );
    expect(pickerReads).toHaveLength(2);
    for (const [path] of pickerReads)
      expect(path).toContain("status=active&has_csa_membership=false");
    expect(api).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Select account" })).toBeNull(),
    );
    expect(window.location.pathname + window.location.search).toBe(`/csa-customers?${context}`);
  });

  it.each([
    ["membership history", customer, /already has CSA membership history/],
    [
      "suspension",
      { ...customer, status: "suspended", has_csa_membership: false, csa_summary: null },
      /unavailable for CSA assignment/,
    ],
  ] as const)(
    "stays in the dialog if the exact User read now shows %s",
    async (_reason, latest, message) => {
      const read = envelope.getMockImplementation()!;
      const candidate = { ...customer, has_csa_membership: false, csa_summary: null };
      envelope.mockImplementation(async (path, init) => {
        if (path.includes("has_csa_membership=false")) return { data: [candidate], meta } as never;
        if (path === `admin/users/${userId}?locale=en`) return { data: latest } as never;
        return read(path, init);
      });
      providers(<CSACustomerList />);
      fireEvent.click(screen.getByRole("button", { name: "Assign CSA package" }));
      const dialog = within(await screen.findByRole("dialog", { name: "Select account" }));
      const input = dialog.getByRole("combobox", { name: "Search users" });
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: "Lan" } });
      fireEvent.click(await dialog.findByRole("option", { name: /Lan Nguyen/ }));
      expect(await dialog.findByText(message)).toBeVisible();
      expect(input).toHaveValue("Lan");
      expect(dialog.getByRole("option", { name: /Lan Nguyen/ })).toBeVisible();
      expect(dialog.queryByRole("button", { name: "Change user" })).toBeNull();
      expect(navigation.push).not.toHaveBeenCalled();
    },
  );

  it("cancels account verification when the picker closes", async () => {
    const candidate = { ...customer, has_csa_membership: false, csa_summary: null };
    const verification = deferred<{ data: AdminUserDetail }>();
    const read = envelope.getMockImplementation()!;
    envelope.mockImplementation(async (path, init) => {
      if (path.includes("has_csa_membership=false")) return { data: [candidate], meta } as never;
      if (path === `admin/users/${userId}?locale=en`) return verification.promise as never;
      return read(path, init);
    });
    providers(<CSACustomerList />);
    const opener = screen.getByRole("button", { name: "Assign CSA package" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = within(await screen.findByRole("dialog", { name: "Select account" }));
    fireEvent.change(dialog.getByRole("combobox", { name: "Search users" }), {
      target: { value: "Lan" },
    });
    fireEvent.click(await dialog.findByRole("option", { name: /Lan Nguyen/ }));
    await waitFor(() =>
      expect(envelope).toHaveBeenCalledWith(`admin/users/${userId}?locale=en`, expect.anything()),
    );
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Select account" })).toBeNull(),
    );
    await act(async () => verification.resolve({ data: candidate }));
    expect(navigation.push).not.toHaveBeenCalled();
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("does not expose a stale picker row after a forbidden response and can retry", async () => {
    const candidate = { ...customer, has_csa_membership: false, csa_summary: null };
    const read = envelope.getMockImplementation()!;
    let forbidden = true;
    envelope.mockImplementation(async (path, init) => {
      if (!path.includes("has_csa_membership=false")) return read(path, init);
      if (forbidden) {
        forbidden = false;
        throw Object.assign(new Error("forbidden"), { status: 403 });
      }
      return { data: [candidate], meta } as never;
    });
    providers(<CSACustomerList />);
    await screen.findByRole("link", { name: /Lan Nguyen/ });
    fireEvent.click(screen.getByRole("button", { name: "Assign CSA package" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Select account" }));
    const input = dialog.getByRole("combobox", { name: "Search users" });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Lan" } });
    const retry = await dialog.findByRole("button", { name: "Try again" });
    expect(dialog.queryByRole("option", { name: /Lan Nguyen/ })).toBeNull();
    expect(navigation.push).not.toHaveBeenCalled();
    fireEvent.click(retry);
    expect(await dialog.findByRole("option", { name: /Lan Nguyen/ })).toBeVisible();
  });

  it.each([
    {
      first: true,
      title: "Assign CSA package",
      parent: null,
      parentPath: null,
    },
    {
      first: false,
      title: "Assign another CSA package",
      parent: customer.name,
      parentPath: `/csa-customers/${userId}`,
    },
  ])(
    "keeps the return links in the breadcrumb on $title",
    async ({ first, title, parent, parentPath }) => {
      const context = "search=Lan&membership_status=frozen&page=2";
      const pathname = "/memberships/assign";
      const search = `${context}&userId=${userId}${first ? "&first=1" : ""}`;
      window.history.replaceState(null, "", `${pathname}?${search}`);
      if (first) detail = { ...customer, has_csa_membership: false, csa_summary: null };
      packageApi.mockResolvedValue({ data: [], meta: { ...meta, total: 0 } });
      const page = await AssignMembershipPage({
        searchParams: Promise.resolve(Object.fromEntries(new URLSearchParams(search))),
      });
      providers(
        <AdminBreadcrumbProvider pathname={pathname} search={search}>
          <AssignmentBreadcrumbs />
          {page}
        </AdminBreadcrumbProvider>,
      );
      const breadcrumb = within(screen.getByRole("navigation", { name: "Breadcrumbs" }));
      expect(breadcrumb.getByRole("link", { name: "CSA customers" })).toHaveAttribute(
        "href",
        `/csa-customers?${context}`,
      );
      if (parent) {
        const back = await breadcrumb.findByRole("link", { name: parent });
        expect(back).toHaveAttribute("href", `${parentPath}?${context}`);
        expect(screen.getAllByRole("link", { name: parent })).toEqual([back]);
      } else {
        expect(breadcrumb.getAllByRole("link")).toHaveLength(1);
      }
      expect(breadcrumb.getByText(title)).toHaveAttribute("aria-current", "page");
      expect(screen.queryByRole("link", { name: /Back to/ })).toBeNull();
      expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
      expect(await screen.findByText("There are no active CSA packages.")).toBeVisible();
    },
  );

  it("keeps the first-assignment intent when a selected User now has history", async () => {
    providers(
      await AssignMembershipPage({
        searchParams: Promise.resolve({ userId, first: "1", search: "Lan", page: "2" }),
      }),
    );
    expect(await screen.findByText(/already has CSA membership history/)).toBeVisible();
    expect(screen.getByRole("link", { name: /View/ })).toHaveAttribute(
      "href",
      `/csa-customers/${userId}?search=Lan&page=2`,
    );
    expect(packageApi).not.toHaveBeenCalled();
    expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("loads ongoing first, expands history lazily, and keeps the same CSA backlink context", async () => {
    window.history.replaceState(null, "", `/csa-customers/${userId}?search=Lan&page=2`);
    groupRows.ongoing = [membership];
    groupRows.history = [
      {
        ...membership,
        id: "a9319b81-4cef-4bc8-abdf-b3ee499375a7",
        package_name: "Expired package",
        status: "ended",
      },
    ];
    providers(await DirectDetailPage({ params: Promise.resolve({ id: userId }) }));
    const ongoingCard = await screen.findByRole("link", { name: /^CSA garden package/ });
    expect(ongoingCard).toHaveAttribute("href", `/memberships/${membership.id}?search=Lan&page=2`);
    expect(within(ongoingCard).getByText("01/10/2098")).toBeVisible();
    expect(envelope.mock.calls.some(([path]) => path.includes("group=history"))).toBe(false);
    expect(screen.queryByText("Expired package")).toBeNull();
    expect(screen.getByText(customer.note)).toBeVisible();
    expect(screen.getByText(customer.sales_rep)).toBeVisible();
    expect(screen.getByText(customer.customer_support)).toBeVisible();
    expect(screen.queryByText(customer.address)).toBeNull();
    expect(screen.queryByRole("link", { name: /User details/i })).toBeNull();
    const history = screen.getByRole("button", { name: "Membership history" });
    fireEvent.click(history);
    const historyCard = await screen.findByRole("link", { name: /^Expired package/ });
    expect(historyCard).toHaveAttribute(
      "href",
      "/memberships/a9319b81-4cef-4bc8-abdf-b3ee499375a7?search=Lan&page=2",
    );
    expect(within(historyCard).getByText("01/10/2098")).toBeVisible();
    expect(screen.queryByRole("link", { name: "View details" })).toBeNull();
    expect(
      envelope.mock.calls.some(([path]) =>
        path.includes(`user_id=${userId}&locale=en&page=1&group=history`),
      ),
    ).toBe(true);
    expect(screen.getByRole("link", { name: "Assign another CSA package" })).toHaveAttribute(
      "href",
      `/memberships/assign?search=Lan&page=2&userId=${userId}`,
    );
  });

  it("uses localized geography and falls back to the stored codes", async () => {
    const fallback = { ...shippingAddress, ward_code: "002" };
    detail = { ...customer, shipping_address: fallback };
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === "administrative-units/provinces")
        return [{ code: "79", name: "Thành phố Hồ Chí Minh" }] as never;
      return [] as never;
    });
    providers(<CSACustomerDetail userId={userId} />, "vi");
    expect(await screen.findByText("002, Thành phố Hồ Chí Minh")).toBeVisible();
    expect(api).toHaveBeenCalledWith(
      "administrative-units/provinces",
      expect.objectContaining({ headers: { "Accept-Language": "vi" } }),
    );
    expect(api).toHaveBeenCalledWith(
      "administrative-units/wards?province=79",
      expect.objectContaining({ headers: { "Accept-Language": "vi" } }),
    );
  });

  it("opens the intercepted Foundation drawer and closes it through history", async () => {
    providers(await DrawerDetailPage({ params: Promise.resolve({ id: userId }) }));
    const drawer = await screen.findByRole("dialog", { name: "Lan Nguyen" });
    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(navigation.back).toHaveBeenCalledOnce();
  });

  it("restores list focus if a refresh removes the row that opened the detail", async () => {
    const listHref = "/csa-customers?search=Lan";
    window.history.replaceState(null, "", listHref);
    const refresh = deferred<{ data: AdminUserDetail[]; meta: PaginationMeta }>();
    envelope.mockResolvedValueOnce({ data: [customer], meta }).mockReturnValueOnce(refresh.promise);
    providers(<CSACustomerList />);
    const opener = await screen.findByRole("link", { name: "View details: Lan Nguyen" });
    act(() => {
      window.history.replaceState(null, "", `/csa-customers/${userId}?search=Lan`);
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(envelope).toHaveBeenCalledTimes(2));
    act(() => window.history.replaceState(null, "", listHref));
    await waitFor(() => expect(opener).toHaveFocus());

    await act(async () => refresh.resolve({ data: [], meta: { ...meta, total: 0 } }));
    expect(await screen.findByText("No matching CSA customers.")).toBeVisible();
    expect(document.activeElement).toContainElement(
      screen.getByRole("button", { name: "Assign CSA package" }),
    );
  });

  it("keeps the open history and exact account on a recoverable refresh error", async () => {
    groupRows.ongoing = [membership];
    groupRows.history = [
      { ...membership, id: shippingAddress.id, status: "ended", package_name: "Earlier season" },
    ];
    providers(<CSACustomerDetail userId={userId} />);
    expect(await screen.findByText(membership.package_name)).toBeVisible();
    const history = screen.getByRole("button", { name: "Membership history" });
    fireEvent.click(history);
    await waitFor(() => expect(screen.getByText("Earlier season")).toBeVisible());

    const read = envelope.getMockImplementation()!;
    envelope.mockImplementation(async (path, init) => {
      if (path.startsWith(`admin/users/${userId}?`) || path.includes("group=history")) {
        throw Object.assign(new Error("upstream_unavailable"), { status: 503 });
      }
      return read(path, init);
    });
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(2),
    );
    expect(screen.getByText(customer.note)).toBeVisible();
    expect(screen.getByText("Earlier season")).toBeVisible();
    expect(history).toHaveAttribute("aria-expanded", "true");
  });

  it("clears the mounted CSA record when a group loses read permission", async () => {
    groupRows.ongoing = [membership];
    providers(<CSACustomerDetail userId={userId} />);
    expect(await screen.findByText(membership.package_name)).toBeVisible();
    const history = screen.getByRole("button", { name: "Membership history" });
    const read = envelope.getMockImplementation()!;
    envelope.mockImplementation(async (path, init) => {
      if (path.includes("group=history"))
        throw Object.assign(new Error("forbidden"), { status: 403 });
      return read(path, init);
    });
    fireEvent.click(history);
    await waitFor(() => expect(screen.queryByText(customer.note)).toBeNull());
    expect(screen.queryByText(membership.package_name)).toBeNull();
    expect(screen.queryByRole("link", { name: "Assign another CSA package" })).toBeNull();
  });

  it("rejects a direct CSA detail for a User with no membership history", async () => {
    detail = { ...customer, has_csa_membership: false, csa_summary: null };
    providers(<CSACustomerDetail userId={userId} />);
    expect(await screen.findByText("No CSA membership history.")).toBeVisible();
    expect(envelope.mock.calls.every(([path]) => !path.startsWith("admin/memberships"))).toBe(true);
    expect(screen.queryByText(customer.note)).toBeNull();
  });
});

describe("CSA package assignment", () => {
  it.each([
    {
      locale: "vi" as const,
      translations: [
        { locale: "vi" as const, name: "Gói tiếng Việt", description: "Mô tả tiếng Việt" },
        { locale: "en" as const, name: "English package", description: "English description" },
      ],
      expectedName: "Gói tiếng Việt",
      expectedDescription: "Mô tả tiếng Việt",
    },
    {
      locale: "en" as const,
      translations: [
        { locale: "vi" as const, name: "Gói tiếng Việt", description: "Mô tả tiếng Việt" },
        { locale: "en" as const, name: "English package", description: "English description" },
      ],
      expectedName: "English package",
      expectedDescription: "English description",
    },
    {
      locale: "en" as const,
      translations: [
        { locale: "vi" as const, name: "Gói dự phòng", description: "Mô tả dự phòng" },
      ],
      expectedName: "Gói dự phòng",
      expectedDescription: "Mô tả dự phòng",
    },
    {
      locale: "en" as const,
      translations: [],
      expectedName: "Default package name",
      expectedDescription: "Default package description",
    },
  ])(
    "renders localized package content with $locale locale and the required fallback order",
    async ({ locale, translations, expectedName, expectedDescription }) => {
      const price = {
        id: "localized-price",
        duration_months: 3,
        monthly_price_vnd: "500000",
        total_price_vnd: "1500000",
        is_active: true,
        sort_order: 0,
        created_at: "",
        updated_at: "",
      };
      vi.mocked(api).mockResolvedValue(customer);
      packageApi.mockResolvedValue({
        data: [
          {
            id: "localized-package",
            name: "Default package name",
            description: "Default package description",
            translations: [...translations],
            price_options: [price],
            quota_policy: "expire",
            items: [],
            is_active: true,
            created_at: "",
            updated_at: "",
          },
        ],
        meta,
      });

      providers(<MembershipAssignmentForm userId={customer.id} />, locale);

      expect(await screen.findByRole("radio", { name: new RegExp(expectedName) })).toBeEnabled();
      expect(screen.getByText(expectedDescription)).toBeVisible();
      expect(
        screen.getByRole("textbox", { name: locale === "vi" ? "Mã đơn hàng" : "Order reference" }),
      ).toBeRequired();
      expect(screen.queryByText("Mã đơn hàng Farmbrite *")).toBeNull();
      expect(screen.queryByText("Farmbrite order reference *")).toBeNull();
      expect(apiEnvelope).toHaveBeenCalledWith(
        "admin/membership-packages?active=true&page=1",
        expect.anything(),
      );
    },
  );

  it("loads packages once and only enables assignment after all required selections", async () => {
    const price = {
      id: "p1",
      duration_months: 3,
      monthly_price_vnd: "500000",
      total_price_vnd: "1500000",
      is_active: true,
      sort_order: 0,
      created_at: "",
      updated_at: "",
    };
    const packageItem = {
      id: "pkg1",
      name: "Gói mặc định",
      description: "Mô tả mặc định",
      translations: [
        { locale: "vi" as const, name: "Gói ba tháng", description: "Mô tả tiếng Việt" },
        { locale: "en" as const, name: "English three-month package", description: "English copy" },
      ],
      price_options: [
        price,
        {
          ...price,
          id: "disabled-price",
          duration_months: 6,
          monthly_price_vnd: "800000",
          total_price_vnd: "4800000",
          is_active: false,
        },
      ],
      quota_policy: "expire" as const,
      items: [],
      is_active: true,
      created_at: "",
      updated_at: "",
    };
    packageApi.mockResolvedValue({ data: [packageItem], meta });
    const defaultApi = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, init) =>
      init?.method === "POST"
        ? { ...membership, ...JSON.parse(String(init.body)) }
        : defaultApi(path, init),
    );
    const view = providers(<MembershipAssignmentForm userId={customer.id} />);
    const customerHeading = await screen.findByRole("heading", { name: customer.name });
    const customerSection = customerHeading.closest("section")!;
    const packageHeading = screen.getByRole("heading", { name: "Package and duration" });
    expect(screen.queryByRole("heading", { name: "Ongoing memberships" })).toBeNull();
    expect(
      customerHeading.compareDocumentPosition(packageHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(view.container.querySelector(".assignment-layout")).toBeNull();
    expect(view.container.querySelector(".form-grid:not(.one)")).toBeNull();
    expect(customerSection.querySelector("input, select, textarea")).toBeNull();
    expect(within(customerSection).getByText(shippingAddress.address)).toBeVisible();
    for (const text of [customer.note, customer.sales_rep, customer.customer_support]) {
      expect(within(customerSection).getByText(text)).toBeVisible();
    }
    expect(screen.queryByRole("searchbox", { name: /customer/i })).toBeNull();
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.queryByText("Search active CSA packages")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Price option" })).toBeNull();
    const assignmentSection = screen
      .getByRole("heading", { name: "Assignment details" })
      .closest("section")!;
    const orderReferenceInput = within(assignmentSection).getByRole("textbox", {
      name: "Order reference",
    });
    expect(orderReferenceInput).toBeRequired();
    expect(screen.queryByText("Farmbrite order reference *")).toBeNull();
    expect(
      screen.getByText("An order reference is required to assign the CSA package."),
    ).toBeVisible();
    const startDateInput = screen.getByLabelText(/Start date/);
    expect(startDateInput).toBeDisabled();
    expect(startDateInput).toHaveAttribute("type", "text");
    expect(startDateInput).toHaveAttribute("inputmode", "numeric");
    expect(startDateInput).toHaveAttribute("placeholder", "dd/mm/yyyy");
    const pickerButton = screen.getByRole("button", { name: "Open start date picker" });
    expect(pickerButton).toBeDisabled();
    expect(screen.queryByRole("link", { name: "Customer details" })).toBeNull();
    const assignButton = screen.getByRole("button", { name: "Assign CSA package" });
    expect(assignButton.closest("section")).toBe(customerSection);
    expect(
      assignButton.compareDocumentPosition(screen.getByText(shippingAddress.address)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(assignButton).toBeDisabled();
    const packageRadio = await screen.findByRole("radio", { name: /English three-month package/ });
    expect(packageRadio).toHaveAccessibleName(/3 months.*500,000\/month.*1,500,000/);
    expect(packageRadio).not.toHaveAccessibleName(/800,000|4,800,000/);
    fireEvent.click(packageRadio);
    expect(assignButton).toBeDisabled();
    expect(packageRadio).toBeChecked();
    expect(startDateInput).toBeEnabled();
    expect(startDateInput).toHaveAccessibleDescription(
      "Expected collection from 01/04/2099 to 30/06/2099.",
    );
    expect(pickerButton).toBeEnabled();
    fireEvent.change(startDateInput, { target: { value: "29042099" } });
    fireEvent.click(pickerButton);
    fireEvent.click(screen.getByRole("button", { name: "30 April 2099" }));
    expect(startDateInput).toHaveValue("30/04/2099");
    fireEvent.change(startDateInput, { target: { value: "" } });
    expect(assignButton).toBeDisabled();
    fireEvent.change(orderReferenceInput, {
      target: { value: "FB-100" },
    });
    expect(assignButton).toBeDisabled();
    fireEvent.change(startDateInput, { target: { value: "01/05/2099" } });
    expect(startDateInput).toHaveValue("01/05/2099");
    expect(startDateInput).toHaveAccessibleDescription(
      "Expected collection from 01/05/2099 to 31/07/2099.",
    );
    expect(assignButton).toBeEnabled();
    fireEvent.click(assignButton);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("English three-month package")).toBeVisible();
    expect(within(dialog).getByText(/3 months.*500,000\/month/)).toBeVisible();
    expect(within(dialog).getByText("FB-100")).toBeVisible();
    expect(within(dialog).getByText("31/07/2099")).toBeVisible();
    expect(within(dialog).queryByText("Gói mặc định")).toBeNull();
    const confirmButton = within(dialog).getByRole("button", {
      name: "Assign CSA package",
    });
    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        expect.stringContaining("admin/memberships"),
        expect.anything(),
        { shouldRedirectToLogin: expect.any(Function) },
      ),
    );
    const post = vi.mocked(api).mock.calls.find(([, init]) => init?.method === "POST");
    const body = JSON.parse(String(post?.[1]?.body));
    expect(body).toMatchObject({
      user_id: customer.id,
      package_id: packageItem.id,
      price_option_id: price.id,
      start_date: "2099-05-01",
      farmbrite_order_reference: "FB-100",
    });
    expect(body).not.toHaveProperty("customer_id");
    expect(envelope).toHaveBeenCalledWith(
      `admin/users/${customer.id}?locale=en`,
      expect.anything(),
    );
    expect(
      [...envelope.mock.calls, ...vi.mocked(api).mock.calls].some(([path]) =>
        path.startsWith("admin/csa-customers"),
      ),
    ).toBe(false);
    expect(packageApi).toHaveBeenCalledTimes(1);
    expect(apiEnvelope).toHaveBeenCalledWith(
      "admin/membership-packages?active=true&page=1",
      expect.anything(),
    );
    expect(packageApi.mock.calls[0]?.[0]).not.toContain("search=");
    expect(packageApi.mock.calls[0]?.[0]).not.toContain("locale=");
    expect(
      vi.mocked(api).mock.calls.filter(([path]) => path.startsWith("admin/memberships")),
    ).toHaveLength(1);
    await waitFor(() =>
      expect(navigation.replace).toHaveBeenCalledWith(`/csa-customers/${customer.id}`),
    );
  });

  it("offers active packages from subsequent pages on demand", async () => {
    vi.mocked(api).mockResolvedValue(customer);
    packageApi.mockImplementation(async (path) => {
      const page = path.endsWith("page=2") ? 2 : 1;
      return {
        data: [
          {
            id: `package-${page}`,
            name: `Available package ${page}`,
            is_active: true,
            description: "",
            translations: [],
            items: [],
            price_options: [
              {
                id: "option-1",
                duration_months: 3,
                monthly_price_vnd: "100000",
                total_price_vnd: "300000",
                is_active: true,
              },
            ],
          },
        ],
        meta: { page, page_size: 1, total: 2 },
      } as never;
    });
    providers(<MembershipAssignmentForm userId={customer.id} />);
    expect(await screen.findByRole("radio", { name: /Available package 1/ })).toBeEnabled();
    expect(packageApi).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("radio", { name: /Available package 2/ })).toBeEnabled();
    expect(packageApi.mock.calls.at(-1)?.[0]).toBe("admin/membership-packages?active=true&page=2");
  });

  it("can return to the cached package page while the next page waits for a connection", async () => {
    packageApi.mockResolvedValue({
      data: [packageRecord],
      meta: { page: 1, page_size: 1, total: 2 },
    });
    providers(<MembershipAssignmentForm userId={userId} />);
    expect(await screen.findByRole("radio", { name: /Available package/ })).toBeEnabled();
    act(() => onlineManager.setOnline(false));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Waiting for a network connection.")).toBeVisible();
    expect(screen.queryByText("Loading CSA packages…")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByRole("radio", { name: /Available package/ })).toBeVisible();
    expect(packageApi).toHaveBeenCalledTimes(1);
  });

  it.each(["left route", "lost access"])("retires an assignment after %s", async (scenario) => {
    const pending = deferred<{ id: string }>();
    vi.mocked(api).mockImplementation(async (_path, init) =>
      init?.method === "POST" ? (pending.promise as never) : customer,
    );
    packageApi.mockResolvedValue({
      data: [
        {
          id: "package-1",
          name: "Available package",
          is_active: true,
          description: "",
          translations: [],
          items: [],
          price_options: [
            {
              id: "option-1",
              duration_months: 3,
              monthly_price_vnd: "100000",
              total_price_vnd: "300000",
              is_active: true,
            },
          ],
        },
      ],
      meta,
    });
    const view = providers(<MembershipAssignmentForm userId={customer.id} />);
    fireEvent.click(await screen.findByRole("radio", { name: /Available package/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Order reference" }), {
      target: { value: "FB-100" },
    });
    fireEvent.change(screen.getByLabelText(/Start date/), { target: { value: "01/05/2099" } });
    fireEvent.click(screen.getByRole("button", { name: "Assign CSA package" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Assign CSA package" }));
    await waitFor(() =>
      expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "POST")).toBe(true),
    );
    if (scenario === "lost access") {
      await act(async () => pending.reject(Object.assign(new Error("forbidden"), { status: 403 })));
      expect(screen.queryByText(shippingAddress.address)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Assign CSA package" })).not.toBeInTheDocument();
      expect(screen.getByRole("alert")).toBeVisible();
      return;
    }
    view.rerender(
      <AdminI18nProvider initialLocale="en">
        <ToastProvider>
          <AdminQueryProvider>
            <div>Another route</div>
          </AdminQueryProvider>
        </ToastProvider>
      </AdminI18nProvider>,
    );
    await act(async () => pending.resolve(membership));
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it("keeps the assignment draft editable when a package refresh fails during confirmation", async () => {
    const price = {
      id: "available-price",
      duration_months: 3,
      monthly_price_vnd: "500000",
      total_price_vnd: "1500000",
      is_active: true,
      sort_order: 0,
      created_at: "",
      updated_at: "",
    };
    const packages = {
      data: [
        {
          id: "available-package",
          name: "Available package",
          description: "",
          translations: [],
          price_options: [price],
          quota_policy: "expire",
          items: [],
          is_active: true,
          created_at: "",
          updated_at: "",
        },
      ],
      meta,
    };
    vi.mocked(api).mockResolvedValue(customer);
    packageApi
      .mockResolvedValueOnce(packages)
      .mockRejectedValueOnce(Object.assign(new Error("upstream_unavailable"), { status: 503 }))
      .mockResolvedValueOnce(packages);
    providers(<MembershipAssignmentForm userId={customer.id} />);

    fireEvent.click(await screen.findByRole("radio", { name: /Available package/ }));
    const orderInput = screen.getByRole("textbox", { name: "Order reference" });
    fireEvent.change(orderInput, { target: { value: "FB-RETRY" } });
    fireEvent.change(screen.getByLabelText(/Start date/), { target: { value: "01/05/2099" } });
    fireEvent.click(screen.getByRole("button", { name: "Assign CSA package" }));
    expect(screen.getByRole("dialog")).toBeVisible();

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    const retryButton = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(retryButton.closest("[inert]")).toBeNull();
    expect(orderInput).toHaveValue("FB-RETRY");
    fireEvent.click(retryButton);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Assign CSA package" })).toBeEnabled(),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows a duplicate order reference as an inline accessible field error", async () => {
    const price = {
      id: "duplicate-price",
      duration_months: 3,
      monthly_price_vnd: "500000",
      total_price_vnd: "1500000",
      is_active: true,
      sort_order: 0,
      created_at: "",
      updated_at: "",
    };
    const packageItem = {
      id: "duplicate-package",
      name: "Gói ba tháng",
      description: "",
      translations: [],
      price_options: [price],
      quota_policy: "expire" as const,
      items: [],
      is_active: true,
      created_at: "",
      updated_at: "",
    };
    packageApi.mockResolvedValue({ data: [packageItem], meta });
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path.startsWith("admin/memberships")) {
        throw Object.assign(new Error("duplicate_farmbrite_order_reference"), { status: 409 });
      }
      return [] as never;
    });
    const view = providers(<MembershipAssignmentForm userId={customer.id} />, "vi");

    const orderReferenceInput = await screen.findByRole("textbox", { name: "Mã đơn hàng" });
    expect(view.container).not.toHaveTextContent(/Farmbrite/i);
    fireEvent.blur(orderReferenceInput);
    expect(await screen.findByText("Vui lòng nhập mã đơn hàng.")).toBeVisible();
    expect(orderReferenceInput).toHaveAttribute("aria-invalid", "true");

    fireEvent.click(screen.getByRole("radio", { name: /Gói ba tháng/ }));
    fireEvent.change(orderReferenceInput, { target: { value: "ORDER-100" } });
    fireEvent.change(screen.getByLabelText(/Ngày bắt đầu/), { target: { value: "01/05/2099" } });
    fireEvent.click(screen.getByRole("button", { name: "Gán gói CSA" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Gán gói CSA" }),
    );

    const duplicateError = await screen.findByText("Mã đơn hàng này đã được sử dụng.");
    expect(duplicateError).toBeVisible();
    expect(orderReferenceInput).toHaveAttribute("aria-invalid", "true");
    expect(orderReferenceInput).toHaveAccessibleDescription("Mã đơn hàng này đã được sử dụng.");
    await waitFor(() => expect(orderReferenceInput).toHaveFocus());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      [...view.container.querySelectorAll(".error-box")].some((box) =>
        box.textContent?.includes("Mã đơn hàng này đã được sử dụng."),
      ),
    ).toBe(false);
    expect(view.container).not.toHaveTextContent(/Farmbrite/i);

    const membershipCall = vi
      .mocked(api)
      .mock.calls.find(([path]) => path.startsWith("admin/memberships"));
    expect(JSON.parse(String(membershipCall?.[1]?.body))).toMatchObject({
      farmbrite_order_reference: "ORDER-100",
    });
  });

  it("offers active options and switches packages with a single selection", async () => {
    const firstActiveOption = {
      id: "price-first",
      duration_months: 3,
      monthly_price_vnd: "500000",
      total_price_vnd: "1500000",
      is_active: true,
      sort_order: 0,
      created_at: "",
      updated_at: "",
    };
    const inactiveOption = { ...firstActiveOption, id: "price-inactive", is_active: false };
    const secondActiveOption = {
      ...firstActiveOption,
      id: "price-second",
      duration_months: 6,
      total_price_vnd: "3000000",
    };
    const longerFirstOption = { ...secondActiveOption, id: "price-first-six-months" };
    const packages = [
      {
        id: "package-first",
        name: "First active package",
        description: "First description",
        translations: [],
        price_options: [firstActiveOption, longerFirstOption, inactiveOption],
        quota_policy: "expire" as const,
        items: [],
        is_active: true,
        created_at: "",
        updated_at: "",
      },
      {
        id: "package-second",
        name: "Second active package",
        description: "Second description",
        translations: [],
        price_options: [secondActiveOption],
        quota_policy: "expire" as const,
        items: [],
        is_active: true,
        created_at: "",
        updated_at: "",
      },
      {
        id: "package-no-options",
        name: "Package without duration",
        description: "Not selectable",
        translations: [],
        price_options: [inactiveOption],
        quota_policy: "expire" as const,
        items: [],
        is_active: true,
        created_at: "",
        updated_at: "",
      },
      {
        id: "package-inactive",
        name: "Inactive package",
        description: "Hidden",
        translations: [],
        price_options: [firstActiveOption],
        quota_policy: "expire" as const,
        items: [],
        is_active: false,
        created_at: "",
        updated_at: "",
      },
    ];
    vi.mocked(api).mockResolvedValue(customer);
    packageApi.mockResolvedValue({ data: packages, meta });
    providers(<MembershipAssignmentForm userId={customer.id} />);

    expect(await screen.findByRole("heading", { name: "Package without duration" })).toBeVisible();
    expect(screen.queryByRole("radio", { name: /Package without duration/ })).toBeNull();
    expect(screen.getByText("This package currently has no duration option.")).toBeVisible();
    expect(screen.queryByText("Inactive package")).toBeNull();

    const firstOption = screen.getByRole("radio", { name: /First active package.*3 months/ });
    const longerOption = screen.getByRole("radio", { name: /First active package.*6 months/ });
    const secondOption = screen.getByRole("radio", { name: /Second active package/ });
    expect(firstOption).toHaveAttribute("value", firstActiveOption.id);
    expect(secondOption).toHaveAttribute("value", secondActiveOption.id);
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    fireEvent.click(firstOption);
    expect(firstOption).toBeChecked();
    const date = screen.getByLabelText(/Start date/);
    expect(date).toHaveAccessibleDescription("Expected collection from 01/04/2099 to 30/06/2099.");

    fireEvent.click(longerOption);
    expect(firstOption).not.toBeChecked();
    expect(longerOption).toBeChecked();
    expect(date).toHaveAccessibleDescription("Expected collection from 01/04/2099 to 30/09/2099.");

    fireEvent.click(secondOption);
    expect(longerOption).not.toBeChecked();
    expect(secondOption).toBeChecked();
    expect(date).toBeEnabled();
    expect(screen.getByRole("button", { name: "Assign CSA package" })).toBeDisabled();
  });

  it("uses scoped metadata as a suggestion and shows the authoritative overlap response for an edited date", async () => {
    groupRows.ongoing = [membership];
    vi.mocked(api).mockImplementation(async (path) => {
      if (path.startsWith("admin/memberships"))
        throw Object.assign(new Error("membership_overlap"), { status: 409 });
      return [] as never;
    });
    providers(<MembershipAssignmentForm userId={userId} />);
    fireEvent.click(await screen.findByRole("radio", { name: /Available package/ }));
    const date = screen.getByLabelText(/Start date/);
    expect(date).toHaveValue("01/04/2099");
    fireEvent.change(date, { target: { value: "01/01/2020" } });
    expect(date).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Assign CSA package" })).toBeDisabled();
    fireEvent.change(date, { target: { value: "01/12/2098" } });
    const reference = screen.getByRole("textbox", { name: "Order reference" });
    fireEvent.change(reference, { target: { value: "FB-OVERLAP" } });
    fireEvent.click(screen.getByRole("button", { name: "Assign CSA package" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Assign CSA package" }),
    );
    expect(await screen.findByText(/dates overlap/)).toBeVisible();
    expect(reference).toHaveValue("FB-OVERLAP");
    expect(date).toHaveValue("01/12/2098");
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  async function openAssignmentReview() {
    const view = providers(<MembershipAssignmentForm userId={userId} />);
    fireEvent.click(await screen.findByRole("radio", { name: /Available package/ }));
    const reference = screen.getByRole("textbox", { name: "Order reference" });
    fireEvent.change(reference, { target: { value: "FB-REVIEW" } });
    const assign = screen.getByRole("button", { name: "Assign CSA package" });
    await waitFor(() => expect(assign).toBeEnabled());
    fireEvent.click(assign);
    const dialog = within(screen.getByRole("dialog"));
    return {
      view,
      reference,
      assign,
      dialog,
      confirm: dialog.getByRole("button", { name: "Assign CSA package" }),
    };
  }

  it("checks the exact package and requires review again if its price changed under the same ID", async () => {
    const { confirm, reference, assign } = await openAssignmentReview();
    const updated = {
      ...packageRecord,
      price_options: [
        {
          ...packageRecord.price_options[0],
          monthly_price_vnd: "600000",
          total_price_vnd: "1800000",
        },
      ],
    };
    packageDetail.mockResolvedValueOnce(updated);
    packageApi.mockResolvedValue({ data: [updated], meta });

    fireEvent.click(confirm);
    expect(await screen.findByText(/Pricing or duration has changed/)).toBeVisible();
    expect(packageDetail).toHaveBeenCalledExactlyOnceWith(packageRecord.id);
    expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    expect(reference).toHaveValue("FB-REVIEW");
    await waitFor(() => expect(assign).toBeEnabled());
    fireEvent.click(assign);
    expect(within(screen.getByRole("dialog")).getByText(/1,800,000/)).toBeVisible();
  });

  it("keeps the reviewed date fixed and stops when the suggested date changes during preflight", async () => {
    const exact = deferred<MembershipPackage>();
    packageDetail.mockReturnValueOnce(exact.promise);
    const { view, confirm, dialog } = await openAssignmentReview();
    fireEvent.click(confirm);
    await waitFor(() => expect(packageDetail).toHaveBeenCalledOnce());
    suggestedDate = "2099-05-01";
    expect(dialog.getByText("01/04/2099")).toBeVisible();
    await act(async () => exact.resolve(packageRecord));
    expect(await screen.findByText(/The suggested start date has changed/)).toBeVisible();
    expect(view.container.querySelector("#membership-start-date")).toHaveValue("01/05/2099");
    expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("releases the draft after Core confirms a contract storage rollback", async () => {
    const { confirm, reference, assign } = await openAssignmentReview();
    const read = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (init?.method === "POST" && path.startsWith("admin/memberships")) {
        throw Object.assign(new Error("csa_contract_pdf_storage_error"), { status: 503 });
      }
      return read(path, init);
    });
    fireEvent.click(confirm);
    expect(await screen.findByText(/The package assignment was rolled back/)).toBeVisible();
    expect(reference).toHaveValue("FB-REVIEW");
    await waitFor(() => expect(assign).toBeEnabled());
    expect(vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("stops a first assignment if User history changes while the package read is pending", async () => {
    detail = { ...customer, has_csa_membership: false, csa_summary: null };
    const exact = deferred<MembershipPackage>();
    packageDetail.mockReturnValueOnce(exact.promise);
    providers(<MembershipAssignmentForm userId={userId} first />);
    fireEvent.click(await screen.findByRole("radio", { name: /Available package/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Order reference" }), {
      target: { value: "FB-FIRST-RACE" },
    });
    fireEvent.change(screen.getByLabelText(/Start date/), { target: { value: "01/05/2099" } });
    const assign = screen.getByRole("button", { name: "Assign CSA package" });
    await waitFor(() => expect(assign).toBeEnabled());
    fireEvent.click(assign);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Assign CSA package" }),
    );
    await waitFor(() => expect(packageDetail).toHaveBeenCalledOnce());
    detail = customer;
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    expect(await screen.findByText(/already has CSA membership history/)).toBeVisible();
    await act(async () => exact.resolve(packageRecord));
    expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("warns about a changed price in the committed Membership without replaying the assignment", async () => {
    const { confirm } = await openAssignmentReview();
    const read = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path.startsWith("admin/memberships") && init?.method === "POST") {
        return {
          ...membership,
          ...JSON.parse(String(init.body)),
          total_price_vnd: "1800000",
          monthly_price_vnd: "600000",
        };
      }
      return read(path, init);
    });
    fireEvent.click(confirm);
    expect(
      await screen.findByText(/The membership was assigned with different pricing or duration/),
    ).toBeVisible();
    expect(navigation.replace).toHaveBeenCalledWith(`/csa-customers/${userId}`);
    expect(vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("rechecks supported delivery after a rejection even when the saved address version is unchanged", async () => {
    const { confirm, reference, assign } = await openAssignmentReview();
    const read = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path.startsWith("admin/memberships") && init?.method === "POST") {
        detail = { ...customer, shipping_address: { ...shippingAddress, is_supported: false } };
        throw Object.assign(new Error("membership_shipping_address_unavailable"), { status: 400 });
      }
      return read(path, init);
    });
    fireEvent.click(confirm);
    const checkAddress = await screen.findByRole("button", { name: "Check address again" });
    const address = screen.getByRole("region", { name: "Address" });
    expect(address).toContainElement(checkAddress);
    expect(
      screen.getAllByText("A supported account shipping address and valid contact are required."),
    ).toHaveLength(1);
    await waitFor(() => expect(checkAddress).toBeEnabled());
    expect(assign).toBeDisabled();
    detail = customer;
    fireEvent.click(checkAddress);
    await waitFor(() => expect(assign).toBeEnabled());
    expect(reference).toHaveValue("FB-REVIEW");
    expect(vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("rechecks first-assignment history before POST and keeps the additional-assignment destination", async () => {
    detail = { ...customer, has_csa_membership: false, csa_summary: null };
    providers(<MembershipAssignmentForm userId={userId} first />);
    fireEvent.click(await screen.findByRole("radio", { name: /Available package/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Order reference" }), {
      target: { value: "FB-FIRST-RACE" },
    });
    const assign = screen.getByRole("button", { name: "Assign CSA package" });
    await waitFor(() => expect(assign).toBeEnabled());
    fireEvent.click(assign);
    detail = customer;
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Assign CSA package" }),
    );
    expect(await screen.findByText(/already has CSA membership history/)).toBeVisible();
    expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute(
      "href",
      `/csa-customers/${userId}`,
    );
    expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("does not retry an assignment when the server outcome is unknown", async () => {
    const changedDashboard = observeDashboardChanges();
    const original = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path.startsWith("admin/memberships") && init?.method === "POST") {
        throw Object.assign(new Error("request_timeout"), { status: 504 });
      }
      return original(path, init);
    });
    providers(<MembershipAssignmentForm userId={userId} />);
    fireEvent.click(await screen.findByRole("radio", { name: /Available package/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Order reference" }), {
      target: { value: "FB-TIMEOUT" },
    });
    const assign = screen.getByRole("button", { name: "Assign CSA package" });
    await waitFor(() => expect(assign).toBeEnabled());
    fireEvent.click(assign);
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Assign CSA package" }),
    );
    expect(await screen.findByText(/assignment outcome is unknown/i)).toBeVisible();
    expect(assign).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Order reference" })).toHaveValue("FB-TIMEOUT");
    expect(vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(navigation.replace).not.toHaveBeenCalled();

    const check = screen.getByRole("button", { name: "Check assignment result" });
    fireEvent.click(check);
    expect(await screen.findByText(/matching membership has not been found/i)).toBeVisible();
    expect(assign).toBeDisabled();
    groupRows.ongoing = [
      {
        ...membership,
        package_id: "available-package",
        price_option_id: "available-price",
        start_date: suggestedDate,
        farmbrite_order_reference: "FB-TIMEOUT",
      },
    ];
    fireEvent.click(check);
    await waitFor(() =>
      expect(navigation.replace).toHaveBeenCalledWith(`/csa-customers/${userId}`),
    );
    expect(await screen.findByText(/A matching membership was found/)).toBeVisible();
    expect(screen.queryByText("CSA package assigned from the order.")).not.toBeInTheDocument();
    expect(envelope).toHaveBeenCalledWith(
      `admin/memberships?user_id=${userId}&locale=en&page=1&search=FB-TIMEOUT`,
      expect.anything(),
    );
    expect(vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(changedDashboard).toHaveBeenCalledTimes(1);
  });

  it("reports a missing login phone separately from a supported shipping address", async () => {
    detail = {
      ...customer,
      login_phone_number: null,
      shipping_address: { ...shippingAddress, phone_number: "" },
    };
    providers(<MembershipAssignmentForm userId={userId} />);
    const address = within(await screen.findByRole("region", { name: "Address" }));
    expect(address.getByText(/Update the account name and valid login phone/)).toBeVisible();
    expect(address.getByText(shippingAddress.address)).toBeVisible();
    expect(address.queryByRole("button", { name: "Edit address" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Assign CSA package" })).toBeDisabled();
  });

  it("keeps the first assignment draft while a missing canonical address is saved", async () => {
    detail = { ...customer, has_csa_membership: false, csa_summary: null, shipping_address: null };
    const normalApi = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, init) => {
      if (path.startsWith("public/shipping-areas"))
        return [
          {
            province_code: "79",
            province_name: "Ho Chi Minh City",
            wards: [{ ward_code: "001", ward_name: "Ben Nghe Ward", shipping_fee_vnd: "30000" }],
          },
        ] as never;
      if (init?.method === "PUT") {
        detail = { ...detail, shipping_address: shippingAddress };
        return shippingAddress as never;
      }
      if (path.startsWith("admin/memberships") && init?.method === "POST") {
        detail = { ...detail, has_csa_membership: true, csa_summary: summary };
        return { ...membership, ...JSON.parse(String(init.body)) } as never;
      }
      return normalApi(path, init);
    });
    providers(<MembershipAssignmentForm userId={userId} first />);
    fireEvent.click(await screen.findByRole("radio", { name: /Available package/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Order reference" }), {
      target: { value: "FB-FIRST" },
    });
    fireEvent.change(screen.getByLabelText(/Start date/), { target: { value: "03/05/2099" } });
    expect(screen.getByRole("button", { name: "Assign CSA package" })).toBeDisabled();
    const customerSection = screen
      .getByRole("heading", { name: customer.name })
      .closest("section")!;
    const addressSection = within(within(customerSection).getByRole("region", { name: "Address" }));
    const addressWarning = addressSection.getByText(
      "Add a shipping address before assigning a CSA package.",
    );
    expect(
      addressSection.getByText("No address saved.").compareDocumentPosition(addressWarning) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(addressSection.getByRole("button", { name: "Add address" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: /Province/ })).toBeEnabled());
    selectOption(screen.getByRole("combobox", { name: /Province/ }), "79");
    selectOption(screen.getByRole("combobox", { name: /Ward/ }), "001");
    fireEvent.change(screen.getByRole("textbox", { name: /Detailed address/ }), {
      target: { value: shippingAddress.address },
    });
    const save = within(customerSection).getByRole("button", { name: "Save address" });
    await waitFor(() => expect(save).toBeEnabled());
    detail = { ...detail, can_edit_shipping_address: false, note: "Address permission changed" };
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    expect(await screen.findByText("Address permission changed")).toBeVisible();
    expect(save).toBeDisabled();
    expect(screen.getByRole("textbox", { name: /Detailed address/ })).toBeDisabled();
    fireEvent.click(save);
    expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);

    detail = { ...detail, can_edit_shipping_address: true };
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Assign CSA package" })).toBeEnabled(),
    );
    expect(addressWarning).not.toBeInTheDocument();
    const put = vi.mocked(api).mock.calls.find(([, init]) => init?.method === "PUT");
    expect(put?.[0]).toBe(`admin/users/${userId}/shipping-address`);
    expect(JSON.parse(String(put?.[1]?.body))).toMatchObject({
      expected_updated_at: null,
      address: shippingAddress.address,
    });
    expect(screen.getByRole("textbox", { name: "Order reference" })).toHaveValue("FB-FIRST");
    expect(screen.getByLabelText(/Start date/)).toHaveValue("03/05/2099");
    expect(vi.mocked(api).mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Assign CSA package" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Assign CSA package" }),
    );
    await waitFor(() =>
      expect(navigation.replace).toHaveBeenCalledWith(`/csa-customers/${userId}`),
    );
    const post = vi.mocked(api).mock.calls.find(([, init]) => init?.method === "POST");
    expect(post?.[0]).toBe("admin/memberships?locale=en");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      user_id: userId,
      package_id: "available-package",
      price_option_id: "available-price",
      start_date: "2099-05-03",
      farmbrite_order_reference: "FB-FIRST",
    });
  });
});
