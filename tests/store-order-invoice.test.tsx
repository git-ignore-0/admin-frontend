import { MantineProvider, Portal } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderInvoice } from "@/components/store-order-invoice";
import { StoreOrderPrintDialog } from "@/components/store-order-print-dialog";
import { getAdministrativeProvinces, getAdministrativeWards } from "@/lib/administrative-units";
import { buildOrderSheet, invoiceLineLabels } from "@/lib/store-order-invoice";
import { formatStoreMoney } from "@/lib/store-orders";
import type { StoreOrder } from "@/lib/types";
import {
  adminDeliveredStoreOrderFixture,
  coinOrderFields,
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

function expectTranslation(text: string, language: "vi" | "en") {
  const translation = screen.getByText(`(${text})`, { selector: "small" });
  expect(translation).toHaveAttribute("lang", language);
  expect(translation).toBeVisible();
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
  it("orders saved translations and removes duplicate or blank labels", () => {
    const line = {
      ...storeOrderFixture().lines[0],
      names: { vi: "Rau muống", en: "Water spinach" },
      unit_labels: { vi: "bó", en: "bunch" },
    };
    expect(invoiceLineLabels(line, "en")).toEqual({
      name: "Water spinach",
      secondaryName: "Rau muống",
      unit: "bunch",
      secondaryUnit: "bó",
    });
    expect(
      invoiceLineLabels(
        {
          ...line,
          names: { vi: "Rau muống", en: " " },
          unit_labels: { vi: "kg", en: " kg " },
        },
        "en",
      ),
    ).toEqual({ name: "Rau muống", unit: "kg" });
  });

  it("pairs refunded status and transfer labels in the selected order", () => {
    invoice(
      storeOrderFixture({
        status: "cancelled",
        payment_status: "refunded",
        payment_method: "bank_transfer",
      }),
      "en",
    );
    const title = screen.getByRole("heading", { name: "Invoice (Hóa đơn)" });
    expect(title.querySelector('small[lang="vi"]')).toHaveTextContent("Hóa đơn");
    expectTranslation("Đã hoàn tiền", "vi");
    expect(screen.getByText("Refunded").closest("dd")).toHaveTextContent("Refunded (Đã hoàn tiền)");
    expect(screen.getByText("Bank transfer").closest("dd")).toHaveTextContent(
      "Bank transfer (Chuyển khoản)",
    );
  });

  it("prints the delivery date only when the order has one", () => {
    const { unmount } = render(
      <StoreOrderInvoice
        order={storeOrderFixture({ delivery_date: "2026-12-20" })}
        locale="vi"
        location=""
      />,
    );
    expect(screen.getByText("Ngày giao").closest("dt")?.nextElementSibling).toHaveTextContent(
      "20/12/2026",
    );
    unmount();
    render(
      <StoreOrderInvoice
        order={storeOrderFixture({ delivery_date: null })}
        locale="vi"
        location=""
      />,
    );
    expect(screen.queryByText("Ngày giao")).toBeNull();
  });

  it("shows invoice number, seller, recipient, items, totals, logo and footer", () => {
    const order = storeOrderFixture();
    invoice(order);

    expect(screen.getByRole("heading", { name: "Hóa đơn (Invoice)" })).toBeVisible();
    expectTranslation("Recipient", "en");
    expectTranslation("Description", "en");
    expectTranslation("Total", "en");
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
    expect(
      plain(within(totals).getByText("Tạm tính").closest("th")?.nextElementSibling?.textContent),
    ).toBe(money(order.subtotal_vnd));
    expect(
      plain(
        within(totals).getByText("Phí giao hàng").closest("th")?.nextElementSibling?.textContent,
      ),
    ).toBe(money(order.shipping_fee_vnd));
    expect(
      plain(within(totals).getByText("Tổng cộng").closest("th")?.nextElementSibling?.textContent),
    ).toBe(money(order.total_vnd));
    expect(screen.queryByText(/VAT/)).not.toBeInTheDocument();
  });

  it("leaves a line removed while preparing off the invoice", () => {
    const base = storeOrderFixture();
    invoice(
      storeOrderFixture({
        lines: [
          base.lines[0],
          {
            ...base.lines[0],
            id: "55555555-5555-4555-8555-555555555555",
            name: "Cải ngọt",
            quantity: 0,
            cash_quantity: 0,
            cash_subtotal_vnd: "0",
          },
        ],
      }),
    );
    expect(screen.getByText("Rau muống")).toBeVisible();
    expect(screen.queryByText("Cải ngọt")).toBeNull();
  });

  it("prints the order's lines as they stand when the sheet is printed", () => {
    const [line] = storeOrderFixture().lines;
    const added = {
      ...line,
      id: "55555555-5555-4555-8555-555555555555",
      name: "Cải ngọt",
      quantity: 2,
      ordered_quantity: 0,
      ordered_cash_quantity: 0,
      ordered_cash_subtotal_vnd: "0",
    };
    const removed = {
      ...line,
      id: "66666666-6666-4666-8666-666666666666",
      name: "Mồng tơi",
      quantity: 0,
      cash_quantity: 0,
      cash_subtotal_vnd: "0",
    };
    const raised = {
      ...line,
      unit_size: "1.000",
      unit_label: "bó",
      quantity: 5,
      ordered_quantity: 3,
    };
    const rows = (status: StoreOrder["status"]) =>
      buildOrderSheet(
        storeOrderFixture({ status, lines: [raised, removed, added] }),
        "vi",
      ).rows.map((row) => [row.name, row.quantity]);
    expect(rows("preparing")).toEqual([
      ["Rau muống", "5 bó"],
      ["Cải ngọt", "2 × 0,5 kg"],
    ]);
    expect(rows("pending_delivery")).toEqual([
      ["Rau muống", "5 bó"],
      ["Cải ngọt", "2 × 0,5 kg"],
    ]);
  });

  it("has no discount row for an order without a code", () => {
    invoice(storeOrderFixture());
    expect(screen.queryByText(/Giảm giá/)).not.toBeInTheDocument();
  });

  it.each([
    ["vi", "Giảm giá (Discount)"],
    ["en", "Discount (Giảm giá)"],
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
            quota_units: 2,
          },
        ],
      }),
    );
    const row = screen.getByText("Rau muống").closest("tr")!;
    expect(plain(within(row).getAllByRole("cell").at(-1)?.textContent)).toBe(money("0"));
    expect(row).toHaveTextContent("Quyền lợi CSA (CSA benefits) 3 sản phẩm (items) 2 lượt (units)");
    expect(row).toHaveTextContent("Tính tiền (Charged) 0 sản phẩm (items)");
  });

  it("prints partial CSA usage once with English first", () => {
    const order = storeOrderFixture();
    Object.assign(order.lines[0], { quota_quantity: 2, quota_units: 1, cash_quantity: 1 });
    invoice(order, "en");
    const row = screen.getByText("Rau muống").closest("tr")!;
    expect(row).toHaveTextContent("CSA benefits (Quyền lợi CSA) 2 items (sản phẩm) 1 unit (lượt)");
    expectTranslation("Quyền lợi CSA", "vi");
    expectTranslation("lượt", "vi");
    expect(row).toHaveTextContent("Charged (Tính tiền) 1 item (sản phẩm)");
  });

  it("says a cancelled order gave its coins back", () => {
    invoice(
      storeOrderFixture({
        ...coinOrderFields,
        status: "cancelled",
        payment_status: "refunded",
        payment_method: "coins",
        prepared_at: "2026-10-31T09:50:00Z",
      }),
    );
    expect(screen.getByText("Đã hoàn xu")).toBeInTheDocument();
    expect(screen.getByText("Xu trả lại khách").closest("tr")).toHaveTextContent(/25\.000 xu$/u);
    expect(screen.queryByText("Đã dùng xu")).not.toBeInTheDocument();
  });

  it("prints the coins used and asks only for the rest", () => {
    invoice(storeOrderFixture({ ...coinOrderFields, status: "pending_delivery" }));
    const row = (label: string) => screen.getByText(label).closest("tr")!;
    expect(row("Tổng cộng")).toHaveTextContent(/105.000/);
    expect(row("Đã dùng xu")).toHaveTextContent("−25.000 xu");
    expect(row("Còn phải thu")).toHaveTextContent(/80.000/);
    expect(plain(document.querySelector("footer")!.textContent)).toContain(money("80000"));
  });

  it("prints no coin rows for other orders", () => {
    invoice(storeOrderFixture({ status: "pending_delivery" }));
    expect(screen.queryByText("Đã dùng xu")).not.toBeInTheDocument();
    expect(plain(document.querySelector("footer")!.textContent)).toContain(money("105000"));
  });

  it("prints the payment QR only while Core sends one", () => {
    invoice(adminDeliveredStoreOrderFixture({ status: "pending_delivery", payment_qr: qr }));
    expect(screen.getByRole("img", { name: "Mã QR chuyển khoản" })).toHaveAttribute(
      "src",
      expect.stringContaining("970436-123456789-qr_only.png"),
    );
    expectTranslation("Scan to pay", "en");
    expectTranslation("Transfer content", "en");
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
    ["vi", "Đã thanh toán", "Tổng cộng (Total)"],
    ["en", "Paid", "Total (Tổng cộng)"],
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

    expect(screen.getByText(label).closest("dt")?.nextElementSibling).toHaveTextContent(status);
    expect(screen.getByText(payment)).toBeVisible();
  });

  it.each([
    ["vi", "Trạng thái đơn hàng", "Trả hàng"],
    ["en", "Order status", "Returned"],
  ] as const)("marks a returned order on the %s invoice", (locale, label, status) => {
    invoice(storeOrderFixture({ status: "returned", payment_status: "not_required" }), locale);

    expect(screen.getByText(label).closest("dt")?.nextElementSibling).toHaveTextContent(status);
  });

  it("uses the selected invoice language independently of the order locale", () => {
    const order = storeOrderFixture({ locale: "en" });
    invoice(order, "vi");
    expect(screen.getByRole("heading", { name: "Hóa đơn (Invoice)" })).toBeVisible();
    cleanup();

    invoice(order, "en");
    expect(screen.getByRole("heading", { name: "Invoice (Hóa đơn)" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Recipient (Người nhận)" })).toBeVisible();
    expectTranslation("Người nhận", "vi");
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
        expect(screen.getByRole("heading", { name: "Hóa đơn (Invoice)" })).toBeVisible();
      } else {
        expect(invoice).toBeDisabled();
        sheet.focus();
        fireEvent.keyDown(sheet, { key: "ArrowRight" });
        expect(sheet).toHaveFocus();
        expect(screen.getByRole("heading", { name: "Phiếu đặt hàng" })).toBeVisible();
        expect(getAdministrativeProvinces).toHaveBeenCalled();
        expect(getAdministrativeWards).toHaveBeenCalled();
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

  it("uses the current weight on the sheet and removes the invoice from the print DOM", async () => {
    const order = storeOrderFixture({ status: "pending_delivery", payment_qr: qr });
    order.lines[0] = {
      ...order.lines[0],
      names: { vi: "Rau muống", en: "Water spinach" },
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
    expect(screen.getByRole("cell", { name: "8 kg" })).toBeVisible();
    expect(screen.getByRole("article")).toHaveTextContent(order.reference_code);
    expect(dialog.querySelectorAll("article")).toHaveLength(1);
    expect(dialog.querySelectorAll("table")).toHaveLength(1);
    expect(dialog.querySelectorAll("img")).toHaveLength(1);
    expect(dialog).toHaveTextContent("Water spinach");
    expect(dialog).toHaveTextContent("Nguyễn An");
    expect(dialog).toHaveTextContent("Đường Vườn, Phường Bến Nghé, Thành phố Hồ Chí Minh");
    expect(dialog).not.toHaveTextContent(/Rau muống|10 kg|Total/);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Phiếu đặt hàng" }), { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: "Invoice (Hóa đơn)" })).toBeVisible();
    expect(screen.getByRole("cell", { name: "8 kg" })).toBeVisible();
  });

  it("waits for address names before printing the sheet", () => {
    vi.mocked(getAdministrativeProvinces).mockReturnValue(new Promise(() => {}));
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(dialogView());
    expect(screen.getByRole("button", { name: "In" })).toBeDisabled();
    fireEvent.click(screen.getByRole("tab", { name: "Phiếu đặt hàng" }));
    const button = screen.getByRole("button", { name: "In" });
    expect(button).toBeDisabled();
    expect(print).not.toHaveBeenCalled();
  });

  it("removes the invoice if an open order becomes ineligible", () => {
    const { rerender } = render(dialogView());
    expect(screen.getByRole("heading", { name: "Hóa đơn (Invoice)" })).toBeVisible();
    rerender(dialogView(storeOrderFixture({ status: "cancelled" })));
    expect(screen.getByRole("tab", { name: "Hóa đơn bán hàng" })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Phiếu đặt hàng" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Hóa đơn (Invoice)" })).toBeNull();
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
    const row = screen.getByText("Water spinach").closest("tr")!;
    expect(within(row).getAllByRole("cell")).toHaveLength(4);
    expect(row).toHaveTextContent("Water spinach (Rau muống)");
    expect(row).toHaveTextContent("1 bunch (bó)");
    expectTranslation("Rau muống", "vi");
    expectTranslation("bó", "vi");
    expect(screen.getByRole("heading", { name: "Invoice (Hóa đơn)" })).toBeVisible();
    expect(await screen.findByText("Ben Nghe Ward, Ho Chi Minh City")).toBeVisible();
    expect(screen.getByRole("button", { name: "In" })).toBeEnabled();

    fireEvent.click(screen.getByRole("radio", { name: "Tiếng Việt" }));
    expect(screen.getByRole("heading", { name: "Hóa đơn (Invoice)" })).toBeVisible();
    expect(screen.getByText("Rau muống")).toBeVisible();
    expect(row).toHaveTextContent("Rau muống (Water spinach)");
    expect(row).toHaveTextContent("1 bó (bunch)");
    fireEvent.click(screen.getByRole("tab", { name: "Phiếu đặt hàng" }));
    expect(screen.getByRole("article")).toHaveTextContent("Rau muống");
    expect(screen.getByRole("article")).not.toHaveTextContent(/Water spinach|bunch/);
    fireEvent.click(screen.getByRole("tab", { name: "Hóa đơn bán hàng" }));
    expect(screen.getByRole("heading", { name: "Hóa đơn (Invoice)" })).toBeVisible();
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
