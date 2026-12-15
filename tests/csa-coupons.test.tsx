import { selectOption } from "@/tests/select-option";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { CSACouponEditor } from "@/components/csa-coupon-editor";
import { CSACouponList } from "@/components/csa-coupon-list";
import { api, apiEnvelope } from "@/lib/client-api";
import { couponDateTimeInput, couponDateTimeToApi, type AdminCoupon } from "@/lib/csa-coupons";

const navigation = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("@/lib/client-api", () => ({ api: vi.fn(), apiEnvelope: vi.fn() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  function navigate(href: string) {
    window.history.pushState(null, "", href);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  return {
    useRouter: () => ({ replace: navigation.replace, push: navigate, refresh: vi.fn() }),
    usePathname: () => "/csa-coupons",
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

const packageId = "24803641-2dce-4cac-8fc4-91e55f03e95f";
const priceOptionId = "a0c0313a-85df-4c29-930a-f19a05f3d8c4";

const coupon: AdminCoupon = {
  id: "34803641-2dce-4cac-8fc4-91e55f03e95f",
  code: "TETTRUNGTHU2026",
  discount_type: "fixed",
  discount_value: "600000.00",
  maximum_discount_amount: null,
  usage_limit: 100,
  used_count: 0,
  starts_at: "2026-09-01T00:00:00+07:00",
  expires_at: "2026-10-01T00:00:00+07:00",
  is_active: true,
  status: "active",
  package_ids: [packageId],
  price_option_ids: [priceOptionId],
  payment_types: ["installment"],
  installment_counts: [2],
  minimum_amount: null,
  scope: {
    packages: [{ id: packageId, name: "Vegetable CSA" }],
    price_options: [{ id: priceOptionId, package_id: packageId, duration_months: 6 }],
    payment_types: ["installment"],
    installment_counts: [2],
  },
  created_at: "2026-08-20T00:00:00+07:00",
  updated_at: "2026-08-20T00:00:00+07:00",
};

function showEditor(id?: string) {
  render(
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>
        <CSACouponEditor couponId={id} />
      </AdminQueryProvider>
    </AdminI18nProvider>,
  );
}

function mockEditorApi(item: AdminCoupon = coupon) {
  vi.mocked(api).mockResolvedValue(item);
}

it("never displays a voucher returned for a different ID", async () => {
  mockEditorApi();
  showEditor(packageId);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByDisplayValue(coupon.code)).not.toBeInTheDocument();
});

function chooseCouponDateTime(label: string, value: string) {
  const [date, time] = value.split("T");
  fireEvent.change(screen.getByLabelText(label), {
    target: { value: date.split("-").reverse().join("/") },
  });
  fireEvent.change(screen.getByLabelText(label === "Starts on *" ? "Start time" : "End time"), {
    target: { value: time },
  });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/csa-coupons");
});

describe("CSA coupon administration", () => {
  it("keeps coupon list filters and compact editor styles", async () => {
    vi.mocked(apiEnvelope).mockResolvedValue({
      data: [coupon],
      meta: { page: 1, page_size: 20, total: 1, pages: 1 },
    });
    render(
      <AdminI18nProvider initialLocale="en">
        <CSACouponList />
      </AdminI18nProvider>,
    );
    const announcement = screen.getByRole("status");
    const loadingList = announcement.closest("[data-list-paper]")!;
    const loadingScroll = loadingList.querySelector<HTMLElement>(
      '[role="region"][aria-hidden="true"]',
    );
    const loadingWidth = loadingScroll?.style.getPropertyValue("--table-min-width");
    expect(loadingWidth).toBe("calc(52.5rem * var(--mantine-scale))");
    expect(loadingScroll?.querySelectorAll("th")).toHaveLength(6);
    expect(loadingScroll?.querySelector("a, button, input, [tabindex]")).toBeNull();
    expect(screen.queryByRole("table", { name: "Vouchers" })).toBeNull();
    expect(await screen.findByText(coupon.code)).toBeVisible();
    const table = screen.getByRole("table", { name: "Vouchers" });
    const scroll = screen.getByRole("region", { name: "Vouchers" });
    expect(scroll).toHaveAttribute("tabindex", "0");
    expect(scroll).toContainElement(table);
    expect(scroll.style.getPropertyValue("--table-min-width")).toBe(loadingWidth);
    expect(scroll.closest("[data-list-paper]")).toBe(loadingList);
    expect(within(table).getAllByRole("columnheader")).toHaveLength(6);
    const footer = scroll.closest("[data-list-paper]")?.querySelector("footer") ?? null;
    expect(footer).toHaveTextContent("1 result");
    expect(scroll).not.toContainElement(footer);
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    expect(screen.getByRole("combobox", { name: "Filter status" })).toHaveClass(
      "mantine-Input-input",
    );
    expect(screen.getByRole("link", { name: coupon.code })).toHaveAttribute(
      "href",
      `/csa-coupons/${coupon.id}`,
    );
    expect(screen.getByRole("link", { name: "Create coupon" })).toHaveAttribute(
      "href",
      "/csa-coupons/new",
    );
    expect(screen.getByText("01/09/2026 – 30/09/2026")).toBeVisible();
    selectOption(screen.getByRole("combobox", { name: "Filter status" }), "inactive");
    expect(apiEnvelope).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() =>
      expect(vi.mocked(apiEnvelope).mock.lastCall?.[0]).toContain("status=inactive"),
    );
    const refresh = screen.getByRole("button", { name: "Refresh list" });
    await waitFor(() => expect(refresh).toBeEnabled());
    fireEvent.click(refresh);
    await waitFor(() => expect(apiEnvelope).toHaveBeenCalledTimes(3));
    expect(vi.mocked(apiEnvelope).mock.lastCall?.[0]).toContain("status=inactive");
  });

  it("renders the basic create form without conditions or preview", async () => {
    mockEditorApi();
    showEditor();
    expect(
      await screen.findByRole("heading", { name: "Create discount code" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Codes are saved in uppercase.")).toBeNull();
    expect(
      screen.queryByText("Changing the discount type clears this value to avoid mixing units."),
    ).toBeNull();
    expect(screen.queryByText("Coupons can be used once by default.")).toBeNull();
    const type = screen.getByRole("combobox", { name: "Discount type *" });
    expect(type).toHaveValue("Percent discount");
    expect(screen.getByLabelText("Maximum discount")).toBeVisible();
    expect(screen.getByLabelText("Maximum uses *")).toHaveValue("1");
    expect(screen.getByLabelText("Starts on *")).toHaveClass("mantine-Input-input");
    expect(screen.getByLabelText("Ends on *")).toHaveClass("mantine-Input-input");
    expect(screen.getByRole("button", { name: "Save coupon" })).toHaveClass("mantine-Button-root");
    expect(screen.getByRole("button", { name: "Choose start date" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Choose end date" })).toBeEnabled();
    expect(screen.getByLabelText("Start time")).toHaveAttribute("type", "time");
    expect(screen.getByLabelText("End time")).toHaveAttribute("type", "time");
    expect(screen.getByRole("button", { name: "Save coupon" })).toBeDisabled();
    expect(screen.queryByRole("heading", { name: "Applies to" })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByLabelText("Choose CSA packages *")).toBeNull();
    expect(screen.queryByText("Price preview")).toBeNull();
    expect(document.querySelectorAll("form")).toHaveLength(1);
    expect(screen.queryByText("CSA conditions")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Voucher preview" })).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it("explains invalid calendar dates and clears the error when corrected", async () => {
    mockEditorApi();
    showEditor();
    const date = await screen.findByLabelText("Starts on *");
    fireEvent.change(date, { target: { value: "31/02/2026" } });
    expect(screen.getByText("Choose a valid date and time.")).toBeVisible();
    fireEvent.change(date, { target: { value: "28/02/2026" } });
    expect(screen.queryByText("Choose a valid date and time.")).toBeNull();
  });

  it("enables saving only for a complete valid date-time range", async () => {
    mockEditorApi();
    showEditor();
    await screen.findByLabelText("Coupon code *");
    fireEvent.change(screen.getByLabelText("Coupon code *"), { target: { value: "AUTUMN" } });
    fireEvent.change(screen.getByLabelText("Discount value *"), { target: { value: "10" } });
    chooseCouponDateTime("Starts on *", "2026-09-30T10:00");
    expect(screen.getByRole("button", { name: "Save coupon" })).toBeDisabled();
    chooseCouponDateTime("Ends on *", "2026-09-29T23:59");
    expect(screen.getByText("The end date cannot be before the start date.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save coupon" })).toBeDisabled();

    chooseCouponDateTime("Ends on *", "2026-09-30T11:00");
    expect(screen.queryByText("The end date cannot be before the start date.")).toBeNull();
    expect(screen.getByRole("button", { name: "Save coupon" })).toBeEnabled();
    chooseCouponDateTime("Ends on *", "2026-09-30T10:00");
    expect(screen.getByText("The end time must follow the start time.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save coupon" })).toBeDisabled();
    chooseCouponDateTime("Ends on *", "2026-09-30T10:01");
    expect(screen.getByRole("button", { name: "Save coupon" })).toBeEnabled();
  });

  it("shows and saves an optional maximum discount only for percentage coupons", async () => {
    mockEditorApi();
    showEditor();
    await screen.findByLabelText("Coupon code *");
    const cap = screen.getByLabelText("Maximum discount");
    fireEvent.focus(cap);
    fireEvent.change(cap, { target: { value: "250000" } });
    expect(cap).toHaveValue("250000");
    fireEvent.change(screen.getByLabelText("Coupon code *"), { target: { value: "SPRING" } });
    fireEvent.change(screen.getByLabelText("Discount value *"), { target: { value: "10" } });
    chooseCouponDateTime("Starts on *", "2026-09-01T00:00");
    chooseCouponDateTime("Ends on *", "2026-09-30T23:59");
    fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("admin/vouchers", expect.anything()));
    const createCall = vi.mocked(api).mock.calls.find(([path]) => path === "admin/vouchers");
    expect(JSON.parse(String(createCall?.[1]?.body)).maximum_discount_amount).toBe("250000");
  });

  it("clears value on type change, formats money, and rejects letters or integer decimals", async () => {
    mockEditorApi();
    showEditor();
    const type = await screen.findByRole("combobox", { name: "Discount type *" });
    const limit = screen.getByLabelText("Maximum uses *");
    const minimum = screen.getByLabelText("Minimum order amount");
    const percent = screen.getByLabelText("Discount value *");
    fireEvent.change(percent, { target: { value: "12.5" } });
    expect(percent).toHaveValue("12.5");
    expect(fireEvent.paste(percent, { clipboardData: { getData: () => "12\n3" } })).toBe(false);
    expect(percent).toHaveValue("12.5");
    const cap = screen.getByLabelText("Maximum discount");
    fireEvent.change(cap, { target: { value: "200000" } });
    selectOption(type, "fixed");
    const value = screen.getByLabelText<HTMLInputElement>("Discount value *");
    expect(value).toHaveValue("");
    expect(value.closest(".mantine-TextInput-root")).toHaveTextContent("₫");
    expect(screen.queryByLabelText("Maximum discount")).toBeNull();
    fireEvent.focus(value);
    fireEvent.change(value, { target: { value: "1000000" } });
    expect(value).toHaveValue("1000000");
    fireEvent.change(value, { target: { value: "1000000e3" } });
    expect(value).toHaveValue("1000000");
    fireEvent.change(value, { target: { value: "1000000.5" } });
    expect(value).toHaveValue("1000000");
    fireEvent.blur(value);
    expect(value).toHaveValue("1.000.000");
    fireEvent.focus(value);
    expect(value).toHaveValue("1000000");
    value.select();
    fireEvent.paste(value, { clipboardData: { getData: () => "2.000.000" } });
    expect(value).toHaveValue("2000000");
    fireEvent.change(limit, { target: { value: "2.5" } });
    expect(limit).toHaveValue("1");
    expect(fireEvent.paste(limit, { clipboardData: { getData: () => "1\n2" } })).toBe(false);
    expect(limit).toHaveValue("1");
    fireEvent.change(minimum, { target: { value: "25abc" } });
    expect(minimum).toHaveValue("");
    expect(fireEvent.keyDown(limit, { key: "e" })).toBe(false);
    expect(fireEvent.keyDown(value, { key: "-" })).toBe(false);
    fireEvent.change(screen.getByLabelText("Coupon code *"), { target: { value: "FIXED-20" } });
    chooseCouponDateTime("Starts on *", "2026-09-01T00:00");
    chooseCouponDateTime("Ends on *", "2026-09-30T23:59");
    fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("admin/vouchers", expect.anything()));
    const createCall = vi.mocked(api).mock.calls.find(([path]) => path === "admin/vouchers");
    expect(JSON.parse(String(createCall?.[1]?.body)).discount_value).toBe("2000000");
  });

  it("keeps the full percentage input visible, marks values above 100 invalid, and allows editing them", async () => {
    mockEditorApi();
    showEditor();
    const value = await screen.findByLabelText("Discount value *");

    fireEvent.change(value, { target: { value: "1223" } });
    expect(value).toHaveValue("1223");
    expect(value).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Invalid discount value.")).toBeVisible();
    expect(fireEvent.keyDown(value, { key: "a" })).toBe(false);
    fireEvent.change(value, { target: { value: "12a23" } });
    expect(value).toHaveValue("1223");
    fireEvent.change(value, { target: { value: "122" } });
    expect(value).toHaveValue("122");
    fireEvent.change(value, { target: { value: "12" } });
    expect(value).toHaveValue("12");
    expect(value).toHaveAttribute("aria-invalid", "false");

    fireEvent.change(value, { target: { value: "100" } });
    expect(value).toHaveValue("100");
    fireEvent.change(value, { target: { value: "100.01" } });
    expect(value).toHaveValue("100.01");
    expect(value).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(value, { target: { value: "99.99" } });
    expect(value).toHaveValue("99.99");
    expect(value).toHaveAttribute("aria-invalid", "false");
  });

  it("validates date and time and creates with the backend default scope", async () => {
    mockEditorApi();
    showEditor();
    await screen.findByLabelText("Coupon code *");
    fireEvent.change(screen.getByLabelText("Coupon code *"), { target: { value: "autumn" } });
    fireEvent.change(screen.getByLabelText("Discount value *"), { target: { value: "10" } });
    chooseCouponDateTime("Starts on *", "2026-09-30T10:00");
    chooseCouponDateTime("Ends on *", "2026-09-30T09:00");
    fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
    expect(screen.getByText("The end time must follow the start time.")).toBeVisible();
    chooseCouponDateTime("Ends on *", "2026-09-30T11:30");
    fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        "admin/vouchers",
        expect.objectContaining({ method: "POST" }),
      ),
    );
    const call = vi.mocked(api).mock.calls.find(([path]) => path === "admin/vouchers");
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      code: "AUTUMN",
      starts_at: "2026-09-30T10:00:00+07:00",
      expires_at: "2026-09-30T11:30:00+07:00",
    });
    expect(couponDateTimeInput(coupon.expires_at)).toBe("2026-10-01T00:00");
    expect(couponDateTimeToApi("2026-09-01T09:30")).toBe("2026-09-01T09:30:00+07:00");
    expect(vi.mocked(api).mock.calls.some(([path]) => path === "admin/vouchers/preview")).toBe(
      false,
    );
  });

  it("keeps a restricted coupon scope when saving another field", async () => {
    mockEditorApi();
    showEditor(coupon.id);
    await screen.findByDisplayValue(coupon.code);
    expect(screen.queryByRole("heading", { name: "Applies to" })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.change(screen.getByLabelText("Maximum uses *"), { target: { value: "101" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `admin/vouchers/${coupon.id}`,
        expect.objectContaining({ method: "PATCH" }),
      ),
    );
    const call = vi
      .mocked(api)
      .mock.calls.find(
        ([path, init]) => path === `admin/vouchers/${coupon.id}` && init?.method === "PATCH",
      );
    const body = JSON.parse(String(call?.[1]?.body));
    expect(body.usage_limit).toBe(101);
    for (const key of ["package_ids", "price_option_ids", "payment_types", "installment_counts"])
      expect(body).not.toHaveProperty(key);
    expect(screen.getByDisplayValue(coupon.code)).toBeVisible();
    expect(api).not.toHaveBeenCalledWith("admin/vouchers/options");
  });

  it("sends plain integer money values without overriding backend scope defaults", async () => {
    mockEditorApi();
    showEditor();
    await screen.findByLabelText("Coupon code *");
    fireEvent.change(screen.getByLabelText("Coupon code *"), { target: { value: "  autumn  " } });
    selectOption(screen.getByRole("combobox", { name: "Discount type *" }), "fixed");
    const value = screen.getByLabelText("Discount value *");
    fireEvent.change(value, { target: { value: "1000000" } });
    fireEvent.change(screen.getByLabelText("Minimum order amount"), {
      target: { value: "2500000" },
    });
    chooseCouponDateTime("Starts on *", "2026-09-01T00:00");
    chooseCouponDateTime("Ends on *", "2026-09-30T23:59");
    fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("admin/vouchers", expect.anything()));
    const call = vi.mocked(api).mock.calls.find(([path]) => path === "admin/vouchers");
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      code: "AUTUMN",
      discount_type: "fixed",
      discount_value: "1000000",
      minimum_amount: "2500000",
      usage_limit: 1,
    });
    const body = JSON.parse(String(call?.[1]?.body));
    for (const key of ["package_ids", "price_option_ids", "payment_types", "installment_counts"])
      expect(body[key]).toEqual([]);
  });

  it("rejects a percentage above 100 before sending a create request", async () => {
    mockEditorApi();
    showEditor();
    await screen.findByLabelText("Coupon code *");
    fireEvent.change(screen.getByLabelText("Coupon code *"), { target: { value: "AUTUMN" } });
    fireEvent.change(screen.getByLabelText("Discount value *"), { target: { value: "100.01" } });
    chooseCouponDateTime("Starts on *", "2026-09-01T00:00");
    chooseCouponDateTime("Ends on *", "2026-09-30T23:59");
    fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
    expect(screen.getByText("Invalid discount value.")).toBeVisible();
    expect(api).not.toHaveBeenCalledWith("admin/vouchers", expect.anything());
  });

  it("omits unchanged historical fields when saving usage limit", async () => {
    mockEditorApi();
    showEditor(coupon.id);
    await screen.findByDisplayValue(coupon.code);
    fireEvent.change(screen.getByLabelText("Maximum uses *"), { target: { value: "101" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `admin/vouchers/${coupon.id}`,
        expect.objectContaining({ method: "PATCH" }),
      ),
    );
    const call = vi
      .mocked(api)
      .mock.calls.find(
        ([path, init]) => path === `admin/vouchers/${coupon.id}` && init?.method === "PATCH",
      );
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      usage_limit: 101,
    });
  });

  it("keeps used coupon history read only, updates only usage limit, and deactivates through a dialog", async () => {
    mockEditorApi({ ...coupon, used_count: 2 });
    showEditor(coupon.id);
    expect(await screen.findByDisplayValue(coupon.code)).toBeVisible();
    expect(screen.getByLabelText("Ends on *")).toHaveValue("01/10/2026");
    expect(screen.getByLabelText("End time")).toHaveValue("00:00");
    expect(screen.getByText("Uses so far: 2")).toBeVisible();
    expect(screen.getByLabelText("Discount value *")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Maximum uses *"), { target: { value: "1" } });
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(
      screen.getByText("The usage limit cannot be lower than the number already used."),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText("Maximum uses *"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `admin/vouchers/${coupon.id}`,
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ usage_limit: 3 }) }),
      ),
    );
    const deactivateButton = screen.getByRole("button", { name: "Deactivate" });
    await waitFor(() => expect(deactivateButton).toBeEnabled());
    fireEvent.click(deactivateButton);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `admin/vouchers/${coupon.id}/deactivate`,
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });

  it("localizes conflicts and retries reload without a duplicate create", async () => {
    let detailCalls = 0;
    vi.mocked(api).mockImplementation(async (path) => {
      if (path === "admin/vouchers") return coupon;
      if (path === `admin/vouchers/${coupon.id}`) {
        detailCalls += 1;
        if (detailCalls === 1) throw new Error("network_error");
        return coupon;
      }
      throw new Error("coupon_duplicate_code");
    });
    showEditor();
    await screen.findByLabelText("Coupon code *");
    fireEvent.change(screen.getByLabelText("Coupon code *"), { target: { value: "autumn" } });
    fireEvent.change(screen.getByLabelText("Discount value *"), { target: { value: "10" } });
    chooseCouponDateTime("Starts on *", "2026-09-01T00:00");
    chooseCouponDateTime("Ends on *", "2026-09-30T23:59");
    fireEvent.click(screen.getByRole("button", { name: "Save coupon" }));
    expect(await screen.findByText(/Saved, but the latest data/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Save coupon" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry reload" }));
    await waitFor(() => expect(detailCalls).toBe(2));
    expect(vi.mocked(api).mock.calls.filter(([path]) => path === "admin/vouchers")).toHaveLength(1);
  });
});
