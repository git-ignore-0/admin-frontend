import { focusManager, onlineManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { NextRouter } from "next/router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { AdminShell } from "@/components/admin-shell";
import { LanguageSwitcher } from "@/components/language-switcher";
import { LinkCustomerUserDialog } from "@/components/link-customer-user-dialog";
import { ToastProvider } from "@/components/toast-provider";
import { UserDetail } from "@/components/user-detail";
import { UserDirectory } from "@/components/user-directory";
import { adminDictionaries } from "@/lib/admin-i18n";
import { requireAccountActionResult } from "@/lib/admin-users";
import { ADMIN_SESSION_CHANGED_EVENT } from "@/lib/client-api";
import type { AdminUserStatus } from "@/lib/types";
import { selectOption } from "./select-option";

const router = vi.hoisted(() => ({
  push: vi.fn(),
  back: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
}));
const { push } = router;
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const userId = "58cbea40-4749-4400-9fa3-188de573abaf";
const otherUserId = "04d465b7-8245-4123-b1a5-4cf28e13e4d5";
const listMeta = { page: 1, page_size: 30, total: 1 };
const legacyUser = {
  id: userId,
  name: "Garden Member",
  email: null as string | null,
  login_phone_number: "+84912345678",
  email_verified: false,
  phone: "0987654321",
  date_joined: "2026-07-20T02:00:00Z",
  status: "active" as const,
  points_balance: 50,
  has_csa_membership: false,
  referral_code: "NFV1234567",
  source: "organic",
  referrer: null,
  invited_count: 1,
  note: "",
  store_order_count: 0,
  csa_summary: null,
};
function account(status: AdminUserStatus, fields: Partial<typeof legacyUser> = {}) {
  const action = { active: "suspend", suspended: "reactivate" }[status as "active" | "suspended"];
  return {
    ...legacyUser,
    ...fields,
    status,
    account_actions: action ? [action, ...(fields.email_verified ? [] : ["reset-password"])] : [],
    can_edit_shipping_address: false,
    shipping_address: null,
  };
}
const user = account("active");
const displayedLoginPhone = "0912345678";
const otherUser = { ...user, id: otherUserId, name: "Orchard Member" };
const referralUser = {
  ...user,
  email: "member@example.com",
  address: "12 Private Lane",
  shipping_address: undefined,
};
const password = "  Strong-Harvest-42!  ";
const originalMatchMedia = window.matchMedia;
const shippingAreas = [
  {
    province_code: "66",
    province_name: "Sample Province",
    wards: [{ ward_code: "22015", ward_name: "Sample Ward", shipping_fee_vnd: "30000" }],
  },
];
const shippingAddress = {
  id: otherUserId,
  recipient_name: "Garden Recipient",
  phone_number: "+84901234567",
  province_code: "66",
  ward_code: "22015",
  address: "12 Orchid Street",
  is_supported: true,
  shipping_fee_vnd: "30000",
  created_at: "2026-11-23T00:00:00Z",
  updated_at: "2026-11-23T00:00:00Z",
};

function scene(children: React.ReactNode, initialLocale: "en" | "vi" = "en") {
  return (
    <RouterContext.Provider value={router as unknown as NextRouter}>
      <AdminI18nProvider initialLocale={initialLocale}>
        <ToastProvider>
          <AdminQueryProvider>{children}</AdminQueryProvider>
        </ToastProvider>
      </AdminI18nProvider>
    </RouterContext.Provider>
  );
}

function show(children: React.ReactNode, initialLocale: "en" | "vi" = "en") {
  return render(scene(children, initialLocale));
}

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function referralDetail(count = 31) {
  return Response.json({ data: { ...referralUser, invited_count: count } });
}

function invitedPage(page = 1) {
  return Response.json({
    data: [
      {
        id: page === 1 ? otherUserId : "a9319b81-4cef-4bc8-abdf-b3ee499375a7",
        name: page === 1 ? "Invited Member" : "Second Invited Member",
        email: null,
        status: "active",
        referred_at: "2026-07-20T00:00:00Z",
      },
    ],
    meta: { page, page_size: 30, total: 31 },
  });
}

async function openInvitees(name = "People invited (31)") {
  const control = await screen.findByRole("button", { name });
  expect(control).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(control);
  return within(await screen.findByRole("region", { name }));
}

async function openCreateAccount(label = "Create account") {
  const button = screen.getByRole("button", { name: label });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return screen.getByRole("dialog", { name: label });
}

function passwords(dialog: HTMLElement, first = password, second = password, locale = "en") {
  const inputs = within(dialog);
  const password1 = inputs.getByLabelText(locale === "vi" ? "Mật khẩu mới" : "New password");
  const password2 = inputs.getByLabelText(
    locale === "vi" ? "Nhập lại mật khẩu" : "Confirm password",
  );
  expect(password1).toHaveAttribute("type", "password");
  expect(password2).toHaveAttribute("type", "password");
  fireEvent.change(password1, { target: { value: first } });
  fireEvent.change(password2, { target: { value: second } });
  return { password1, password2 };
}

function setMobileViewport() {
  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const result = originalMatchMedia(query);
    return query === "(max-width: 47.99em)" ? { ...result, matches: true } : result;
  });
}

