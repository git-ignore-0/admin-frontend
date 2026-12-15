import { MantineProvider, Portal } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderInvoice } from "@/components/store-order-invoice";
import { StoreOrderPrintDialog } from "@/components/store-order-print-dialog";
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

function dialogView(order = adminDeliveredStoreOrderFixture(), onClose = vi.fn()) {
  return (
    <AdminQueryProvider>
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderPrintDialog order={order} opener={null} onClose={onClose} />
      </AdminI18nProvider>
    </AdminQueryProvider>
  );
}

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

describe("Store order print dialog", () => {
  it.each([
    ["pending_review", null, false],
    ["preparing", null, false],
    ["pending_delivery", "2026-10-31T09:00:00Z", true],
    ["shipping", "2026-10-31T09:00:00Z", true],
    ["delivered", null, true],
    ["completed", null, true],
    ["cancelled", null, false],
    ["cancelled", "invalid", false],
    ["cancelled", "2026-10-31T09:00:00Z", true],
  ] as const)(
    "offers the right documents for %s with prepared_at %s",
    (status, prepared_at, eligible) => {
      render(dialogView(storeOrderFixture({ status, prepared_at })));
      const tabs = within(screen.getByRole("tablist", { name: "Mẫu in" }));
      const sheet = tabs.getByRole("tab", { name: "Phiếu đặt hàng" });
      const invoice = tabs.getByRole("tab", { name: "Hóa đơn bán hàng" });
      expect(sheet).toBeEnabled();
      expect(sheet).toHaveAttribute("aria-selected", String(!eligible));
      expect(invoice).toHaveAttribute("aria-selected", String(eligible));
      if (eligible) {
        expect(invoice).toBeEnabled();
        expect(screen.getByRole("heading", { name: "Hóa đơn" })).toBeVisible();
      } else {
        expect(invoice).toBeDisabled();
        sheet.focus();
        fireEvent.keyDown(sheet, { key: "ArrowRight" });
        expect(sheet).toHaveFocus();
        expect(screen.getByRole("heading", { name: "Phiếu đặt hàng" })).toBeVisible();
        expect(getAdministrativeProvinces).not.toHaveBeenCalled();
        expect(getAdministrativeWards).not.toHaveBeenCalled();
      }
    },
  );

  it("resets the outer scroll position when the whole short dialog scrolls", () => {
    render(dialogView());
    const dialog = screen.getByRole("dialog");
    dialog.scrollTop = 250;
    fireEvent.click(screen.getByRole("tab", { name: "Phiếu đặt hàng" }));
    expect(dialog.scrollTop).toBe(0);
  });

  it("keeps both tab targets available and the inactive panel empty", () => {
    render(dialogView());
    const sheet = screen.getByRole("tab", { name: "Phiếu đặt hàng" });
    const invoice = screen.getByRole("tab", { name: "Hóa đơn bán hàng" });
    const sheetPanel = document.getElementById(sheet.getAttribute("aria-controls")!);
    const invoicePanel = document.getElementById(invoice.getAttribute("aria-controls")!);
    expect(sheetPanel).toHaveAttribute("aria-labelledby", sheet.id);
    expect(invoicePanel).toHaveAttribute("aria-labelledby", invoice.id);
    expect(sheetPanel).toBeEmptyDOMElement();
    expect(invoicePanel).toContainElement(screen.getByRole("article"));

    fireEvent.click(sheet);
    expect(sheetPanel).toContainElement(screen.getByRole("article"));
    expect(invoicePanel).toBeInTheDocument();
    expect(invoicePanel).toBeEmptyDOMElement();
  });

  it("uses the original weight on the sheet and removes the invoice from the print DOM", async () => {
    const order = storeOrderFixture({ status: "pending_delivery", payment_qr: qr });
    order.lines[0] = {
      ...order.lines[0],
      sale_mode: "weight",
      price_basis_quantity: 1000,
      ordered_quantity: 10000,
      quantity: 8000,
    };
    render(dialogView(order));
    const dialog = screen.getByRole("dialog", { name: "In đơn hàng" });
    const body = document.getElementById(dialog.getAttribute("aria-describedby")!)!;
    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    expect(await screen.findByText("Phường Bến Nghé, Thành phố Hồ Chí Minh")).toBeVisible();
    expect(screen.getByRole("cell", { name: "8 kg" })).toBeVisible();
    expect(screen.getByRole("img", { name: "Bank transfer QR code" })).toBeVisible();
    expect(screen.getByRole("article")).toHaveTextContent(order.reference_code);
    body.scrollTop = 250;
    fireEvent.click(screen.getByRole("tab", { name: "Phiếu đặt hàng" }));
    expect(body.scrollTop).toBe(0);
    expect(screen.getByRole("radio", { name: "English" })).toBeChecked();
    expect(screen.getByRole("heading", { name: "Order Sheet" })).toBeVisible();
    expect(screen.getByRole("cell", { name: "10 kg" })).toBeVisible();
    expect(screen.getByRole("article")).toHaveTextContent(order.reference_code);
    expect(dialog.querySelectorAll("article")).toHaveLength(1);
    expect(dialog.querySelectorAll("table")).toHaveLength(1);
    expect(dialog.querySelectorAll("img")).toHaveLength(1);
    expect(dialog).not.toHaveTextContent(/8 kg|Nguyễn An|Đường Vườn|Bến Nghé|Total/);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Phiếu đặt hàng" }), { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: "Invoice" })).toBeVisible();
    expect(screen.getByRole("cell", { name: "8 kg" })).toBeVisible();
  });

  it("prints the sheet immediately while the invoice is waiting for address names", () => {
    vi.mocked(getAdministrativeProvinces).mockReturnValue(new Promise(() => {}));
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(dialogView());
    expect(screen.getByRole("button", { name: "In" })).toBeDisabled();
    fireEvent.click(screen.getByRole("tab", { name: "Phiếu đặt hàng" }));
    const button = screen.getByRole("button", { name: "In" });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(print).toHaveBeenCalledOnce();
  });

  it("removes the invoice if an open order becomes ineligible", () => {
    const { rerender } = render(dialogView());
    expect(screen.getByRole("heading", { name: "Hóa đơn" })).toBeVisible();
    rerender(dialogView(storeOrderFixture({ status: "cancelled" })));
    expect(screen.getByRole("tab", { name: "Hóa đơn bán hàng" })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Phiếu đặt hàng" })).toBeVisible();
    expect(screen.queryByText("Nguyễn An")).toBeNull();
  });

  it("switches the invoice language while keeping the dialog in Vietnamese", async () => {
    const order = adminDeliveredStoreOrderFixture();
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
    render(dialogView(adminDeliveredStoreOrderFixture()));

    expect(screen.getByText("1 Đường Vườn")).toBeVisible();
    expect(await screen.findByText("Phường Bến Nghé, Thành phố Hồ Chí Minh")).toBeVisible();
    expect(screen.queryByText(/Mã phường|26734/)).toBeNull();
    const button = await screen.findByRole("button", { name: "In" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(print).toHaveBeenCalledOnce();
  });

  it("falls back to the saved code for an obsolete province", async () => {
    const order = adminDeliveredStoreOrderFixture();
    order.shipping_address.province_code = "00";
    render(dialogView(order));
    expect(await screen.findByText("26734, 00")).toBeVisible();
  });

  it("renders the invoice, prints with window.print and closes", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const onClose = vi.fn();
    render(dialogView(adminDeliveredStoreOrderFixture(), onClose));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Rau muống")).toBeVisible();
    const preview = within(dialog).getByRole("article").parentElement;
    const button = within(dialog).getByRole("button", { name: "In" });
    const actions = button.closest("footer");
    expect(actions).toContainElement(within(dialog).getByRole("radio", { name: "English" }));
    expect(within(dialog).queryByRole("heading", { name: "In đơn hàng" })).toBeNull();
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
