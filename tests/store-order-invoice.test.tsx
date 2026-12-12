import { MantineProvider, Portal } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderInvoice } from "@/components/store-order-invoice";
import { StoreOrderInvoiceDialog } from "@/components/store-order-invoice-dialog";
import { getAdministrativeProvinces, getAdministrativeWards } from "@/lib/administrative-units";
import { formatStoreMoney } from "@/lib/store-orders";
import type { StoreOrder } from "@/lib/types";
import {
  adminDeliveredStoreOrderFixture,
  discountedOrderFields,
  storeOrderFixture,
} from "@/tests/store-orders-fixture";

vi.mock("@/lib/administrative-units", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/administrative-units")>()),
  getAdministrativeProvinces: vi.fn(),
  getAdministrativeWards: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/store-orders",
}));

beforeEach(() => {
  vi.mocked(getAdministrativeProvinces).mockResolvedValue([
    { code: "79", name: "Thành phố Hồ Chí Minh" },
  ]);
  vi.mocked(getAdministrativeWards).mockResolvedValue([{ code: "26734", name: "Phường Bến Nghé" }]);
});

afterEach(() => {
  vi.mocked(getAdministrativeProvinces).mockReset();
  vi.mocked(getAdministrativeWards).mockReset();
  cleanup();
  vi.unstubAllGlobals();
});

// Intl currency output uses non-breaking spaces; compare with plain spaces.
const plain = (value: string | null | undefined) => (value ?? "").replace(/\s/gu, " ");
const money = (value: string) => plain(formatStoreMoney(value, "vi"));

function invoice(order: StoreOrder, locale: "vi" | "en" = "vi") {
  return render(<StoreOrderInvoice order={order} locale={locale} location="" />);
}

function dialogView(order = storeOrderFixture(), onClose = vi.fn()) {
  return (
    <AdminQueryProvider>
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderInvoiceDialog order={order} opener={null} onClose={onClose} />
      </AdminI18nProvider>
    </AdminQueryProvider>
  );
}