beforeEach(() => {
  window.history.replaceState(null, "", "/users");
  router.prefetch.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  delete document.documentElement.dataset.adminPageSession;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("CMS account administration", () => {
  const invalidResponseMessage = adminDictionaries.en.common.invalidResponse;

  it.each([
    ["create", "active"],
    ["suspend", "suspended"],
    ["reactivate", "active"],
    ["reset-password", "active"],
    ["reset-password", "suspended"],
  ] as const)("validates the %s response and exact account UUID for %s", (action, status) => {
    expect(requireAccountActionResult({ id: userId, status }, action, userId)).toBe(userId);
    expect(() => requireAccountActionResult({ id: otherUserId, status }, action, userId)).toThrow(
      "invalid_response",
    );
    expect(() => requireAccountActionResult({ id: "invalid-id", status }, action)).toThrow(
      "invalid_response",
    );
  });

  it.each(["pending_activation", "deletion_requested", "anonymized", "external_review"])(
    "rejects %s as a successful password reset result",
    (status) => {
      const result = { id: userId, status } as Parameters<typeof requireAccountActionResult>[0];
      expect(() => requireAccountActionResult(result, "reset-password", userId)).toThrow(
        "invalid_response",
      );
    },
  );

  it.each([
    {},
    { id: "invalid-id", status: "active" },
    { id: userId, status: "pending_activation" },
  ])("keeps an invalid create response in the dialog without navigating (%j)", async (data) => {
    const fetcher = vi.fn(async (_path: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ data }, { status: 201 })
        : Response.json({ data: [], meta: { ...listMeta, total: 0 } }),
    );
    vi.stubGlobal("fetch", fetcher);
    show(<UserDirectory />);
    const dialog = await openCreateAccount();
    fireEvent.change(within(dialog).getByLabelText(/^Full name/i), {
      target: { value: user.name },
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Phone number" }), {
      target: { value: "0912345678" },
    });
    const { password1, password2 } = passwords(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));
    expect(await within(dialog).findByText(invalidResponseMessage)).toBeVisible();
    expect(password1).toHaveValue(password);
    expect(password2).toHaveValue(password);
    expect(screen.queryByText(adminDictionaries.en.users.accountActions.created)).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it.each([
    ["Suspend", "active", { id: userId, status: "active" }],
    ["Reset password", "active", { id: otherUserId, status: "active" }],
    ["Reactivate", "suspended", {}],
    ["Reactivate", "suspended", { id: userId }],
    ["Reactivate", "suspended", { id: otherUserId, status: "active" }],
    ["Reset password", "active", { id: userId, status: "pending_activation" }],
  ] as const)(
    "keeps the loaded account state on a malformed %s response",
    async (action, status, data) => {
      const fetcher = vi.fn(async (_path: string, init?: RequestInit) =>
        Response.json({ data: init?.method === "POST" ? data : account(status) }),
      );
      vi.stubGlobal("fetch", fetcher);
      show(<UserDetail userId={userId} />);
      fireEvent.click(await screen.findByRole("button", { name: action }));
      const dialog = screen.queryByRole("dialog");
      const inputs = dialog && action === "Reset password" ? passwords(dialog) : null;
      if (dialog) fireEvent.click(within(dialog).getByRole("button", { name: action }));
      expect(await screen.findByText(invalidResponseMessage)).toBeVisible();
      if (dialog) expect(dialog).toBeVisible();
      if (inputs) expect(inputs.password1).toHaveValue(password);
      const copy = adminDictionaries.en.users.accountActions;
      expect(screen.queryByText(copy.success)).toBeNull();
      expect(screen.queryByText(copy.resetSuccess)).toBeNull();
      expect(push).not.toHaveBeenCalled();
      expect(fetcher.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["GET", "POST"]);
    },
  );

  it.each([null, {}, { ...user, name: {} }, { ...user, has_csa_membership: "false" }])(
    "rejects a malformed Users refresh before replacing the last valid rows (%j)",
    async (row) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValueOnce(Response.json({ data: [user], meta: listMeta }))
          .mockResolvedValueOnce(Response.json({ data: [row], meta: { ...listMeta, total: 42 } })),
      );
      show(<UserDirectory />);
      expect(await screen.findByRole("link", { name: /Garden Member/ })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Refresh users" }));
      expect(await screen.findByText(invalidResponseMessage)).toBeVisible();
      expect(screen.getByRole("link", { name: /Garden Member/ })).toBeVisible();
      expect(screen.queryByText("42 results")).toBeNull();
    },
  );

  it("rejects a malformed Users result before offering it for CSA linking", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ data: [{}], meta: listMeta })),
    );
    show(
      <LinkCustomerUserDialog
        customerId="customer"
        currentAddress="12 Private Lane"
        currentLocality="Sample Ward, Sample Province"
        fallbackFocusRef={{ current: null }}
        onCancel={vi.fn()}
        onLinked={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "account" } });
    fireEvent.submit(screen.getByRole("form", { name: /find account/i }));
    expect(await screen.findByText(invalidResponseMessage)).toBeVisible();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByRole("button", { name: "Confirm link" })).toBeDisabled();
  });

  it("shows an active account and displays one account phone even when contact data differs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) =>
        path.includes("?locale=")
          ? Response.json({ data: user })
          : Response.json({ data: [user], meta: listMeta }),
      ),
    );
    const directory = show(<UserDirectory />, "vi");
    const row = await screen.findByRole("row", { name: /Garden Member/ });
    expect(within(row).getByText(adminDictionaries.vi.users.statuses.active)).toBeVisible();
    expect(screen.queryByText("Chờ kích hoạt")).toBeNull();
    expect(within(row).getByText("Chưa có email")).toBeVisible();
    expect(within(row).queryByText(displayedLoginPhone)).toBeNull();
    expect(within(row).queryByText(user.phone)).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "SĐT đăng nhập" })).toBeNull();

    directory.rerender(scene(<UserDetail userId={userId} />, "vi"));
    const heading = await screen.findByRole("heading", { name: user.name });
    expect(
      within(heading.parentElement!.parentElement!).getByText(displayedLoginPhone),
    ).toBeVisible();
    expect(screen.queryByText("Số điện thoại")).toBeNull();
    expect(screen.getAllByText(displayedLoginPhone)).toHaveLength(1);
    expect(screen.queryByText(user.phone)).toBeNull();
    expect(screen.queryByText("SĐT liên hệ")).toBeNull();
    expect(screen.queryByText("SĐT đăng nhập")).toBeNull();
  });

  it("displays one historical phone for accounts without a login phone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: { ...user, login_phone_number: null } })),
    );
    show(<UserDetail userId={userId} />);
    const heading = await screen.findByRole("heading", { name: user.name });
    expect(within(heading.parentElement!.parentElement!).getByText(user.phone)).toBeVisible();
    expect(screen.queryByText("Phone number")).toBeNull();
    expect(screen.getAllByText(user.phone)).toHaveLength(1);
  });

  it.each([
    [
      "vi",
      "Tạo tài khoản",
      "Mật khẩu mới",
      "Tối thiểu 12 ký tự. Không dùng mật khẩu phổ biến, chỉ gồm chữ số hoặc quá giống thông tin tài khoản.",
    ],
    [
      "en",
      "Create account",
      "New password",
      "Use at least 12 characters. Avoid common passwords, passwords made only of numbers, and passwords too similar to account information.",
    ],
  ] as const)(
    "describes the password policy below the create password field in %s",
    async (locale, label, field, policy) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ data: [], meta: listMeta })),
      );
      show(<UserDirectory />, locale);
      const dialog = within(await openCreateAccount(label));
      const input = dialog.getByLabelText(field);
      const description = dialog.getByText(policy);
      expect(input).toHaveAccessibleDescription(policy);
      expect(
        input.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it.each([
    { email: undefined, note: "" },
    { email: "unverified@example.com", note: "  Private note with spaces.\nCall in the morning." },
  ])(
    "creates an active account with optional email and note from a formatted phone paste (%o)",
    async ({ email, note }) => {
      let resolveCreate!: (response: Response) => void;
      const create = new Promise<Response>((resolve) => {
        resolveCreate = resolve;
      });
      let created = false;
      const fetcher = vi.fn(async (_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? create
          : Response.json({
              data: created ? [user] : [],
              meta: { ...listMeta, page: 2, total: 31 },
            }),
      );
      vi.stubGlobal("fetch", fetcher);
      window.history.replaceState(null, "", "/users?page=2&search=garden&status=active");
      show(<UserDirectory />);
      const dialog = await openCreateAccount();
      fireEvent.change(within(dialog).getByLabelText(/^Full name/i), {
        target: { value: user.name },
      });
      const phone = within(dialog).getByRole("textbox", { name: "Phone number" });
      fireEvent.paste(phone, { clipboardData: { getData: () => "(0912) 345-678" } });
      expect(phone).toHaveValue(displayedLoginPhone);
      const emailInput = within(dialog).getByLabelText(/^Email/i);
      expect(emailInput).not.toBeRequired();
      if (email) fireEvent.change(emailInput, { target: { value: email } });
      const noteInput = within(dialog).getByRole("textbox", { name: "Note" });
      expect(noteInput).not.toBeRequired();
      fireEvent.change(noteInput, { target: { value: note } });
      passwords(dialog);
      fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));
      expect(within(dialog).getByRole("button", { name: /saving/i })).toBeDisabled();
      fireEvent.submit(dialog.querySelector("form")!);
      expect(fetcher.mock.calls.filter(([, request]) => request?.method === "POST")).toHaveLength(
        1,
      );
      created = true;
      resolveCreate(Response.json({ data: { id: userId, status: "active" } }, { status: 201 }));
      await waitFor(() => expect(push).toHaveBeenCalledOnce());
      const destination = new URL(String(push.mock.calls[0][0]), window.location.origin);
      expect(destination.pathname).toBe(`/users/${userId}`);
      expect(Object.fromEntries(destination.searchParams)).toEqual({
        page: "2",
        search: "garden",
        status: "active",
      });
      expect(await screen.findByRole("link", { name: /Garden Member/ })).toBeVisible();
      expect(
        fetcher.mock.calls
          .filter(([, request]) => request?.method !== "POST")
          .map(([path]) => path),
      ).toEqual([
        "/api/backend/admin/users?page=2&search=garden&status=active",
        "/api/backend/admin/users?page=2&search=garden&status=active",
      ]);
      const [path, init] = fetcher.mock.calls.find(([, request]) => request?.method === "POST")!;
      expect(path).toBe("/api/backend/admin/users");
      expect(JSON.parse(String(init?.body))).toEqual({
        name: user.name,
        login_phone_number: "+84912345678",
        ...(email ? { email } : {}),
        ...(note ? { note } : {}),
        password1: password,
        password2: password,
      });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByText(adminDictionaries.en.users.accountActions.created)).toBeVisible();
      expect(screen.queryByText(/pending activation/i)).toBeNull();
      expect(screen.queryByRole("button", { name: "Activate" })).toBeNull();
      expect(fetcher.mock.calls.filter(([, request]) => request?.method === "POST")).toHaveLength(
        1,
      );
      expect(fetcher.mock.calls.some(([url]) => url.endsWith("/activate"))).toBe(false);
    },
  );

  it("rejects a note over 1000 characters without submitting the create request", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ data: [], meta: { ...listMeta, total: 0 } }),
    );
    vi.stubGlobal("fetch", fetcher);
    show(<UserDirectory />);
    const dialog = await openCreateAccount();
    const fullName = within(dialog).getByLabelText(/^Full name/i);
    await waitFor(() => expect(fullName).toHaveFocus());
    fireEvent.change(fullName, {
      target: { value: user.name },
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Phone number" }), {
      target: { value: displayedLoginPhone },
    });
    passwords(dialog);
    const note = within(dialog).getByRole("textbox", { name: "Note" });
    fireEvent.change(note, { target: { value: "ơ".repeat(1001) } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));
    expect(await within(dialog).findByText("Note must be at most 1,000 characters.")).toBeVisible();
    expect(note).toHaveFocus();
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("requires a phone number and restores focus when closing the create dialog", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [], meta: listMeta }));
    vi.stubGlobal("fetch", fetcher);
    show(<UserDirectory />);
    const trigger = screen.getByRole("button", { name: "Create account" });
    const dialog = within(await openCreateAccount());
    const phone = dialog.getByRole<HTMLInputElement>("textbox", { name: "Phone number" });
    expect(phone).toBeRequired();
    expect(phone).toHaveAttribute("name", "login_phone_number");
    expect(phone).toHaveAttribute("placeholder", "0912345678");
    expect(phone).toHaveValue("");
    expect(phone).not.toHaveAttribute("aria-invalid", "true");
    expect(dialog.getByRole("button", { name: "Create account" })).toBeDisabled();

    fireEvent.submit(phone.form!);
    expect(phone).toHaveAccessibleDescription("Enter a phone number");
    expect(phone).toHaveFocus();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);

    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it.each([
    ["84", "84"],
    ["+84", "84"],
    ["84912345678", displayedLoginPhone],
    ["+84912345678", displayedLoginPhone],
    ["091234567899", displayedLoginPhone],
    ["0612345678", "0612345678"],
  ])(
    "blocks account creation when %j is pasted over a valid number",
    async (value, retainedPhone) => {
      const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [], meta: listMeta }));
      vi.stubGlobal("fetch", fetcher);
      show(<UserDirectory />);
      const dialog = await openCreateAccount();
      const phone = within(dialog).getByRole<HTMLInputElement>("textbox", { name: "Phone number" });
      fireEvent.change(within(dialog).getByLabelText("Full name"), {
        target: { value: user.name },
      });
      passwords(dialog);
      fireEvent.change(phone, { target: { value: displayedLoginPhone } });
      const create = within(dialog).getByRole("button", { name: "Create account" });
      expect(create).toBeEnabled();
      phone.select();
      fireEvent.paste(phone, { clipboardData: { getData: () => value } });
      expect(phone).toHaveValue(retainedPhone);
      expect(phone).toHaveAttribute("aria-invalid", "true");
      expect(phone).toHaveAccessibleDescription("Invalid phone number");
      expect(create).toBeDisabled();
      fireEvent.submit(phone.form!);
      expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
      fireEvent.change(phone, { target: { value: "" } });
      expect(phone).toHaveValue("");
    },
  );

  it("blocks direct account creation until phone composition has finished", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ data: [], meta: listMeta }));
    vi.stubGlobal("fetch", fetcher);
    show(<UserDirectory />);
    const dialog = await openCreateAccount();
    const phone = within(dialog).getByRole<HTMLInputElement>("textbox", { name: "Phone number" });
    fireEvent.change(within(dialog).getByLabelText("Full name"), { target: { value: user.name } });
    passwords(dialog);
    fireEvent.change(phone, { target: { value: displayedLoginPhone } });
    const create = within(dialog).getByRole("button", { name: "Create account" });
    expect(create).toBeEnabled();

    fireEvent.compositionStart(phone);
    expect(create).toBeDisabled();
    fireEvent.submit(phone.form!);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);

    fireEvent.compositionEnd(phone);
    expect(create).toBeEnabled();
  });

  it("keeps the current page when account creation completes after leaving Users", async () => {
    const create = deferredResponse();
    const fetcher = vi.fn(async (_path: string, init?: RequestInit) =>
      init?.method === "POST" ? create.promise : Response.json({ data: [], meta: listMeta }),
    );
    vi.stubGlobal("fetch", fetcher);
    const view = show(<UserDirectory />);
    const dialog = await openCreateAccount();
    fireEvent.change(within(dialog).getByLabelText("Full name"), { target: { value: user.name } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Phone number" }), {
      target: { value: "0912345678" },
    });
    passwords(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));

    view.rerender(scene(<p>Another screen</p>));
    await act(async () => {
      create.resolve(Response.json({ data: { id: userId, status: user.status } }, { status: 201 }));
    });

    expect(screen.getByText("Another screen")).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it.each([
    {
      locale: "vi",
      create: "Tạo tài khoản",
      name: "Họ và tên",
      phone: "Số điện thoại",
      phoneError: "Số điện thoại đăng nhập này đã được sử dụng.",
      emailError: "Email này đã được sử dụng.",
    },
    {
      locale: "en",
      create: "Create account",
      name: "Full name",
      phone: "Phone number",
      phoneError: "This login phone number is already in use.",
      emailError: "This email is already in use.",
    },
  ] as const)("shows duplicate identifiers beside their create fields in $locale", async (copy) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Response.json(
              {
                login_phone_number: ["This identifier is already in use."],
                email: ["This identifier is already in use."],
              },
              { status: 400 },
            )
          : Response.json({ data: [], meta: listMeta }),
      ),
    );
    show(<UserDirectory />, copy.locale);
    const dialog = await openCreateAccount(copy.create);
    fireEvent.change(within(dialog).getByLabelText(copy.name), {
      target: { value: user.name },
    });
    const phone = within(dialog).getByRole("textbox", { name: copy.phone });
    const email = within(dialog).getByLabelText(/^Email/i);
    fireEvent.change(phone, { target: { value: "0912345678" } });
    fireEvent.change(email, { target: { value: "member@example.com" } });
    const { password1 } = passwords(dialog, password, password, copy.locale);
    fireEvent.click(within(dialog).getByRole("button", { name: copy.create }));
    await within(dialog).findByText(copy.phoneError);
    expect(phone).toHaveAccessibleDescription(copy.phoneError);
    expect(email).toHaveAccessibleDescription(copy.emailError);
    expect(phone).toHaveValue("0912345678");
    expect(email).toHaveValue("member@example.com");
    expect(password1).toHaveValue(password);
    expect(push).not.toHaveBeenCalled();

    fireEvent.change(phone, { target: { value: "0987654321" } });
    expect(phone).not.toHaveAccessibleDescription(copy.phoneError);
    expect(email).toHaveAccessibleDescription(copy.emailError);
  });

  it("synchronizes Users and detail after confirming suspension and reactivating", async () => {
    let status = user.status;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        status = path.endsWith("/suspend") ? "suspended" : "active";
        return Response.json({ data: { id: userId, status } });
      }
      if (path.startsWith("/api/backend/admin/users?")) {
        return Response.json({ data: [{ ...user, status }], meta: listMeta });
      }
      return Response.json({ data: account(status) });
    });
    vi.stubGlobal("fetch", fetcher);
    show(
      <>
        <UserDirectory />
        <UserDetail userId={userId} />
      </>,
    );
    const list = await screen.findByRole("table", { name: "Users" });
    for (const [action, urlAction, nextStatus] of [
      ["Suspend", "suspend", "Suspended"],
      ["Reactivate", "reactivate", "Active"],
    ]) {
      const path = `/api/backend/admin/users/${userId}/${urlAction}`;
      expect(fetcher.mock.calls.some(([url]) => url === path)).toBe(false);
      const trigger = await screen.findByRole("button", { name: action });
      trigger.focus();
      fireEvent.click(trigger);
      if (urlAction === "suspend") {
        expect(fetcher.mock.calls.some(([url]) => url === path)).toBe(false);
        const confirmation = screen.getByRole("dialog", { name: action });
        expect(
          within(confirmation).getByText(adminDictionaries.en.users.accountActions.suspendNotice),
        ).toBeVisible();
        fireEvent.click(within(confirmation).getByRole("button", { name: "Cancel" }));
        await waitFor(() => expect(trigger).toHaveFocus());
        expect(fetcher.mock.calls.some(([url]) => url === path)).toBe(false);
        fireEvent.click(trigger);
        const confirm = within(screen.getByRole("dialog", { name: action })).getByRole("button", {
          name: action,
        });
        fireEvent.click(confirm);
        fireEvent.click(confirm);
      } else {
        fireEvent.click(trigger);
      }
      expect(await within(list).findByText(nextStatus)).toBeVisible();
      const heading = screen.getByRole("heading", { name: user.name });
      await waitFor(() =>
        expect(within(heading.parentElement!).getByText(nextStatus)).toBeVisible(),
      );
      expect(fetcher).toHaveBeenCalledWith(
        path,
        expect.objectContaining({ method: "POST", body: "{}" }),
      );
      expect(
        fetcher.mock.calls.filter(([url, request]) => url === path && request?.method === "POST"),
      ).toHaveLength(1);
      expect(screen.getByText("NFV1234567")).toBeVisible();
      expect(screen.getByRole("button", { name: "People invited (1)" })).toBeVisible();
      expect(screen.getByText("50")).toBeVisible();
      expect(screen.queryByRole("button", { name: "Activate" })).toBeNull();
    }
    expect(fetcher.mock.calls.filter(([path]) => path.includes("?locale="))).toHaveLength(3);
    expect(
      fetcher.mock.calls.filter(([path]) => path.startsWith("/api/backend/admin/users?")),
    ).toHaveLength(3);
    expect(fetcher.mock.calls.some(([path]) => path.endsWith("/activate"))).toBe(false);
  });

  it.each([
    ["leaving User detail", null, 200],
    ["switching to another user", otherUserId, 200],
    ["switching users before a conflict response", otherUserId, 409],
  ] as const)(
    "ignores a late reactivation response after %s",
    async (_scenario, nextId, status) => {
      const reactivation = deferredResponse();
      const suspendedUser = account("suspended");
      const suspendedOtherUser = { ...suspendedUser, id: otherUserId, name: otherUser.name };
      const nextPath = `/api/backend/admin/users/${otherUserId}?locale=en`;
      const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
        if (init?.method === "POST") return reactivation.promise;
        return Response.json({ data: path === nextPath ? suspendedOtherUser : suspendedUser });
      });
      vi.stubGlobal("fetch", fetcher);
      const view = show(<UserDetail userId={userId} />);
      fireEvent.click(await screen.findByRole("button", { name: "Reactivate" }));
      expect(fetcher).toHaveBeenCalledWith(
        `/api/backend/admin/users/${userId}/reactivate`,
        expect.objectContaining({ method: "POST" }),
      );

      view.rerender(scene(nextId ? <UserDetail userId={nextId} /> : <p>Another screen</p>));
      if (nextId) {
        await screen.findByText(/^Orchard Member/);
        expect(screen.getByRole("button", { name: "Reactivate" })).toBeEnabled();
      }
      await act(async () => {
        reactivation.resolve(
          status === 409
            ? Response.json({ errors: [{ code: "account_state_conflict" }] }, { status })
            : Response.json({ data: { id: userId, status: "active" } }),
        );
      });

      expect(screen.queryByRole("status")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      if (nextId) expect(screen.getByRole("button", { name: "Reactivate" })).toBeEnabled();
      expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
        `/api/backend/admin/users/${userId}?locale=en`,
        `/api/backend/admin/users/${userId}/reactivate`,
        ...(nextId ? [nextPath] : []),
      ]);
    },
  );

  it.each([
    ["current", false],
    ["abandoned", true],
  ] as const)("handles session expiry on the %s reactivation screen", async (_scenario, leave) => {
    const reactivation = deferredResponse();
    const assign = vi.fn();
    vi.stubGlobal("location", { pathname: `/users/${userId}`, assign });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? reactivation.promise
          : Response.json({ data: account("suspended") }),
      ),
    );
    const view = show(<UserDetail userId={userId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reactivate" }));
    if (leave) view.rerender(scene(<p>Another screen</p>));

    await act(async () => reactivation.resolve(Response.json({}, { status: 401 })));

    if (leave) expect(assign).not.toHaveBeenCalled();
    else expect(assign).toHaveBeenCalledWith(`/login?returnTo=%2Fusers%2F${userId}`);
  });

  it("keeps the new user's dialog active when a previous user's reset completes", async () => {
    const reset = deferredResponse();
    const nextPath = `/api/backend/admin/users/${otherUserId}?locale=en`;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") return reset.promise;
      return Response.json({ data: path === nextPath ? otherUser : user });
    });
    vi.stubGlobal("fetch", fetcher);
    const view = show(<UserDetail userId={userId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reset password" }));
    const originalDialog = screen.getByRole("dialog", { name: "Reset password" });
    passwords(originalDialog);
    fireEvent.click(within(originalDialog).getByRole("button", { name: "Reset password" }));

    view.rerender(scene(<UserDetail userId={otherUserId} />));
    await screen.findByText(/^Orchard Member/);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    const currentDialog = screen.getByRole("dialog", { name: "Reset password" });
    await act(async () => {
      reset.resolve(Response.json({ data: { id: userId, status: user.status } }));
    });

    expect(screen.queryByRole("status")).toBeNull();
    expect(currentDialog).toBeVisible();
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      `/api/backend/admin/users/${userId}?locale=en`,
      `/api/backend/admin/users/${userId}/reset-password`,
      nextPath,
    ]);
  });

  it.each(["active", "suspended"] as const)(
    "resets a %s account without verified email and clears password inputs on success",
    async (status) => {
      const fetcher = vi.fn(async (_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Response.json({ data: { id: userId, status } })
          : Response.json({ data: account(status, { email: "unverified@example.com" }) }),
      );
      vi.stubGlobal("fetch", fetcher);
      show(<UserDetail userId={userId} />);
      fireEvent.click(await screen.findByRole("button", { name: "Reset password" }));
      expect(screen.getByText("Unverified")).toBeVisible();
      const dialog = screen.getByRole("dialog", { name: "Reset password" });
      expect(within(dialog).getByText(/ends existing sessions/i)).toBeVisible();
      passwords(dialog);
      fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(fetcher).toHaveBeenCalledWith(
        `/api/backend/admin/users/${userId}/reset-password`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ password1: password, password2: password }),
        }),
      );
      expect(screen.getByText("NFV1234567")).toBeVisible();
      const heading = screen.getByRole("heading", { name: user.name });
      expect(
        within(heading.parentElement!).getByText(adminDictionaries.en.users.statuses[status]),
      ).toBeVisible();
      const resetButton = screen.getByRole("button", { name: "Reset password" });
      await waitFor(() => expect(resetButton).toBeEnabled());
      fireEvent.click(resetButton);
      expect(within(screen.getByRole("dialog")).getByLabelText(/^New password/i)).toHaveValue("");
    },
  );

  it("shows verified email without a recovery notice or CMS password reset action", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: account("active", { email: "member@example.com", email_verified: true }),
        }),
      ),
    );
    show(<UserDetail userId={userId} />);
    expect(await screen.findByRole("img", { name: "Verified" })).toBeVisible();
    expect(screen.queryByText(/forgot password with their verified email/i)).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset password" })).toBeNull();
  });

  it("uses only the server account actions and removes stale reset authority after refresh", async () => {
    let verified = false;
    const fetcher = vi.fn(async () =>
      Response.json({
        data: {
          ...account("active", { email: "member@example.com", email_verified: verified }),
          account_actions: verified ? [] : ["reset-password"],
        },
      }),
    );
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);
    expect(await screen.findByRole("button", { name: "Reset password" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Suspend" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Activate" })).toBeNull();

    verified = true;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await screen.findByRole("img", { name: "Verified" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^(Suspend|Reactivate|Reset password)$/i }),
    ).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["deletion_requested", "Deletion requested"],
    ["anonymized", "Anonymized"],
  ] as const)("shows %s details without account mutations", async (status, label) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: account(status) })),
    );
    show(<UserDetail userId={userId} />);
    expect(await screen.findByText(label)).toBeVisible();
    expect(screen.getByText("NFV1234567")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^(Suspend|Reactivate|Reset password)$/i }),
    ).toBeNull();
  });

  it.each([
    ["active", "Active"],
    ["suspended", "Suspended"],
  ] as const)("keeps protected %s account details read-only", async (status, label) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path.includes("administrative-units")) return Response.json({ data: [] });
        return Response.json({
          data: { ...account(status), account_actions: [], shipping_address: shippingAddress },
        });
      }),
    );
    show(<UserDetail userId={userId} />);
    const heading = await screen.findByRole("heading", { name: user.name });
    expect(within(heading.parentElement!).getByText(label)).toBeVisible();
    expect(screen.getByText(displayedLoginPhone)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^(Suspend|Reactivate|Reset password)$/i }),
    ).toBeNull();
    const address = screen.getByRole("region", { name: "Address" });
    expect(within(address).getByText(shippingAddress.address)).toBeVisible();
    expect(within(address).queryByRole("button")).toBeNull();
  });

  it("renders legacy account details with mutations hidden when the server omits capabilities", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: legacyUser })),
    );
    show(<UserDetail userId={userId} />);
    const heading = await screen.findByRole("heading", { name: user.name });
    expect(within(heading.parentElement!).getByText("Active")).toBeVisible();
    expect(screen.getByText(displayedLoginPhone)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /^(Suspend|Reactivate|Reset password)$/i }),
    ).toBeNull();
    expect(screen.queryByRole("heading", { name: "Address" })).toBeNull();
  });

  it.each([
    { accountActions: "suspend" },
    { accountActions: ["activate"] },
    { accountActions: [null] },
    { accountActions: ["unknown-action"] },
    { accountActions: ["reactivate", {}] },
  ])(
    "rejects a malformed capability instead of making it actionable ($accountActions)",
    async ({ accountActions }) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json({ data: { ...user, account_actions: accountActions } })),
      );
      show(<UserDetail userId={userId} />);
      expect(await screen.findByText(invalidResponseMessage)).toBeVisible();
      expect(screen.queryByRole("button", { name: "Activate" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: /^(Suspend|Reactivate|Reset password)$/i }),
      ).toBeNull();
    },
  );

  it("shows one address when the user has both current and historical address data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path.includes("administrative-units")) return Response.json({ data: [] });
        return Response.json({
          data: {
            ...user,
            address: "Old contact address",
            can_edit_shipping_address: true,
            shipping_address: shippingAddress,
          },
        });
      }),
    );
    show(<UserDetail userId={userId} />);
    const address = await screen.findByRole("region", { name: "Address" });
    expect(within(address).getByText(shippingAddress.address)).toBeVisible();
    expect(screen.queryByText("Old contact address")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Shipping address" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Contact details" })).toBeNull();
  });

  it("uses historical address data only as a draft when there is no shared address", async () => {
    const historical = "Old address to carry forward";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path.includes("public/shipping-areas")) return Response.json({ data: shippingAreas });
        if (path.includes("administrative-units")) return Response.json({ data: [] });
        return Response.json({
          data: {
            ...user,
            province_code: "66",
            ward_code: "22015",
            address: historical,
            can_edit_shipping_address: true,
          },
        });
      }),
    );
    show(<UserDetail userId={userId} />);
    const section = await screen.findByRole("region", { name: "Address" });
    expect(within(section).getByText("No address saved.")).toBeVisible();
    expect(within(section).queryByText(historical)).toBeNull();
    fireEvent.click(within(section).getByRole("button", { name: "Add address" }));
    expect(within(section).getByLabelText(/^Detailed address/)).toHaveValue(historical);
    await waitFor(() =>
      expect(within(section).getByRole("combobox", { name: "Ward/Commune" })).toHaveValue(
        "Sample Ward",
      ),
    );
  });

  it("adds a shipping address through the BFF, retains input on error, and refreshes after save", async () => {
    const address = {
      province_code: "66",
      ward_code: "22015",
      address: "12 Orchid Street",
    };
    const saved = {
      ...shippingAddress,
      ...address,
      phone_number: "",
    };
    const firstWrite = deferredResponse();
    let written = false;
    let writes = 0;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (path.includes("public/shipping-areas")) {
        return Response.json({ data: shippingAreas });
      }
      if (init?.method === "PUT") {
        if (++writes === 1) return firstWrite.promise;
        written = true;
        return Response.json({ data: saved });
      }
      return Response.json({
        data: {
          ...user,
          can_edit_shipping_address: true,
          shipping_address: written ? saved : null,
        },
      });
    });
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);
    const add = await screen.findByRole("button", { name: "Add address" });
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.click(add);
    expect(screen.queryByLabelText(/^Recipient name/)).toBeNull();
    expect(screen.queryByLabelText(/^Recipient phone/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Detailed address/), {
      target: { value: "12 Orchid Street" },
    });
    const province = screen.getByRole("combobox", { name: "Province/City" });
    await waitFor(() => expect(province).toBeEnabled());
    selectOption(province, "66");
    selectOption(screen.getByRole("combobox", { name: "Ward/Commune" }), "22015");
    const save = screen.getByRole("button", { name: "Save address" });
    const detailedAddress = screen.getByLabelText(/^Detailed address/);
    for (const invalidAddress of ["   ", "a".repeat(501)]) {
      fireEvent.change(detailedAddress, { target: { value: invalidAddress } });
      expect(save).toBeDisabled();
      fireEvent.submit(save.closest("form")!);
      expect(writes).toBe(0);
    }
    fireEvent.change(detailedAddress, { target: { value: "  12 Orchid Street  " } });
    fireEvent.click(save);
    expect(save).toBeDisabled();
    expect(fetcher).toHaveBeenCalledWith(
      `/api/backend/admin/users/${userId}/shipping-address`,
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ ...address, expected_updated_at: null }),
      }),
    );
    await act(async () => firstWrite.resolve(Response.json({}, { status: 503 })));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      adminDictionaries.en.common.serverError,
    );
    expect(detailedAddress).toHaveValue("  12 Orchid Street  ");
    expect(province).toHaveValue("Sample Province");
    expect(screen.getByRole("combobox", { name: "Ward/Commune" })).toHaveValue("Sample Ward");

    fireEvent.click(save);
    expect(await screen.findByRole("button", { name: "Edit address" })).toBeEnabled();
    expect(screen.getByText("12 Orchid Street")).toBeVisible();
    const section = within(screen.getByRole("region", { name: "Address" }));
    expect(section.queryByText(saved.recipient_name)).toBeNull();
    expect(section.queryByText(/complete the recipient details/i)).toBeNull();
    expect(
      fetcher.mock.calls.filter(
        ([path]) => path === `/api/backend/admin/users/${userId}?locale=en`,
      ),
    ).toHaveLength(2);
  });

  it("keeps a saved unsupported address visible and requires a supported ward before saving", async () => {
    const fetcher = vi.fn(async (path: string) => {
      if (path.includes("public/shipping-areas")) return Response.json({ data: shippingAreas });
      return Response.json({
        data: {
          ...user,
          can_edit_shipping_address: true,
          shipping_address: {
            ...shippingAddress,
            ward_code: "22045",
            is_supported: false,
            shipping_fee_vnd: null,
          },
        },
      });
    });
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} intercepted />);
    const edit = await screen.findByRole("button", { name: "Edit address" });
    expect(screen.getByText("12 Orchid Street")).toBeVisible();
    expect(
      screen.getByText(adminDictionaries.en.csaCustomers.shippingAreaUnsupported),
    ).toBeVisible();
    await waitFor(() => expect(edit).toBeEnabled());
    fireEvent.click(edit);
    expect(screen.getByLabelText(/^Detailed address/)).toHaveValue("12 Orchid Street");
    const ward = screen.getByRole("combobox", { name: "Ward/Commune" });
    await waitFor(() => expect(ward).toBeEnabled());
    expect(ward).toHaveValue("");
    const save = screen.getByRole("button", { name: "Save address" });
    expect(save).toBeDisabled();
    fireEvent.submit(save.closest("form")!);
    expect(fetcher.mock.calls.some(([path]) => path.endsWith("/shipping-address"))).toBe(false);
    selectOption(ward, "22015");
    expect(save).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit address" })).toHaveFocus();
    expect(screen.getByText("12 Orchid Street")).toBeVisible();
  });

  it("refreshes supported wards after an address update is rejected and keeps the edit draft", async () => {
    const refreshedAreas = deferredResponse();
    let areaReads = 0;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (path.includes("public/shipping-areas")) {
        if (++areaReads === 1) return Response.json({ data: shippingAreas });
        return refreshedAreas.promise;
      }
      if (path.includes("administrative-units")) return Response.json({ data: [] });
      if (init?.method === "PUT") {
        return Response.json({ errors: [{ code: "shipping_area_unsupported" }] }, { status: 400 });
      }
      return Response.json({
        data: { ...user, can_edit_shipping_address: true, shipping_address: shippingAddress },
      });
    });
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit address" }));
    const address = screen.getByRole("textbox", { name: "Detailed address" });
    const ward = screen.getByRole("combobox", { name: "Ward/Commune" });
    const save = screen.getByRole("button", { name: "Save address" });
    fireEvent.change(address, { target: { value: "14 Orchid Street" } });
    await waitFor(() => expect(save).toBeEnabled());
    expect(ward).toHaveValue("Sample Ward");
    fireEvent.click(save);

    await waitFor(() => expect(areaReads).toBe(2));
    expect(save).toBeDisabled();
    expect(ward).toHaveValue("Sample Ward");
    await act(async () =>
      refreshedAreas.resolve(
        Response.json({
          data: [
            {
              ...shippingAreas[0],
              wards: [{ ward_code: "22045", ward_name: "Other Ward", shipping_fee_vnd: "30000" }],
            },
          ],
        }),
      ),
    );
    await waitFor(() => expect(ward).toHaveValue(""));
    expect(address).toHaveValue("14 Orchid Street");
    expect(save).toBeDisabled();
    fireEvent.submit(save.closest("form")!);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(1);
    selectOption(ward, "22045");
    expect(save).toBeEnabled();
  });

  it("starts focus before the address controls while shipping options are loading", async () => {
    const options = deferredResponse();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) => {
        if (path.includes("public/shipping-areas")) return options.promise;
        return Response.json({ data: { ...user, can_edit_shipping_address: true } });
      }),
    );
    show(<UserDetail userId={userId} />);
    const add = await screen.findByRole("button", { name: "Add address" });
    fireEvent.click(add);

    const address = within(screen.getByRole("region", { name: "Address" }));
    const form = address.getByRole("form", { name: "Address" });
    const province = address.getByRole("combobox", { name: "Province/City" });
    const ward = address.getByRole("combobox", { name: "Ward/Commune" });
    const street = address.getByRole("textbox", { name: /^Detailed address/ });
    expect(form).toHaveFocus();
    expect(province).toBeDisabled();
    expect(ward).toBeDisabled();
    expect(street).toBeEnabled();

    await act(async () => options.resolve(Response.json({ data: shippingAreas })));
    await waitFor(() => expect(province).toBeEnabled());
    expect(form).toHaveFocus();
    selectOption(province, "66");
    expect(province.compareDocumentPosition(ward)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(ward.compareDocumentPosition(street)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(ward).toBeEnabled();
    fireEvent.click(address.getByRole("button", { name: "Cancel" }));
    expect(address.getByRole("button", { name: "Add address" })).toHaveFocus();
  });

  it("retains the shipping conflict notice when a refresh makes the target read-only", async () => {
    let protectedTarget = false;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (path.includes("public/shipping-areas")) return Response.json({ data: shippingAreas });
      if (path.includes("administrative-units")) return Response.json({ data: [] });
      if (init?.method === "PUT") {
        protectedTarget = true;
        return Response.json({ errors: [{ code: "account_target_protected" }] }, { status: 409 });
      }
      return Response.json({
        data: {
          ...user,
          account_actions: protectedTarget ? [] : user.account_actions,
          can_edit_shipping_address: !protectedTarget,
          shipping_address: protectedTarget ? null : shippingAddress,
        },
      });
    });
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);
    expect(await screen.findByRole("button", { name: "Suspend" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Reset password" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Edit address" }));
    fireEvent.change(screen.getByLabelText(/^Detailed address/), {
      target: { value: "18 Orchid Street" },
    });
    const save = screen.getByRole("button", { name: "Save address" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(save).not.toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(
      adminDictionaries.en.users.accountActions.protected,
    );
    expect(
      screen.queryByRole("button", { name: /^(Suspend|Reactivate|Reset password)$/i }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit address" })).toBeNull();
  });

  it.each(["drawer", "page"])(
    "blocks %s detail navigation while an address is saving",
    async (view) => {
      const write = deferredResponse();
      const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
        if (path.includes("public/shipping-areas")) return Response.json({ data: shippingAreas });
        if (path.includes("administrative-units")) return Response.json({ data: [] });
        if (init?.method === "PUT") return write.promise;
        return Response.json({
          data: { ...user, can_edit_shipping_address: true, shipping_address: shippingAddress },
        });
      });
      vi.stubGlobal("fetch", fetcher);
      show(<UserDetail userId={userId} intercepted={view === "drawer"} />);
      fireEvent.click(await screen.findByRole("button", { name: "Edit address" }));
      fireEvent.change(screen.getByLabelText(/^Detailed address/), {
        target: { value: "14 Orchid Street" },
      });
      const save = screen.getByRole("button", { name: "Save address" });
      await waitFor(() => expect(save).toBeEnabled());
      fireEvent.click(save);
      const managePoints = screen.getByRole("link", { name: "Manage points" });
      expect(managePoints).toHaveAttribute("aria-disabled", "true");
      expect(fireEvent.click(within(managePoints).getByRole("heading", { name: "Points" }))).toBe(
        false,
      );
      if (view === "drawer") {
        const close = screen.getByRole("button", { name: "Close" });
        expect(close).toBeDisabled();
        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      } else {
        const back = screen.getByRole("link", { name: "Users" });
        expect(back).toHaveAttribute("aria-disabled", "true");
        expect(fireEvent.click(back)).toBe(false);
      }
      expect(router.back).not.toHaveBeenCalled();
      await act(async () => write.resolve(Response.json({}, { status: 503 })));
      expect(save).toBeEnabled();
      expect(managePoints).not.toHaveAttribute("aria-disabled");
    },
  );

  it.each(["background refresh", "version conflict"])(
    "keeps the draft after a %s and requires loading the current address before saving",
    async (source) => {
      const latest = {
        ...shippingAddress,
        address: "Updated by customer",
        updated_at: "2026-11-23T00:00:02.123456Z",
      };
      let current = shippingAddress;
      const bodies: Array<Record<string, unknown>> = [];
      let reads = 0;
      const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
        if (path.includes("public/shipping-areas")) return Response.json({ data: shippingAreas });
        if (path.includes("administrative-units")) return Response.json({ data: [] });
        if (init?.method === "PUT") {
          const body = JSON.parse(String(init.body));
          bodies.push(body);
          if (body.expected_updated_at !== current.updated_at) {
            return Response.json(
              { errors: [{ code: "shipping_address_changed" }] },
              { status: 409 },
            );
          }
          current = {
            ...current,
            address: body.address,
            updated_at: "2026-11-23T00:00:03.000001Z",
          };
          return Response.json({ data: current });
        }
        reads += 1;
        return Response.json({
          data: { ...user, can_edit_shipping_address: true, shipping_address: current },
        });
      });
      vi.stubGlobal("fetch", fetcher);
      show(<UserDetail userId={userId} />);
      fireEvent.click(await screen.findByRole("button", { name: "Edit address" }));
      const street = screen.getByLabelText(/^Detailed address/);
      const save = screen.getByRole("button", { name: "Save address" });
      fireEvent.change(street, { target: { value: "First draft" } });
      await waitFor(() => expect(save).toBeEnabled());
      current = latest;
      if (source === "background refresh") {
        act(() => focusManager.setFocused(false));
        act(() => focusManager.setFocused(true));
      } else {
        fireEvent.click(save);
      }
      const load = await screen.findByRole("button", { name: "Use latest address" });
      await waitFor(() => expect(load).toBeEnabled());
      expect(reads).toBeGreaterThan(1);
      expect(street).toHaveValue("First draft");
      expect(save).toBeDisabled();
      expect(bodies).toHaveLength(source === "background refresh" ? 0 : 1);
      fireEvent.click(load);
      expect(screen.getByLabelText(/^Detailed address/)).toHaveValue(latest.address);
      expect(save).toBeDisabled();
      fireEvent.change(street, { target: { value: "Updated street" } });
      fireEvent.click(save);
      expect(bodies.at(-1)).toEqual(
        expect.objectContaining({
          expected_updated_at: latest.updated_at,
          address: "Updated street",
        }),
      );
      await waitFor(() => expect(street).not.toBeInTheDocument());
      expect(screen.getByText("Updated street")).toBeVisible();
    },
  );

  it("preserves multiline address data and shows a confirmed write when readback fails", async () => {
    const first = { ...shippingAddress, address: "Block A\n12 Orchid Street" };
    const changed = "Block A\n99 Orchid Street";
    let written = false;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (path.includes("public/shipping-areas")) return Response.json({ data: shippingAreas });
      if (path.includes("administrative-units")) return Response.json({ data: [] });
      if (init?.method === "PUT") {
        written = true;
        return Response.json({
          data: { ...first, address: changed, updated_at: "2026-11-23T00:00:04Z" },
        });
      }
      if (written) return Response.json({}, { status: 503 });
      return Response.json({
        data: { ...user, can_edit_shipping_address: true, shipping_address: first },
      });
    });
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit address" }));
    const street = screen.getByLabelText(/^Detailed address/);
    expect(street).toHaveValue(first.address);
    fireEvent.change(street, { target: { value: changed } });
    const save = screen.getByRole("button", { name: "Save address" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    expect(await screen.findByText(/block a\s+99 orchid street/i)).toHaveStyle({
      whiteSpace: "pre-wrap",
    });
    expect(await screen.findByText(adminDictionaries.en.common.serverError)).toBeVisible();
    expect(fetcher.mock.calls.find(([, init]) => init?.method === "PUT")?.[1]?.body).toContain(
      JSON.stringify(changed),
    );
  });

  it.each(["desktop", "mobile"] as const)(
    "shows the referral count and paginated Data List in %s account detail",
    async (viewport) => {
      if (viewport === "mobile") setMobileViewport();
      const nextPage = deferredResponse();
      const fetcher = vi.fn(async (path: string) => {
        if (path.endsWith("/invited-users?page=2")) return nextPage.promise;
        if (path.endsWith("/invited-users?page=1")) return invitedPage();
        return referralDetail();
      });
      vi.stubGlobal("fetch", fetcher);
      show(<UserDetail userId={userId} intercepted />, "vi");

      const section = (
        await screen.findByRole("heading", { name: "Thông tin giới thiệu" })
      ).closest("section")!;
      expect(
        within(section)
          .getAllByRole("term")
          .map((term) => term.textContent),
      ).toEqual(["Mã giới thiệu", "Nguồn đăng ký"]);
      expect(within(section).getByText("NFV1234567")).toBeVisible();
      expect(within(section).getByText("Đăng ký qua website")).toBeVisible();
      const toggle = within(section).getByRole("button", { name: "Người được giới thiệu (31)" });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(within(toggle).getByText("31")).toBeVisible();
      expect(within(toggle).getByText("Xem danh sách")).toBeVisible();
      expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
        `/api/backend/admin/users/${userId}?locale=vi`,
      ]);
      fireEvent.click(within(toggle).getByText("Xem danh sách"));
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(within(toggle).getByText("Thu gọn danh sách")).toBeVisible();
      const label = "Người được giới thiệu (31)";
      const invitees = within(await screen.findByRole("region", { name: label }));
      const table = await invitees.findByRole("table", { name: label });
      expect(within(table).getByRole("row", { name: /Invited Member/ })).toBeVisible();
      expect(within(table).getByRole("columnheader", { name: "Ngày giới thiệu" })).toBeVisible();
      expect(within(table).getByText("20/07/2026")).toBeVisible();

      fireEvent.click(invitees.getByRole("button", { name: "Sau" }));
      expect(await invitees.findByRole("status")).toHaveTextContent(
        "Đang tải người được giới thiệu",
      );
      expect(invitees.queryByText("Invited Member")).toBeNull();
      expect(within(section).getByText("NFV1234567")).toBeVisible();
      await act(async () => nextPage.resolve(invitedPage(2)));
      expect(await invitees.findByText("Second Invited Member")).toBeVisible();
      expect(invitees.getByRole("navigation", { name: "Trang 2/2" })).toBeVisible();
      expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
        `/api/backend/admin/users/${userId}?locale=vi`,
        `/api/backend/admin/users/${userId}/invited-users?page=1`,
        `/api/backend/admin/users/${userId}/invited-users?page=2`,
      ]);
    },
  );

  it("cancels an in-flight invitees read when the section closes", async () => {
    const pendingPage = deferredResponse();
    let signal: AbortSignal | null | undefined;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (path.endsWith("/invited-users?page=1")) {
        signal = init?.signal;
        return pendingPage.promise;
      }
      return referralDetail();
    });
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);

    await openInvitees();
    await waitFor(() => expect(signal).toBeDefined());
    const toggle = screen.getByRole("button", { name: "People invited (31)" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(signal?.aborted).toBe(true));
    await act(async () => pendingPage.resolve(invitedPage()));
    expect(screen.queryByText("Invited Member")).toBeNull();
    expect(screen.getByRole("heading", { name: user.name })).toBeVisible();
    expect(fetcher.mock.calls.filter(([path]) => path.includes("/invited-users"))).toHaveLength(1);
  });

  it("shows the referrer name when the account has a referrer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: {
            ...user,
            source: "referred",
            referrer: { id: otherUserId, name: "Orchard Member" },
          },
        }),
      ),
    );
    show(<UserDetail userId={userId} />);
    expect(await screen.findByText("Orchard Member")).toBeVisible();
    expect(screen.getByText("Referrer")).toBeVisible();
    expect(screen.queryByText("Signed up on the website")).toBeNull();
  });

  it.each([
    ["en", false],
    ["en", true],
    ["vi", true],
  ] as const)(
    "reports the clipboard result without fetching invitees in %s (first write rejected: %s)",
    async (locale, rejected) => {
      const text = adminDictionaries[locale].users;
      const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
      const writeText = vi.fn().mockResolvedValue(undefined);
      if (rejected) writeText.mockRejectedValueOnce(new Error("Clipboard denied"));
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
      const fetcher = vi.fn(async () => referralDetail());
      vi.stubGlobal("fetch", fetcher);
      try {
        show(<UserDetail userId={userId} />, locale);
        const copy = await screen.findByRole("button", { name: text.copyReferralCode });
        fireEvent.click(copy);
        expect(writeText).toHaveBeenCalledWith(user.referral_code);
        if (rejected) {
          expect(await screen.findByRole("alert")).toHaveTextContent(text.referralCodeCopyFailed);
          expect(screen.queryByRole("button", { name: text.referralCodeCopied })).toBeNull();
          fireEvent.click(copy);
          expect(writeText).toHaveBeenCalledTimes(2);
        }
        expect(await screen.findByRole("button", { name: text.referralCodeCopied })).toBeVisible();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getByRole("button", { name: `${text.invited} (31)` })).toHaveAttribute(
          "aria-expanded",
          "false",
        );
        expect(fetcher).toHaveBeenCalledTimes(1);
      } finally {
        if (original) Object.defineProperty(navigator, "clipboard", original);
        else Reflect.deleteProperty(navigator, "clipboard");
      }
    },
  );

  it("keeps a referral with an unnamed referrer distinct from a website signup", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: { ...user, source: "referred", referrer: { id: otherUserId, name: "" } },
        }),
      ),
    );
    show(<UserDetail userId={userId} />);
    const label = await screen.findByText("Referrer");
    expect(label.nextElementSibling).toHaveTextContent("—");
    expect(screen.queryByText("Signed up on the website")).toBeNull();
  });

  it("shows the Vietnamese summary units, localized points and active CSA package", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: {
            ...user,
            store_order_count: 12,
            points_balance: 1250,
            has_csa_membership: true,
            csa_summary: {
              membership_id: otherUserId,
              status: "active",
              package_name: "Gói 6 tháng",
              duration_months: 6,
              start_date: "2026-07-01",
              end_date: "2027-01-01",
              last_receipt_date: "2026-12-31",
            },
          },
        }),
      ),
    );
    show(<UserDetail userId={userId} />, "vi");

    const orders = (await screen.findByRole("heading", { name: "Đơn hàng" })).closest("section")!;
    expect(within(orders).getByText("12")).toBeVisible();
    expect(within(orders).getByText("đơn hàng")).toBeVisible();
    const csa = screen.getByRole("heading", { name: "CSA" }).closest("section")!;
    const csaStatus = within(csa).getByText("Đang tham gia");
    expect(csaStatus).toBeVisible();
    expect(csaStatus.closest(".mantine-Badge-root")).toBeNull();
    expect(within(csa).getByText("Gói 6 tháng")).toBeVisible();
    const points = screen.getByRole("heading", { name: "Điểm thưởng" }).closest("a")!;
    expect(within(points).getByText("1.250")).toBeVisible();
    expect(within(points).getByText("điểm")).toBeVisible();
  });

  it("keeps the address draft and open invitee page while switching to an uncached locale", async () => {
    const translatedDetail = deferredResponse();
    const detail = {
      ...user,
      can_edit_shipping_address: true,
      shipping_address: shippingAddress,
      invited_count: 31,
    };
    const fetcher = vi.fn(async (path: string) => {
      if (path.endsWith("?locale=vi") && path.includes(`/users/${userId}`)) {
        return translatedDetail.promise;
      }
      if (path.includes("/invited-users")) return invitedPage(path.endsWith("page=2") ? 2 : 1);
      if (path.includes("/public/shipping-areas")) return Response.json({ data: shippingAreas });
      return Response.json({ data: detail });
    });
    vi.stubGlobal("fetch", fetcher);
    show(
      <>
        <LanguageSwitcher />
        <UserDetail userId={userId} />
      </>,
    );

    const invitees = await openInvitees();
    fireEvent.click(await invitees.findByRole("button", { name: "Next" }));
    expect(await invitees.findByText("Second Invited Member")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit address" }));
    const address = screen.getByLabelText(/^Detailed address/);
    fireEvent.change(address, { target: { value: "Unsaved address" } });

    fireEvent.click(screen.getByRole("radio", { name: "VI" }));
    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith(
        `/api/backend/admin/users/${userId}?locale=vi`,
        expect.anything(),
      ),
    );
    expect(address).toBeInTheDocument();
    expect(address).toHaveValue("Unsaved address");
    expect(screen.getByRole("button", { name: "Người được giới thiệu (31)" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(screen.getByText("Second Invited Member")).toBeVisible();

    await act(async () => {
      translatedDetail.resolve(
        Response.json({ data: { ...detail, note: "Translated read ready" } }),
      );
    });
    expect(await screen.findByText("Translated read ready")).toBeVisible();
    expect(address).toHaveValue("Unsaved address");
    expect(screen.getByText("Second Invited Member")).toBeVisible();
    expect(fetcher.mock.calls.filter(([path]) => path.includes("/invited-users"))).toHaveLength(2);
  });

  it("replaces the pre-save address read when switching locale during an address write", async () => {
    const write = deferredResponse();
    const oldRead = deferredResponse();
    const freshRead = deferredResponse();
    const saved = {
      ...shippingAddress,
      address: "14 Orchid Street",
      updated_at: "2026-11-24T00:00:00Z",
    };
    const detail = { ...user, can_edit_shipping_address: true, shipping_address: shippingAddress };
    let translatedReads = 0;
    let oldSignal: AbortSignal | null | undefined;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (path.includes("/public/shipping-areas")) return Response.json({ data: shippingAreas });
      if (init?.method === "PUT") return write.promise;
      if (path === `/api/backend/admin/users/${userId}?locale=vi`) {
        if (++translatedReads === 1) {
          oldSignal = init?.signal;
          return oldRead.promise;
        }
        return freshRead.promise;
      }
      return Response.json({ data: detail });
    });
    vi.stubGlobal("fetch", fetcher);
    show(
      <>
        <LanguageSwitcher />
        <UserDetail userId={userId} />
      </>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Edit address" }));
    fireEvent.change(screen.getByLabelText(/^Detailed address/), {
      target: { value: saved.address },
    });
    const save = screen.getByRole("button", { name: "Save address" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);

    fireEvent.click(screen.getByRole("radio", { name: "VI" }));
    await waitFor(() => expect(translatedReads).toBe(1));
    await act(async () => write.resolve(Response.json({ data: saved })));
    await waitFor(() => expect(translatedReads).toBe(2));
    expect(oldSignal?.aborted).toBe(true);
    expect(screen.getByText(saved.address)).toBeVisible();

    await act(async () => oldRead.resolve(Response.json({ data: detail })));
    expect(screen.queryByText(shippingAddress.address)).toBeNull();
    expect(screen.getByText(saved.address)).toBeVisible();

    await act(async () => {
      freshRead.resolve(
        Response.json({
          data: { ...detail, shipping_address: saved, note: "Fresh read complete" },
        }),
      );
    });
    expect(await screen.findByText("Fresh read complete")).toBeVisible();
    expect(screen.getByText(saved.address)).toBeVisible();
  });

  it("keeps keyboard focus in the referral section while loading and after retrying page two", async () => {
    const nextPage = deferredResponse();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(referralDetail())
      .mockResolvedValueOnce(invitedPage())
      .mockReturnValueOnce(nextPage.promise)
      .mockResolvedValueOnce(invitedPage(2));
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} intercepted />);
    const invitees = await openInvitees();
    expect(await invitees.findByText("Invited Member")).toBeVisible();
    const previous = invitees.getByRole("button", { name: "Previous" });
    const next = invitees.getByRole("button", { name: "Next" });
    next.focus();
    expect(next).toHaveFocus();
    fireEvent.click(next);
    expect(await invitees.findByRole("status")).toHaveTextContent(
      adminDictionaries.en.users.invitedLoading,
    );
    expect(invitees.getByRole("button", { name: "Previous" })).toBe(previous);
    const focusTarget = invitees.getByRole("group", { name: "People invited (31)" });
    expect(focusTarget).toHaveFocus();
    expect(invitees.queryByText("Invited Member")).toBeNull();
    expect(screen.getByText(referralUser.address)).toBeVisible();
    expect(screen.getByRole("button", { name: "Suspend" })).toBeEnabled();

    await act(async () => nextPage.resolve(Response.json({}, { status: 503 })));
    expect(await invitees.findByRole("alert")).toHaveTextContent(
      adminDictionaries.en.common.serverError,
    );
    expect(invitees.queryByRole("table")).toBeNull();
    expect(screen.getByRole("heading", { name: user.name })).toBeVisible();
    expect(screen.getByRole("button", { name: "Suspend" })).toBeEnabled();
    expect(focusTarget).toHaveFocus();
    const retry = invitees.getByRole("button", { name: "Try again" });
    retry.focus();
    fireEvent.click(retry);
    expect(await invitees.findByText("Second Invited Member")).toBeVisible();
    expect(focusTarget).toHaveFocus();
    expect(invitees.getByRole("navigation", { name: "Page 2/2" })).toBeVisible();
    expect(invitees.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Suspend" })).toBeEnabled();
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([
      `/api/backend/admin/users/${userId}?locale=en`,
      `/api/backend/admin/users/${userId}/invited-users?page=1`,
      `/api/backend/admin/users/${userId}/invited-users?page=2`,
      `/api/backend/admin/users/${userId}/invited-users?page=2`,
    ]);
  });

  it("can return to the previous referral page after an error and reopening the section", async () => {
    const fetcher = vi.fn(async (path: string) => {
      if (path.endsWith("/invited-users?page=2")) return Response.json({}, { status: 503 });
      if (path.endsWith("/invited-users?page=1")) return invitedPage();
      return referralDetail();
    });
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);

    const invitees = await openInvitees();
    fireEvent.click(await invitees.findByRole("button", { name: "Next" }));
    expect(await invitees.findByRole("alert")).toBeVisible();
    expect(invitees.queryByText("Invited Member")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "People invited (31)" }));
    const reopened = await openInvitees();
    await reopened.findByRole("alert");
    const previous = reopened.getByRole("button", { name: "Previous" });
    expect(previous).toBeEnabled();
    fireEvent.click(previous);
    expect(await reopened.findByText("Invited Member")).toBeVisible();
    expect(reopened.getByRole("navigation", { name: "Page 1/2" })).toBeVisible();
    expect(fetcher.mock.calls.filter(([path]) => path.includes("?locale="))).toHaveLength(1);
  });

  it("removes the retained account and referral metadata when referral page two returns 403", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(referralDetail())
        .mockResolvedValueOnce(invitedPage())
        .mockResolvedValueOnce(Response.json({}, { status: 403 })),
    );
    show(<UserDetail userId={userId} intercepted />);
    const invitees = await openInvitees();
    expect(screen.getByRole("button", { name: "Suspend" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Reset password" })).toBeEnabled();
    fireEvent.click(await invitees.findByRole("button", { name: "Next" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      adminDictionaries.en.common.forbidden,
    );
    expect(screen.queryByRole("heading", { name: user.name })).toBeNull();
    expect(screen.queryByText(referralUser.email)).toBeNull();
    expect(screen.queryByText(referralUser.address)).toBeNull();
    expect(screen.queryByText("NFV1234567")).toBeNull();
    expect(screen.queryByRole("region", { name: "People invited (31)" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: /Page/ })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /^(Suspend|Reactivate|Reset password)$/i }),
    ).toBeNull();
  });

  it("keeps the referral page two offline state local and resumes on reconnect", async () => {
    const fetcher = vi.fn(async (path: string) =>
      path.includes("/invited-users")
        ? invitedPage(path.endsWith("page=2") ? 2 : 1)
        : referralDetail(),
    );
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);
    const invitees = await openInvitees();
    expect(await invitees.findByText("Invited Member")).toBeVisible();
    act(() => onlineManager.setOnline(false));
    fireEvent.click(await invitees.findByRole("button", { name: "Next" }));

    expect(await invitees.findByRole("alert")).toHaveTextContent(
      adminDictionaries.en.users.offline,
    );
    expect(invitees.queryByRole("status")).toBeNull();
    expect(invitees.queryByRole("table")).toBeNull();
    expect(screen.getByRole("heading", { name: user.name })).toBeVisible();
    expect(screen.getByRole("button", { name: "Suspend" })).toBeEnabled();
    expect(fetcher).toHaveBeenCalledTimes(2);

    act(() => onlineManager.setOnline(true));
    expect(await invitees.findByText("Second Invited Member")).toBeVisible();
    expect(invitees.queryByRole("alert")).toBeNull();
    expect(invitees.getByRole("navigation", { name: "Page 2/2" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Suspend" })).toBeEnabled());
    expect(
      fetcher.mock.calls.map(([path]) => path).filter((path) => path.includes("/invited-users")),
    ).toEqual([
      `/api/backend/admin/users/${userId}/invited-users?page=1`,
      `/api/backend/admin/users/${userId}/invited-users?page=2`,
    ]);
  });

  it("retries a failed detail refresh while keeping the referral summary", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(referralDetail())
      .mockResolvedValueOnce(Response.json({}, { status: 503 }))
      .mockResolvedValueOnce(referralDetail(32));
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} intercepted />);
    expect(await screen.findByRole("button", { name: "People invited (31)" })).toBeVisible();

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      adminDictionaries.en.common.serverError,
    );
    expect(screen.getByRole("button", { name: "People invited (31)" })).toBeVisible();
    expect(screen.getByText(referralUser.address)).toBeVisible();
    expect(screen.getByRole("button", { name: "Suspend" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "People invited (32)" })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Suspend" })).toBeEnabled();
  });

  it("discards the previous user detail when changing users during a refresh", async () => {
    const refresh = deferredResponse();
    const nextAccount = deferredResponse();
    const fetcher = vi
      .fn<(path: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(referralDetail())
      .mockReturnValueOnce(refresh.promise)
      .mockReturnValueOnce(nextAccount.promise);
    vi.stubGlobal("fetch", fetcher);
    const view = show(<UserDetail userId={userId} />);
    expect(await screen.findByRole("button", { name: "People invited (31)" })).toBeVisible();
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));

    view.rerender(scene(<UserDetail userId={otherUserId} />));
    expect(screen.queryByText(user.name)).toBeNull();
    expect(screen.queryByText(referralUser.address)).toBeNull();
    expect(await screen.findByRole("status")).toHaveTextContent("Loading users…");
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true);
    await act(async () => refresh.resolve(referralDetail(32)));
    await act(async () => nextAccount.resolve(Response.json({ data: otherUser })));
    expect(await screen.findByRole("heading", { name: otherUser.name })).toBeVisible();
    expect(screen.queryByRole("button", { name: "People invited (32)" })).toBeNull();
  });

  it("cancels a pending detail refresh and removes the referral summary when the session retires", async () => {
    const refresh = deferredResponse();
    const fetcher = vi
      .fn<(path: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(referralDetail())
      .mockReturnValueOnce(refresh.promise);
    vi.stubGlobal("fetch", fetcher);
    const sessionBinding = "referral-test-users-session";
    render(
      <AdminI18nProvider initialLocale="en">
        <ToastProvider>
          <AdminShell sessionBinding={sessionBinding} user={{ ...user, name: "Administrator" }}>
            <UserDetail userId={userId} intercepted />
          </AdminShell>
        </ToastProvider>
      </AdminI18nProvider>,
    );
    expect(await screen.findByRole("button", { name: "People invited (31)" })).toBeVisible();
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));

    act(() => {
      window.dispatchEvent(
        new CustomEvent(ADMIN_SESSION_CHANGED_EVENT, { detail: sessionBinding }),
      );
    });
    expect(screen.getByRole("alert")).toHaveTextContent("The admin session changed");
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true);
    expect(screen.queryByText(referralUser.address)).toBeNull();
    expect(screen.queryByRole("button", { name: "People invited (31)" })).toBeNull();
    await act(async () => refresh.resolve(referralDetail(32)));
    expect(screen.queryByText(user.name)).toBeNull();
    expect(screen.queryByRole("button", { name: "People invited (32)" })).toBeNull();
  });

  it("uses one initial detail loading state and keeps the drawer populated during revalidation", async () => {
    const initial = deferredResponse();
    const refresh = deferredResponse();
    const fetcher = vi
      .fn()
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(refresh.promise);
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} intercepted />);
    expect(await screen.findByRole("status")).toHaveTextContent("Loading users…");
    expect(screen.getAllByRole("status")).toHaveLength(1);
    await act(async () => initial.resolve(referralDetail()));
    const drawer = await screen.findByRole("dialog", { name: user.name });

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(within(drawer).queryByRole("status")).toBeNull();
    expect(within(drawer).getByText(referralUser.address)).toBeVisible();
    expect(within(drawer).getByRole("button", { name: "People invited (31)" })).toBeVisible();
    await act(async () => refresh.resolve(referralDetail()));
    expect(drawer).toBeVisible();
  });

  it("uses the desktop drawer preset and restores the reset action after nested Escape", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: user })),
    );
    show(<UserDetail userId={userId} intercepted />);
    const drawer = await screen.findByRole("dialog", { name: user.name });
    expect(drawer.closest(".mantine-Drawer-root")).toHaveStyle({
      "--drawer-size": "calc(40rem * var(--mantine-scale))",
    });
    expect(within(drawer).getByRole("heading", { name: user.name })).toBeVisible();
    expect(within(drawer).getByText("NFV1234567")).toBeVisible();
    const reset = within(drawer).getByRole("button", { name: "Reset password" });
    expect(reset.closest("footer")).toBeInTheDocument();
    reset.focus();
    fireEvent.click(reset);

    const confirmation = await screen.findByRole("dialog", { name: "Reset password" });
    expect(drawer).toHaveAttribute("inert");
    await waitFor(() =>
      expect(confirmation).toContainElement(document.activeElement as HTMLElement),
    );
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(confirmation).not.toBeInTheDocument());
    expect(drawer).toBeVisible();
    expect(router.back).not.toHaveBeenCalled();
    await waitFor(() => expect(reset).toHaveFocus());
    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));
    expect(router.back).toHaveBeenCalledOnce();
  });

  it("shows shared account and referral content on the intercepted mobile detail page", async () => {
    setMobileViewport();
    window.history.replaceState(null, "", `/users/${userId}?page=2&search=garden`);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: user })),
    );
    show(<UserDetail userId={userId} intercepted />);

    expect(await screen.findByRole("heading", { name: user.name, level: 1 })).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(displayedLoginPhone)).toBeVisible();
    expect(screen.getByText("NFV1234567")).toBeVisible();
    expect(screen.getByRole("button", { name: "Suspend" }).closest("footer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Activate" })).toBeNull();
    const back = screen.getByRole("link", { name: "Users" });
    expect(back).toHaveAttribute("href", "/users?search=garden&page=2");
    fireEvent.click(back);
    expect(router.back).toHaveBeenCalledOnce();
  });

  it.each(["desktop", "mobile"] as const)(
    "drops protected detail and closes a reset dialog after a %s background read returns 403",
    async (viewport) => {
      if (viewport === "mobile") setMobileViewport();
      const protectedAccount = referralUser;
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ data: protectedAccount }))
        .mockResolvedValueOnce(Response.json({}, { status: 403 }));
      vi.stubGlobal("fetch", fetcher);
      show(<UserDetail userId={userId} intercepted />);
      expect(await screen.findByText(protectedAccount.address)).toBeVisible();
      expect(screen.getByText(protectedAccount.email)).toBeVisible();
      expect(screen.getByText("50")).toBeVisible();
      expect(screen.getByRole("button", { name: "People invited (1)" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
      const dialog = await screen.findByRole("dialog", { name: "Reset password" });
      passwords(dialog);
      act(() => {
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });

      expect(await screen.findByRole("alert")).toHaveTextContent(/not allowed/i);
      expect(dialog).not.toBeInTheDocument();
      expect(screen.queryByText(protectedAccount.address)).toBeNull();
      expect(screen.queryByText(protectedAccount.email)).toBeNull();
      expect(screen.queryByText(displayedLoginPhone)).toBeNull();
      expect(screen.queryByText(user.phone)).toBeNull();
      expect(screen.queryByText("50")).toBeNull();
      expect(screen.queryByText("NFV1234567")).toBeNull();
      expect(screen.queryByRole("button", { name: "People invited (1)" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: /^(Suspend|Reactivate|Reset password)$/i }),
      ).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(2);
    },
  );

  it("rechecks read access after a forbidden mutation and removes protected detail on denial", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: user }))
      .mockResolvedValueOnce(Response.json({ detail: "Forbidden" }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ detail: "Forbidden" }, { status: 403 }));
    vi.stubGlobal("fetch", fetcher);
    show(<UserDetail userId={userId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reset password" }));
    const dialog = screen.getByRole("dialog", { name: "Reset password" });
    passwords(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(await screen.findByRole("alert")).toHaveTextContent(/not allowed/i);
    expect(screen.queryByText(displayedLoginPhone)).toBeNull();
    expect(screen.queryByText("NFV1234567")).toBeNull();
    expect(fetcher.mock.calls.map(([, init]) => init.method ?? "GET")).toEqual([
      "GET",
      "POST",
      "GET",
    ]);
  });

  it("removes the reset dialog for a retired session and ignores its late mutation result", async () => {
    const reset = deferredResponse();
    const fetcher = vi.fn(async (_path: string, init?: RequestInit) =>
      init?.method === "POST" ? reset.promise : Response.json({ data: user }),
    );
    vi.stubGlobal("fetch", fetcher);
    const sessionBinding = "test-users-session";
    render(
      <AdminI18nProvider initialLocale="en">
        <ToastProvider>
          <AdminShell sessionBinding={sessionBinding} user={{ ...user, name: "Administrator" }}>
            <UserDetail userId={userId} intercepted />
          </AdminShell>
        </ToastProvider>
      </AdminI18nProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Reset password" }));
    const dialog = await screen.findByRole("dialog", { name: "Reset password" });
    passwords(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));
    expect(within(dialog).getByRole("button", { name: /saving/i })).toBeDisabled();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);

    act(() => {
      window.dispatchEvent(
        new CustomEvent(ADMIN_SESSION_CHANGED_EVENT, { detail: sessionBinding }),
      );
    });
    expect(screen.getByRole("alert")).toHaveTextContent("The admin session changed");
    expect(dialog).not.toBeInTheDocument();
    expect(screen.queryByText(user.name)).toBeNull();
    await act(async () =>
      reset.resolve(Response.json({ data: { id: userId, status: user.status } })),
    );
    expect(screen.queryByText("Password reset.")).toBeNull();
    expect(screen.queryByText(displayedLoginPhone)).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["Reactivate", "reactivate", "suspended", "active", "Active", "Suspend"],
    ["Suspend", "suspend", "active", "suspended", "Suspended", "Reactivate"],
    [
      "Reset password",
      "reset-password",
      "active",
      "deletion_requested",
      "Deletion requested",
      null,
    ],
  ] as const)(
    "reloads details and preserves the conflict notice after %s",
    async (action, endpoint, initialStatus, newStatus, statusLabel, newAction) => {
      let completeReload!: (response: Response) => void;
      const refreshed = new Promise<Response>((resolve) => {
        completeReload = resolve;
      });
      const conflict = { errors: [{ code: "account_state_conflict" }] };
      const post = vi.fn(() => Response.json(conflict, { status: 409 }));
      const load = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ data: account(initialStatus) }))
        .mockReturnValueOnce(refreshed);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_path: string, init?: RequestInit) =>
          init?.method === "POST" ? post() : load(),
        ),
      );
      show(<UserDetail userId={userId} />);
      const oldButton = await screen.findByRole("button", { name: action });
      fireEvent.click(oldButton);
      if (endpoint !== "reactivate") {
        const dialog = screen.getByRole("dialog", { name: action });
        if (endpoint === "reset-password") passwords(dialog);
        fireEvent.click(within(dialog).getByRole("button", { name: action }));
      }
      const notice = await screen.findByText(/account status has changed/i);
      expect(notice).toBeVisible();
      expect(load).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(oldButton).toBeDisabled();

      completeReload(
        Response.json({
          data: account(newStatus, { email: "member@example.com", email_verified: true }),
        }),
      );
      const heading = screen.getByRole("heading", { name: user.name });
      expect(await within(heading.parentElement!).findByText(statusLabel)).toBeVisible();
      expect(screen.getByRole("img", { name: "Verified" })).toBeVisible();
      expect(screen.getByText(/account status has changed/i)).toBeVisible();
      expect(screen.queryByRole("button", { name: action })).toBeNull();
      expect(screen.queryByRole("button", { name: "Reset password" })).toBeNull();
      if (newAction) expect(screen.getByRole("button", { name: newAction })).toBeEnabled();
      expect(post).toHaveBeenCalledTimes(1);
    },
  );

  it("retries only the detail GET if refreshing after a conflict fails", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: account("suspended") }))
      .mockResolvedValueOnce(Response.json({}, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ data: account("active") }));
    const post = vi.fn(() =>
      Response.json({ errors: [{ code: "account_state_conflict" }] }, { status: 409 }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init?: RequestInit) =>
        init?.method === "POST" ? post() : load(),
      ),
    );
    show(<UserDetail userId={userId} />);
    const reactivate = await screen.findByRole("button", { name: "Reactivate" });
    fireEvent.click(reactivate);
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(reactivate).toBeDisabled();
    fireEvent.click(retry);
    expect(await screen.findByRole("button", { name: "Suspend" })).toBeEnabled();
    expect(screen.getByText(/account status has changed/i)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(load).toHaveBeenCalledTimes(3);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "vi",
      "Đặt lại mật khẩu",
      "Nhập lại mật khẩu",
      "password2",
      "Passwords do not match.",
      "Mật khẩu nhập lại không khớp.",
    ],
    [
      "en",
      "Reset password",
      "Confirm password",
      "password2",
      "Passwords do not match.",
      "Passwords do not match.",
    ],
    [
      "vi",
      "Đặt lại mật khẩu",
      "Mật khẩu mới",
      "password1",
      "This password is too short. It must contain at least 12 characters.",
      "Dữ liệu không hợp lệ ở trường: Mật khẩu mới.",
    ],
    [
      "en",
      "Reset password",
      "New password",
      "password1",
      "This password is too short. It must contain at least 12 characters.",
      "This password is too short. It must contain at least 12 characters.",
    ],
  ] as const)(
    "shows reset validation beside the right field in %s",
    async (locale, action, label, field, backendMessage, message) => {
      const fetcher = vi.fn(async (_path: string, init?: RequestInit) =>
        init?.method === "POST"
          ? Response.json({ [field]: [backendMessage] }, { status: 400 })
          : Response.json({ data: user }),
      );
      vi.stubGlobal("fetch", fetcher);
      show(<UserDetail userId={userId} />, locale);
      fireEvent.click(await screen.findByRole("button", { name: action }));
      const dialog = screen.getByRole("dialog", { name: action });
      const input = within(dialog).getByLabelText(label);
      const confirmation = field === "password2" ? "  different  " : password;
      const { password1, password2 } = passwords(dialog, password, confirmation, locale);
      fireEvent.click(within(dialog).getByRole("button", { name: action }));
      await within(dialog).findByText(message);
      expect(input).toHaveAccessibleDescription(message);
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(password1).toHaveValue(password);
      expect(password2).toHaveValue(confirmation);
      expect(fetcher).toHaveBeenCalledWith(
        `/api/backend/admin/users/${userId}/reset-password`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ password1: password, password2: confirmation }),
        }),
      );
    },
  );

  it.each(["Reactivate", "Reset password"])(
    "reloads target capabilities after %s is rejected because the account is protected",
    async (action) => {
      let protectedTarget = false;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_path: string, init?: RequestInit) => {
          if (init?.method === "POST") {
            protectedTarget = true;
            return Response.json(
              { errors: [{ code: "account_target_protected" }] },
              { status: 409 },
            );
          }
          const target = account("suspended");
          return Response.json({
            data: protectedTarget ? { ...target, account_actions: [] } : target,
          });
        }),
      );
      show(<UserDetail userId={userId} />);
      fireEvent.click(await screen.findByRole("button", { name: action }));
      if (action === "Reset password") {
        const dialog = screen.getByRole("dialog", { name: action });
        passwords(dialog);
        fireEvent.click(within(dialog).getByRole("button", { name: action }));
      }
      await waitFor(() =>
        expect(screen.queryAllByRole("button", { name: action })).toHaveLength(0),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.getByRole("alert")).toHaveTextContent(
        adminDictionaries.en.users.accountActions.protected,
      );
    },
  );

  it.each([
    [409, { errors: [{ code: "email_recovery_required" }] }, /forgot password/i],
    [403, { detail: "Forbidden" }, /not allowed/i],
  ])("handles Django reset rejection %s", async (status, body, message) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_path: string, init?: RequestInit) =>
        init?.method === "POST" ? Response.json(body, { status }) : Response.json({ data: user }),
      ),
    );
    show(<UserDetail userId={userId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reset password" }));
    const dialog = screen.getByRole("dialog", { name: "Reset password" });
    passwords(dialog, password, "different");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset password" }));
    const feedback = await within(dialog).findByText(message);
    expect(feedback).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(within(screen.getByRole("dialog")).getByLabelText(/^New password/i)).toHaveValue("");
  });

  it.each(["0912345678", "091", "4567"])("links a phone-only user found by %s", async (search) => {
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") return Response.json({ data: { id: "customer", user } });
      if (path.endsWith(`/admin/users/${userId}`)) {
        return Response.json({ data: { ...user, shipping_address: shippingAddress } });
      }
      return Response.json({ data: [user], meta: { page: 1, page_size: 30, total: 1 } });
    });
    vi.stubGlobal("fetch", fetcher);
    show(
      <LinkCustomerUserDialog
        customerId="customer"
        currentAddress="12 Private Lane"
        currentLocality="Sample Ward, Sample Province"
        fallbackFocusRef={{ current: null }}
        onCancel={vi.fn()}
        onLinked={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: search } });
    fireEvent.submit(screen.getByRole("form", { name: /find account/i }));
    expect(await screen.findByText(displayedLoginPhone)).toBeVisible();
    expect(screen.queryByText(user.phone, { exact: false })).toBeNull();
    expect(fetcher.mock.calls[0][0]).toBe(`/api/backend/admin/users?page=1&search=${search}`);
    fireEvent.click(screen.getByRole("radio", { name: /Garden Member/ }));
    const confirm = screen.getByRole("button", { name: "Confirm link" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith(
        "/api/backend/admin/csa-customers/customer/link-user",
        expect.objectContaining({
          body: JSON.stringify({
            user_id: userId,
            expected_shipping_address_updated_at: shippingAddress.updated_at,
          }),
        }),
      ),
    );
  });

  it.each([
    ["is absent", [otherUser]],
    ["is already linked", [{ ...user, has_csa_membership: true }, otherUser]],
  ] as const)(
    "requires a fresh CSA selection when the previous result %s",
    async (_scenario, results) => {
      const nextSearch = deferredResponse();
      const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
        if (init?.method === "POST")
          return Response.json({ data: { id: "customer", user: otherUser } });
        if (path.includes("/administrative-units/")) return Response.json({ data: [] });
        if (path.endsWith(`/admin/users/${userId}`)) {
          return Response.json({ data: { ...user, shipping_address: shippingAddress } });
        }
        if (path.endsWith(`/admin/users/${otherUserId}`)) {
          return Response.json({ data: { ...otherUser, shipping_address: shippingAddress } });
        }
        return path.includes("search=garden")
          ? Response.json({ data: [user], meta: { page: 1, page_size: 30, total: 1 } })
          : nextSearch.promise;
      });
      vi.stubGlobal("fetch", fetcher);
      const onLinked = vi.fn();
      show(
        <LinkCustomerUserDialog
          customerId="customer"
          currentAddress="12 Private Lane"
          currentLocality="Sample Ward, Sample Province"
          fallbackFocusRef={{ current: null }}
          onCancel={vi.fn()}
          onLinked={onLinked}
        />,
      );
      const search = screen.getByRole("searchbox");
      const form = screen.getByRole("form", { name: /find account/i });
      fireEvent.change(search, { target: { value: "garden" } });
      fireEvent.submit(form);
      fireEvent.click(await screen.findByRole("radio", { name: /Garden Member/ }));
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Confirm link" })).toBeEnabled(),
      );

      fireEvent.change(search, { target: { value: "orchard" } });
      fireEvent.submit(form);
      expect(screen.queryByRole("radio", { name: /Garden Member/ })).toBeNull();
      const loadingConfirm = screen.getByRole("button", { name: /linking/i });
      expect(loadingConfirm).toBeDisabled();
      fireEvent.click(loadingConfirm);
      await act(async () =>
        nextSearch.resolve(
          Response.json({
            data: results,
            meta: { page: 1, page_size: 30, total: results.length },
          }),
        ),
      );

      const confirm = screen.getByRole("button", { name: "Confirm link" });
      fireEvent.click(confirm);
      expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toEqual([]);
      expect(confirm).toBeDisabled();
      if (results.length > 1) {
        expect(screen.getByRole("radio", { name: /Garden Member/ })).toBeDisabled();
      }

      fireEvent.click(screen.getByRole("radio", { name: /Orchard Member/ }));
      await waitFor(() => expect(confirm).toBeEnabled());
      fireEvent.click(confirm);
      await waitFor(() =>
        expect(onLinked).toHaveBeenCalledWith({ id: "customer", user: otherUser }),
      );
      const posts = fetcher.mock.calls.filter(([, init]) => init?.method === "POST");
      expect(posts).toEqual([
        [
          "/api/backend/admin/csa-customers/customer/link-user",
          expect.objectContaining({
            body: JSON.stringify({
              user_id: otherUserId,
              expected_shipping_address_updated_at: shippingAddress.updated_at,
            }),
          }),
        ],
      ]);
    },
  );

  it("discards CSA results after a failed search and links only the next valid selection", async () => {
    const failedSearch = deferredResponse();
    let orchardSearches = 0;
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST")
        return Response.json({ data: { id: "customer", user: otherUser } });
      if (path.includes("/administrative-units/")) return Response.json({ data: [] });
      if (path.endsWith(`/admin/users/${userId}`)) {
        return Response.json({ data: { ...user, shipping_address: shippingAddress } });
      }
      if (path.endsWith(`/admin/users/${otherUserId}`)) {
        return Response.json({ data: { ...otherUser, shipping_address: shippingAddress } });
      }
      if (path.includes("search=garden")) {
        return Response.json({ data: [user], meta: { page: 1, page_size: 30, total: 1 } });
      }
      return ++orchardSearches === 1
        ? failedSearch.promise
        : Response.json({
            data: [otherUser],
            meta: { page: 1, page_size: 30, total: 1 },
          });
    });
    vi.stubGlobal("fetch", fetcher);
    const onLinked = vi.fn();
    show(
      <LinkCustomerUserDialog
        customerId="customer"
        currentAddress="12 Private Lane"
        currentLocality="Sample Ward, Sample Province"
        fallbackFocusRef={{ current: null }}
        onCancel={vi.fn()}
        onLinked={onLinked}
      />,
    );

    const search = screen.getByRole("searchbox");
    const form = screen.getByRole("form", { name: /find account/i });
    fireEvent.change(search, { target: { value: "garden" } });
    fireEvent.submit(form);
    const gardenOption = await screen.findByRole("radio", { name: /Garden Member/ });
    fireEvent.click(gardenOption.closest(".assignment-user")!);
    expect(gardenOption).toBeChecked();
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirm link" })).toBeEnabled());

    fireEvent.change(search, { target: { value: "orchard" } });
    fireEvent.submit(form);
    expect(screen.getByRole("button", { name: /linking/i })).toBeDisabled();
    await act(async () => failedSearch.resolve(Response.json({}, { status: 500 })));
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByRole("radio", { name: /Garden Member/ })).toBeNull();
    const confirm = screen.getByRole("button", { name: "Confirm link" });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toEqual([]);

    fireEvent.submit(form);
    fireEvent.click(await screen.findByRole("radio", { name: /Orchard Member/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Confirm link" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Confirm link" }));
    await waitFor(() => expect(onLinked).toHaveBeenCalledWith({ id: "customer", user: otherUser }));
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toEqual([
      [
        "/api/backend/admin/csa-customers/customer/link-user",
        expect.objectContaining({
          body: JSON.stringify({
            user_id: otherUserId,
            expected_shipping_address_updated_at: shippingAddress.updated_at,
          }),
        }),
      ],
    ]);
  });
});
