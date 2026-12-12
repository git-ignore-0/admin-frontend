import { selectOption } from "@/tests/select-option";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { CSACouponEditor } from "@/components/csa-coupon-editor";
import { CSACouponList } from "@/components/csa-coupon-list";
import { api, apiEnvelope } from "@/lib/client-api";
import { adminDictionaries } from "@/lib/admin-i18n";
import { couponErrorMessage } from "@/lib/csa-coupons";

vi.mock("@/lib/client-api", () => ({ api: vi.fn(), apiEnvelope: vi.fn() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  function navigate(href: string) {
    window.history.pushState(null, "", href);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  return {
    useRouter: () => ({ replace: vi.fn(), push: navigate }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (listener) => {
            window.addEventListener("popstate", listener);
            return () => window.removeEventListener("popstate", listener);
          },
          () => window.location.search,
        ),
      ),
  };
});
const saved = {
  id: "voucher",
  code: "WELCOME",
  application_scope: "both",
  discount_type: "fixed",
  discount_value: "30000.00",
  maximum_discount_amount: null as string | null,
  minimum_amount: null as string | null,
  usage_limit: 10,
  used_count: 0,
  starts_at: "2026-11-01T00:00:00+07:00",
  expires_at: "2026-12-01T00:00:00+07:00",
  is_active: true,
  status: "active",
  package_ids: ["package"],
  price_option_ids: ["option"],
  payment_types: ["installment"],
  installment_counts: [2],
  scope: {
    packages: [{ id: "package", name: "Vegetable CSA" }],
    price_options: [],
    payment_types: ["installment"],
    installment_counts: [2],
  },
  created_at: "",
  updated_at: "",
};
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/csa-coupons");
});
function editor(id?: string, item = saved) {
  vi.mocked(api).mockResolvedValue(item);
  render(
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>
        <CSACouponEditor couponId={id} />
      </AdminQueryProvider>
    </AdminI18nProvider>,
  );
}
function fill() {
  fireEvent.change(screen.getByLabelText("Coupon code *"), { target: { value: "NEW30" } });
  fireEvent.change(screen.getByLabelText("Discount value *"), { target: { value: "30" } });
  expect(screen.getByLabelText("Start time")).toHaveValue("00:00");
  expect(screen.getByLabelText("End time")).toHaveValue("23:59");
  fireEvent.change(screen.getByLabelText("Starts on *"), { target: { value: "03/11/2026" } });
  fireEvent.change(screen.getByLabelText("Ends on *"), { target: { value: "30/11/2026" } });
}
it.each(["csa", "store", "both"])(
  "creates %s scope with basic fields and unrestricted CSA conditions",
  async (scope) => {
    editor();
    // The open listbox carries the same label, so name the control by its role.
    const application = await screen.findByRole("combobox", { name: "Application scope *" });
    for (const name of ["Code details", "Offer", "Validity"])
      expect(screen.getByRole("heading", { name })).toBeVisible();
    fill();
    selectOption(application, scope);
    expect(screen.queryByText("CSA conditions")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Voucher preview" })).toBeNull();
    expect(api).not.toHaveBeenCalledWith("admin/vouchers/options");
    fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "admin/vouchers",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const call = vi
      .mocked(api)
      .mock.calls.find(([path, init]) => path === "admin/vouchers" && init?.method === "POST");
    const body = JSON.parse(String(call?.[1]?.body));
    expect(body).toMatchObject({
      application_scope: scope,
      starts_at: "2026-11-03T00:00:00+07:00",
      expires_at: "2026-12-01T00:00:00+07:00",
    });
    if (scope === "store") {
      for (const field of [
        "package_ids",
        "price_option_ids",
        "payment_types",
        "installment_counts",
      ])
        expect(body).not.toHaveProperty(field);
    } else
      expect(body).toMatchObject({
        package_ids: [],
        price_option_ids: [],
        payment_types: [],
        installment_counts: [],
      });
  },
);
it.each([
  ["29/02/2028", "2028-03-01T00:00:00+07:00"],
  ["31/12/2026", "2027-01-01T00:00:00+07:00"],
])("includes the entire last minute of a single-day voucher on %s", async (date, expected) => {
  editor();
  fill();
  for (const label of ["Starts on *", "Ends on *"])
    fireEvent.change(screen.getByLabelText(label), { target: { value: date } });
  fireEvent.change(screen.getByLabelText("Start time"), { target: { value: "23:59" } });
  fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
  await waitFor(() => expect(api).toHaveBeenCalledWith("admin/vouchers", expect.anything()));
  expect(JSON.parse(String(vi.mocked(api).mock.calls[0][1]?.body)).expires_at).toBe(expected);
});

it("keeps an explicit midnight expiry on the selected date", async () => {
  editor();
  fill();
  fireEvent.change(screen.getByLabelText("End time"), { target: { value: "00:00" } });
  fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
  await waitFor(() => expect(api).toHaveBeenCalledWith("admin/vouchers", expect.anything()));
  expect(JSON.parse(String(vi.mocked(api).mock.calls[0][1]?.body)).expires_at).toBe(
    "2026-11-30T00:00:00+07:00",
  );
});

it("does not infer editable economics from a zero current usage count", async () => {
  editor("voucher");
  await screen.findByDisplayValue("WELCOME");
  expect(screen.getByLabelText("Coupon code *")).toBeDisabled();
  expect(screen.getByRole("combobox", { name: "Application scope *" })).toHaveValue(
    "CSA packages and Store orders",
  );
  for (const select of screen.getAllByRole("combobox")) expect(select).toBeDisabled();
  for (const field of [
    "Starts on *",
    "Ends on *",
    "Start time",
    "End time",
    "Minimum order amount",
    "Discount value *",
  ])
    expect(screen.getByLabelText(field)).toBeDisabled();
  expect(screen.getByText("Uses so far: 0")).toBeVisible();
  expect(screen.getByLabelText("Maximum uses *")).toBeEnabled();
  expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Maximum uses *"), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      "admin/vouchers/voucher",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ usage_limit: 12 }) }),
    ),
  );
});
it("shows a long code, percentage cap and minimum as read-only voucher details", async () => {
  const code = "A".repeat(64);
  editor("voucher", {
    ...saved,
    code,
    discount_type: "percent",
    discount_value: "15.00",
    minimum_amount: "150000.00",
    maximum_discount_amount: "25000.00",
  });
  expect(await screen.findByDisplayValue(code)).toBeDisabled();
  expect(screen.getByLabelText("Discount value *")).toHaveValue("15");
  expect(screen.getByLabelText("Minimum order amount")).toHaveValue("150.000");
  expect(screen.getByLabelText("Maximum discount")).toHaveValue("25.000");
  expect(screen.getByLabelText("Maximum discount")).toBeDisabled();
});