describe("Store order invoice", () => {
  it("shows invoice number, seller, recipient, items, totals, logo and footer", () => {
    const order = storeOrderFixture();
    invoice(order);

    expect(screen.getByRole("heading", { name: "Hóa đơn" })).toBeVisible();
    expect(screen.getByText(order.reference_code)).toBeVisible();
    expect(screen.getByRole("contentinfo")).toHaveTextContent(order.reference_code);
    expect(screen.getByText("Natural Farming Vietnam")).toBeVisible();
    expect(screen.getByText("Nguyễn An")).toBeVisible();
    expect(screen.getByText("0901234567")).toBeVisible();
    expect(screen.getByText("Rau muống")).toBeVisible();
    expect(screen.getByRole("img", { name: "Natural Farming Vietnam" })).toHaveAttribute(
      "src",
      expect.stringContaining("logo-horizontal.png"),
    );
    const totals = screen.getAllByRole("table")[1];
    expect(plain(within(totals).getByText("Tạm tính").nextElementSibling?.textContent)).toBe(
      money(order.subtotal_vnd),
    );
    expect(plain(within(totals).getByText("Phí giao hàng").nextElementSibling?.textContent)).toBe(
      money(order.shipping_fee_vnd),
    );
    expect(plain(within(totals).getByText("Tổng cộng").nextElementSibling?.textContent)).toBe(
      money(order.total_vnd),
    );
    expect(screen.queryByText(/VAT/)).not.toBeInTheDocument();
  });

  it("has no discount row for an order without a code", () => {
    invoice(storeOrderFixture());
    expect(screen.queryByText(/Giảm giá/)).not.toBeInTheDocument();
  });

  it.each([
    ["vi", "Giảm giá"],
    ["en", "Discount"],
  ] as const)("shows the discount without the coupon code in %s", (locale, label) => {
    invoice(storeOrderFixture(discountedOrderFields), locale);
    expect(screen.getByRole("article")).not.toHaveTextContent("SALE10");
    const discount = screen.getByRole("rowheader", { name: label });
    expect(plain(discount.nextElementSibling?.textContent)).toBe(
      `−${plain(formatStoreMoney("9000", locale))}`,
    );
  });

  it("explains the quantities on a fully quota-paid line", () => {
    const base = storeOrderFixture();
    invoice(
      storeOrderFixture({
        lines: [
          {
            ...base.lines[0],
            cash_subtotal_vnd: "0",
            cash_quantity: 0,
            quota_quantity: 3,
            quota_units: 3,
          },
        ],
      }),
    );
    const row = screen.getByText("Rau muống").closest("tr")!;
    expect(plain(within(row).getAllByRole("cell").at(-1)?.textContent)).toBe(money("0"));
    expect(row).toHaveTextContent("Quyền lợi CSA: 3 sản phẩm · 3 lượt");
    expect(row).toHaveTextContent("Tính tiền: 0 sản phẩm");
  });

  it("prints the payment QR only while Core sends one", () => {
    const qr = {
      bank_bin: "970436",
      bank_name: "Vietcombank",
      account_number: "123456789",
      account_name: "NATURAL FARMING VIETNAM",
      amount_vnd: 105000,
      transfer_content: "SO261209AB12CD34",
      qr_payload: {
        acqId: "970436",
        accountNo: "123456789",
        accountName: "NATURAL FARMING VIETNAM",
        amount: 105000,
        addInfo: "SO261209AB12CD34",
      },
    };
    invoice(adminDeliveredStoreOrderFixture({ status: "pending_delivery", payment_qr: qr }));
    expect(screen.getByRole("img", { name: "Mã QR chuyển khoản" })).toHaveAttribute(
      "src",
      expect.stringContaining("970436-123456789-qr_only.png"),
    );
    expect(screen.getByText(/SO261209AB12CD34/)).toBeVisible();
    // The brand mark is overlaid on the code, as on the website's payment QR.
    expect(document.querySelector('img[src="/images/logo-mark.png"]')).not.toBeNull();
    // Dragging or saving the code must not expose the provider image with its own logo.
    expect(screen.getByRole("img", { name: "Mã QR chuyển khoản" })).toHaveAttribute(
      "draggable",
      "false",
    );
  });

  it("prints no QR for an order that needs none", () => {
    invoice(adminDeliveredStoreOrderFixture({ status: "completed", payment_status: "received" }));
    expect(screen.queryByRole("img", { name: "Mã QR chuyển khoản" })).not.toBeInTheDocument();
  });

  it.each([
    ["vi", "Đã thanh toán", "Tổng cộng"],
    ["en", "Paid", "Total"],
  ] as const)(
    "keeps the paid %s total in the summary without a second heading",
    (locale, paid, total) => {
      invoice(
        adminDeliveredStoreOrderFixture({
          status: "completed",
          payment_status: "received",
          payment_method: "cash",
          payment_received_at: "2026-10-29T10:00:00Z",
        }),
        locale,
      );

      expect(screen.getByText(paid)).toBeVisible();
      expect(screen.getByRole("rowheader", { name: total })).toBeVisible();
      expect(
        screen.queryByText(/Tổng đơn hàng:|Order total:|Tổng phải trả:/),
      ).not.toBeInTheDocument();
    },
  );

  it.each([
    ["vi", "Trạng thái đơn hàng", "Đã hủy", "Chưa thanh toán"],
    ["en", "Order status", "Cancelled", "Not paid yet"],
  ] as const)("marks a cancelled order on the %s invoice", (locale, label, status, payment) => {
    invoice(storeOrderFixture({ status: "cancelled", payment_status: "unconfirmed" }), locale);

    expect(screen.getByText(label).nextElementSibling).toHaveTextContent(status);
    expect(screen.getByText(payment)).toBeVisible();
  });

  it("uses the selected invoice language independently of the order locale", () => {
    const order = storeOrderFixture({ locale: "en" });
    invoice(order, "vi");
    expect(screen.getByRole("heading", { name: "Hóa đơn" })).toBeVisible();
    cleanup();

    invoice(order, "en");
    expect(screen.getByRole("heading", { name: "Invoice" })).toBeVisible();
    expect(screen.getByText("Bill to")).toBeVisible();
  });

  it("keeps the saved name when the requested translation is missing", () => {
    const order = storeOrderFixture();
    order.lines[0].names = { vi: "Rau muống" };
    order.lines[0].unit_labels = {};
    invoice(order, "en");
    expect(screen.getByText("0.5 kg")).toBeVisible();
    expect(screen.getByText("Rau muống")).toBeVisible();
  });

  it.each(["vi", "en"] as const)(
    "prints the saved CSA name in %s when its language is unknown",
    (locale) => {
      const order = storeOrderFixture({ source: "csa_round" });
      order.lines[0].names = {};
      order.lines[0].unit_labels = { vi: "kg", en: "kg" };
      invoice(order, locale);
      expect(screen.getByText("Rau muống")).toBeVisible();
      expect(screen.getByText("0.5 kg")).toBeVisible();
    },
  );

  it("omits unset seller fields", () => {
    const order = storeOrderFixture();
    invoice(order);
    expect(screen.getByText(order.shipping_address.address)).toBeVisible();
    expect(screen.queryByText(/null|undefined/)).not.toBeInTheDocument();
  });
});

