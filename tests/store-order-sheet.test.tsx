import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StoreOrderSheet } from "@/components/store-order-sheet";
import { buildOrderSheet } from "@/lib/store-order-invoice";
import { discountedOrderFields, storeOrderFixture } from "@/tests/store-orders-fixture";

afterEach(cleanup);

describe("Store order sheet data", () => {
  it("keeps the original weight and full CSA quantity in the saved line order", () => {
    const [line] = storeOrderFixture().lines;
    const order = storeOrderFixture({
      reference_code: "SO261212AB123",
      lines: [
        {
          ...line,
          id: "weight",
          name: "Cà chua",
          sale_mode: "weight",
          ordered_quantity: 10000,
          quantity: 8000,
          ordered_cash_quantity: 10000,
          cash_quantity: 8000,
        },
        {
          ...line,
          id: "csa",
          unit_size: "1.000",
          unit_label: "bó",
          ordered_quantity: 10,
          quantity: 10,
          ordered_quota_quantity: 10,
          quota_quantity: 10,
          quota_units: 10,
          ordered_cash_quantity: 0,
          cash_quantity: 0,
          ordered_cash_subtotal_vnd: "0",
          cash_subtotal_vnd: "0",
        },
      ],
    });

    expect(buildOrderSheet(order, "vi")).toStrictEqual({
      referenceCode: "SO261212AB123",
      recipient: { name: "Nguyễn An", phone: "0901234567", address: "1 Đường Vườn" },
      rows: [
        { id: "weight", name: "Cà chua", quantity: "10 kg" },
        { id: "csa", name: "Rau muống", quantity: "10 bó" },
      ],
    });
  });

  it.each([
    ["vi", "Cà rốt", "1,25 kg", "3 × 0,5 kg"],
    ["en", "Carrots", "1.25 kg", "3 × 0.5 kg"],
  ] as const)("formats weights and pack sizes in %s", (locale, name, weight, packs) => {
    const [line] = storeOrderFixture().lines;
    const order = storeOrderFixture({
      lines: [
        { ...line, id: "weight", sale_mode: "weight", ordered_quantity: 1250, quantity: 1250 },
        { ...line, id: "packs", names: { vi: "Cà rốt", en: "Carrots" }, unit_size: "0.500" },
      ],
    });

    expect(buildOrderSheet(order, locale).rows).toEqual([
      { id: "weight", name: "Rau muống", quantity: weight },
      { id: "packs", name, quantity: packs },
    ]);
  });

  it("uses saved product and unit labels when the requested translations are unavailable", () => {
    const [line] = storeOrderFixture().lines;
    const order = storeOrderFixture({
      lines: [
        {
          ...line,
          id: "missing",
          names: { vi: "Other product" },
          unit_labels: {},
          unit_size: "1.000",
          unit_label: "bó",
        },
        {
          ...line,
          id: "blank",
          names: { en: "" },
          unit_labels: { vi: "bó", en: "bunch" },
          unit_size: "1.000",
        },
      ],
    });

    expect(buildOrderSheet(order, "en").rows).toEqual([
      { id: "missing", name: "Rau muống", quantity: "3 bó" },
      { id: "blank", name: "Rau muống", quantity: "3 bunch" },
    ]);
  });
});

const recipientLabels = {
  vi: ["Người nhận", "Số điện thoại", "Địa chỉ"],
  en: ["Recipient", "Phone number", "Address"],
};

describe("Store order sheet", () => {
  it.each([
    ["vi", "Phiếu đặt hàng", "Mã đơn hàng", ["STT", "Sản phẩm", "Số lượng"], "3 × 0,5 kg"],
    ["en", "Order Sheet", "Order number", ["No.", "Product", "Quantity"], "3 × 0.5 kg"],
  ] as const)(
    "prints only the order identity and requested items in %s",
    (locale, title, label, columns, quantity) => {
      const order = storeOrderFixture({
        ...discountedOrderFields,
        admin_note: "Customer requested evening delivery",
        payment_method: "bank_transfer",
        payment_qr: {
          bank_bin: "970436",
          bank_name: "Vietcombank",
          account_number: "123456789",
          account_name: "NATURAL FARMING VIETNAM",
          amount_vnd: 96000,
          transfer_content: "NFV-STORE-001",
          qr_payload: {
            acqId: "970436",
            accountNo: "123456789",
            accountName: "NATURAL FARMING VIETNAM",
            amount: 96000,
            addInfo: "NFV-STORE-001",
          },
        },
      });
      render(
        <StoreOrderSheet
          data={buildOrderSheet(order, locale, "Phường 1, TP HCM")}
          locale={locale}
        />,
      );

      const article = screen.getByRole("article");
      expect(article).toHaveAttribute("lang", locale);
      expect(within(article).getByRole("heading", { name: title })).toBeVisible();
      expect(within(article).getByText(label).nextElementSibling).toHaveTextContent(
        "NFV-STORE-001",
      );
      expect(article.querySelectorAll("img")).toHaveLength(1);
      expect(within(article).getByRole("img", { name: "Natural Farming Vietnam" })).toHaveAttribute(
        "src",
        "/images/logo-horizontal.png",
      );
      const table = within(article).getByRole("table");
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((cell) => cell.textContent),
      ).toEqual(columns);
      expect(
        within(table)
          .getAllByRole("cell")
          .map((cell) => cell.textContent),
      ).toEqual(["1", "Rau muống", quantity]);
      expect(article.textContent).toBe(
        [
          title,
          label,
          "NFV-STORE-001",
          recipientLabels[locale][0],
          "Nguyễn An",
          recipientLabels[locale][1],
          "0901234567",
          recipientLabels[locale][2],
          "1 Đường Vườn, Phường 1, TP HCM",
          ...columns,
          "1",
          "Rau muống",
          quantity,
        ].join(""),
      );
      expect(article.querySelector("footer")).toBeNull();
    },
  );
});