it("renders all scopes, treats old responses as CSA and filters via backend", async () => {
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [
      saved,
      { ...saved, id: "store", code: "STORE", application_scope: "store" },
      { ...saved, id: "old", code: "OLD", application_scope: undefined },
    ],
    meta: { page: 1, page_size: 30, total: 3 },
  });
  render(
    <AdminI18nProvider initialLocale="en">
      <CSACouponList />
    </AdminI18nProvider>,
  );
  await screen.findByText("WELCOME");
  expect(screen.getByRole("cell", { name: /CSA packages and Store orders/ })).toBeVisible();
  expect(screen.getByRole("cell", { name: "Store orders" })).toBeVisible();
  expect(screen.getAllByRole("cell", { name: /CSA packages/ }).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  selectOption(screen.getByRole("combobox", { name: "Filter application scope" }), "both");
  expect(apiEnvelope).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await waitFor(() =>
    expect(vi.mocked(apiEnvelope).mock.lastCall?.[0]).toContain("application_scope=both"),
  );
  expect(vi.mocked(apiEnvelope).mock.lastCall?.[0]).toMatch(/^admin\/vouchers\?/);
});

it("keeps an unsaved usage limit when activating a voucher", async () => {
  editor("voucher", { ...saved, is_active: false, status: "inactive" });
  const limit = await screen.findByLabelText("Maximum uses *");
  fireEvent.change(limit, { target: { value: "12" } });
  vi.mocked(api).mockResolvedValue(saved);
  fireEvent.click(screen.getByRole("button", { name: "Activate" }));
  await screen.findByRole("button", { name: "Deactivate" });
  expect(limit).toHaveValue("12");
  expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
});

it("activates through the shared API and keeps backend permission errors visible", async () => {
  editor("voucher", { ...saved, is_active: false, status: "inactive" });
  await screen.findByDisplayValue("WELCOME");
  vi.mocked(api).mockRejectedValueOnce(new Error("forbidden"));
  fireEvent.click(screen.getByRole("button", { name: "Activate" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(adminDictionaries.en.common.forbidden);
  expect(api).toHaveBeenCalledWith(
    "admin/vouchers/voucher/activate",
    expect.objectContaining({ method: "POST", body: "{}" }),
  );
});

it.each(["vi", "en"] as const)(
  "localizes voucher, Store, permission and session errors in %s",
  (locale) => {
    const t = adminDictionaries[locale];
    for (const [code, message] of Object.entries(t.csaCoupons.errors)) {
      expect(couponErrorMessage(new Error(code), t)).toBe(message);
    }
    expect(couponErrorMessage(new Error("forbidden"), t)).toBe(t.common.forbidden);
    expect(couponErrorMessage(new Error("upstream_timeout"), t)).toBe(t.common.requestTimeout);
    expect(couponErrorMessage(new Error("__proto__"), t)).toBe(t.common.requestFailed);
    expect(couponErrorMessage(new Error("Unknown stack trace or secret"), t)).toBe(
      t.common.requestFailed,
    );
  },
);

it.each(["csa", "store", "both"] as const)(
  "edits a saved %s voucher without CSA conditions or preview",
  async (application_scope) => {
    editor("voucher", { ...saved, application_scope });
    await screen.findByDisplayValue("WELCOME");
    expect(screen.queryByText("CSA conditions")).toBeNull();
    expect(screen.queryByLabelText("Vegetable CSA")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Voucher preview" })).toBeNull();
    expect(api).not.toHaveBeenCalledWith("admin/vouchers/options");
    fireEvent.change(screen.getByLabelText("Maximum uses *"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "admin/vouchers/voucher",
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ usage_limit: 12 }) }),
      ),
    );
  },
);