describe("Store order invoice dialog", () => {
  it("switches the invoice language while keeping the dialog in Vietnamese", async () => {
    const order = storeOrderFixture();
    order.lines[0].names = { vi: "Rau muống", en: "Water spinach" };
    order.lines[0].unit_size = "1";
    order.lines[0].unit_label = "bó";
    order.lines[0].unit_labels = { vi: "bó", en: "bunch" };
    render(dialogView(order));
    expect(screen.getByRole("radio", { name: "Tiếng Việt" })).toBeChecked();
    await screen.findByText("Phường Bến Nghé, Thành phố Hồ Chí Minh");
    vi.mocked(getAdministrativeProvinces).mockResolvedValue([
      { code: "79", name: "Ho Chi Minh City" },
    ]);
    vi.mocked(getAdministrativeWards).mockResolvedValue([{ code: "26734", name: "Ben Nghe Ward" }]);

    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    expect(screen.getByRole("article")).toHaveAttribute("lang", "en");
    expect(screen.getByText("Water spinach")).toBeVisible();
    expect(screen.getByText("1 bunch")).toBeVisible();
    expect(screen.getByText("0901234567")).toBeVisible();
    expect(screen.getByRole("article")).not.toHaveTextContent("+84");
    expect(order.shipping_address.phone_number).toBe("+84901234567");
    expect(screen.queryByText("Rau muống")).toBeNull();
    expect(screen.getByRole("heading", { name: "Invoice" })).toBeVisible();
    expect(await screen.findByText("Ben Nghe Ward, Ho Chi Minh City")).toBeVisible();
    expect(screen.getByRole("button", { name: "In" })).toBeEnabled();

    fireEvent.click(screen.getByRole("radio", { name: "Tiếng Việt" }));
    expect(screen.getByRole("heading", { name: "Hóa đơn" })).toBeVisible();
    expect(screen.getByText("Rau muống")).toBeVisible();
    expect(screen.getByText("1 bó")).toBeVisible();
    expect(screen.getByText("Phường Bến Nghé, Thành phố Hồ Chí Minh")).toBeVisible();
  });

  it("prints the ward and province names once they are known, not their codes", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(dialogView(storeOrderFixture()));

    expect(screen.getByText("1 Đường Vườn")).toBeVisible();
    expect(await screen.findByText("Phường Bến Nghé, Thành phố Hồ Chí Minh")).toBeVisible();
    expect(screen.queryByText(/Mã phường|26734/)).toBeNull();
    const button = await screen.findByRole("button", { name: "In" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(print).toHaveBeenCalledOnce();
  });

  it("falls back to the saved code for an obsolete province", async () => {
    const order = storeOrderFixture();
    order.shipping_address.province_code = "00";
    render(dialogView(order));
    expect(await screen.findByText("26734, 00")).toBeVisible();
  });

  it("renders the invoice, prints with window.print and closes", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const onClose = vi.fn();
    render(dialogView(storeOrderFixture(), onClose));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Rau muống")).toBeVisible();
    const preview = within(dialog).getByRole("article").parentElement;
    const button = within(dialog).getByRole("button", { name: "In" });
    const actions = button.closest("footer");
    expect(actions).toBeInTheDocument();
    expect(within(dialog).queryByText("Đóng")).not.toBeInTheDocument();
    expect(preview).not.toContainElement(actions);
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(print).toHaveBeenCalledOnce();
    fireEvent.click(within(dialog).getByRole("button", { name: "Đóng" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("gives the invoice a dedicated print portal alongside the shared portal", () => {
    const { unmount } = render(
      <MantineProvider env="default">
        <Portal>
          <span>Thông báo Admin</span>
        </Portal>
        {dialogView()}
      </MantineProvider>,
    );

    const portal = document.querySelector("body > .store-order-invoice-portal");
    expect(portal).toContainElement(screen.getByRole("dialog"));
    expect(portal).not.toContainElement(screen.getByText("Thông báo Admin"));
    unmount();
    expect(portal).not.toBeInTheDocument();
  });
});
