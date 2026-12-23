import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import {
  StoreOrderAmounts,
  StoreOrderCreatePricing,
  StoreOrderCreateProducts,
  StoreOrderProspectiveStatus,
} from "@/components/store-order-create-products";
import type { StoreOrderInitialStatus, StoreOrderQuote } from "@/lib/admin-store-order-api";
import {
  blankStoreOrderDraft,
  validateStoreOrderDraft,
  type StoreOrderDraft,
} from "@/lib/store-order-draft";
import { formatStoreMoney } from "@/lib/store-orders";
import type { StoreProduct } from "@/lib/types";
import { deferred } from "@/tests/deferred";
import { receivedFarmId } from "@/tests/stock-receipt-dialog-mock";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
// The dialog has its own tests; here only what the line hands it and does with its answer.
vi.mock("@/components/stock-receipt-dialog", () => import("@/tests/stock-receipt-dialog-mock"));

afterEach(cleanup);

const product: StoreProduct = {
  id: "11111111-1111-4111-8111-111111111111",
  category_id: "33333333-3333-4333-8333-333333333333",
  category_slug: "vegetables",
  sku: "TOMATO",
  slug: "tomato",
  unit_size: "1.500",
  unit_label_vi: "kg",
  unit_label_en: "kg",
  retail_price_vnd: "45000",
  csa_quota_group_id: null,
  csa_quota_group: null,
  csa_quota_cost: 0,
  primary_image_id: null,
  primary_image: null,
  status: "active",
  translations: [{ locale: "en", name: "Tomato", description: "", short_description: "" }],
  created_at: "2026-10-31T10:00:00Z",
  updated_at: "2026-10-31T10:00:00Z",
};

const farmA = "55555555-5555-4555-8555-555555555555";
// The Farm the mocked receipt answers with.
const farmB = receivedFarmId;
const suggestion = {
  lines: [
    {
      product_id: product.id,
      farm_id: null,
      farms: [
        { farm_id: farmA, farm_name: "Farm A", available_quantity: 20 },
        { farm_id: farmB, farm_name: "Farm B", available_quantity: 3 },
      ],
      suggested_farm_id: farmA,
    },
  ],
} as unknown as StoreOrderQuote;

function EditableOrder({
  status,
  locale = "en",
  lineProduct = product,
  productsError,
  lineErrors,
  shippingError,
  suggestionQuote,
  farmId = "",
  unitPrice = "50",
  onStockReceived = async () => true,
  suggestionPending = false,
}: {
  status: StoreOrderInitialStatus;
  locale?: "vi" | "en";
  lineProduct?: StoreProduct;
  suggestionQuote?: StoreOrderQuote;
  farmId?: string;
  unitPrice?: string;
  onStockReceived?: () => Promise<boolean>;
  suggestionPending?: boolean;
  productsError?: string;
  lineErrors?: Parameters<typeof StoreOrderCreateProducts>[0]["lineErrors"];
  shippingError?: string;
}) {
  const [draft, setDraft] = useState<StoreOrderDraft<StoreProduct>>({
    ...blankStoreOrderDraft<StoreProduct>(),
    status,
    shippingFee: "10",
    lines: [{ product: lineProduct, quantity: "12", unitPrice, farmId }],
  });
  const preview = validateStoreOrderDraft(draft, locale);
  return (
    <AdminI18nProvider initialLocale={locale}>
      <StoreOrderCreateProducts
        status={status}
        suggestion={suggestionQuote}
        suggestionPending={suggestionPending}
        lines={draft.lines}
        preview={preview}
        disabled={false}
        showErrors={false}
        productsError={productsError}
        lineErrors={lineErrors}
        onPicker={() => {}}
        onStockReceived={onStockReceived}
        onEdit={(id, values) =>
          setDraft((current) => ({
            ...current,
            lines: current.lines.map((line) =>
              line.product.id === id ? { ...line, ...values } : line,
            ),
          }))
        }
        onRemove={(id) =>
          setDraft((current) => ({
            ...current,
            lines: current.lines.filter((line) => line.product.id !== id),
          }))
        }
      />
      <StoreOrderCreatePricing
        status={status}
        rawShipping={draft.shippingFee}
        shippingRejected={draft.shippingFeeRejected}
        preview={preview}
        disabled={false}
        showErrors={false}
        shippingError={shippingError}
        onShippingChange={(shippingFee, shippingFeeRejected = false) =>
          setDraft((current) => ({ ...current, shippingFee, shippingFeeRejected }))
        }
      />
    </AdminI18nProvider>
  );
}

it("uses the shared VND format and accepts only decimal weight input for weighted products", () => {
  render(<EditableOrder status="delivered" lineProduct={{ ...product, sale_mode: "weight" }} />);
  const row = within(screen.getByRole("listitem", { name: "Tomato" }));
  const quantity = row.getByRole("textbox", { name: "Weight (kg) · Tomato" });
  const price = row.getByRole("textbox", { name: "Price per kg · Tomato" });

  fireEvent.change(price, { target: { value: "90500" } });
  expect(price).toHaveValue("90.500");
  expect(row.getByText("₫/kg", { exact: true })).toBeVisible();
  fireEvent.focus(price);
  expect(price).toHaveValue("90500");
  fireEvent.blur(price);
  expect(price).toHaveValue("90.500");
  const fee = screen.getByRole("textbox", { name: "Delivery fee (VND)" });
  fireEvent.change(fee, { target: { value: "7000" } });
  expect(fee).toHaveValue("7.000");
  fireEvent.focus(fee);
  expect(fee).toHaveValue("7000");
  fireEvent.blur(fee);
  expect(fee).toHaveValue("7.000");

  const weight = quantity as HTMLInputElement;
  weight.select();
  paste(weight, "0,535");
  expect(quantity).toHaveValue("0.535");
  weight.select();
  paste(weight, "1,234");
  expect(quantity).toHaveValue("0.535");
  fireEvent.change(quantity, { target: { value: "0.535a" } });
  expect(quantity).toHaveValue("0.535");
  expect(quantity).toHaveAttribute("aria-invalid", "true");
  fireEvent.change(quantity, { target: { value: "0.500" } });
  expect(quantity).toHaveValue("0.500");
  expect(quantity).not.toHaveAttribute("aria-invalid", "true");
});

function paste(input: HTMLInputElement, value: string) {
  const start = input.selectionStart ?? 0;
  const end = input.selectionEnd ?? input.value.length;
  if (!fireEvent.paste(input, { clipboardData: { getData: () => value } })) return;
  const candidate = input.value.slice(0, start) + value + input.value.slice(end);
  const caret = start + value.length;
  fireEvent.input(input, {
    target: { value: candidate, selectionStart: caret, selectionEnd: caret },
    data: value,
    inputType: "insertFromPaste",
  });
}

it("rejects invalid keyboard, clipboard, and input operations while replacing selections with valid integers", () => {
  render(<EditableOrder status="delivered" />);
  const quantity = screen.getByRole<HTMLInputElement>("textbox", { name: "Quantity · Tomato" });
  quantity.setSelectionRange(0, 1);
  for (const invalid of ["e", "E", "-", ".", "x"]) {
    expect(fireEvent.keyDown(quantity, { key: invalid })).toBe(false);
    paste(quantity, `1${invalid}2`);
    expect(quantity).toHaveValue("12");
    expect(quantity.selectionStart).toBe(0);
    expect(quantity.selectionEnd).toBe(1);
  }
  paste(quantity, "3\n4");
  expect(quantity).toHaveValue("12");
  paste(quantity, "3");
  expect(quantity).toHaveValue("32");
  expect(quantity.selectionStart).toBe(1);

  fireEvent.input(quantity, { target: { value: "3.2" }, data: "." });
  expect(quantity).toHaveValue("32");
  quantity.setSelectionRange(0, 2);
  paste(quantity, "1000");
  expect(quantity).toHaveValue("32");
  expect(quantity.selectionEnd).toBe(2);
  fireEvent.change(quantity, { target: { value: "0" } });
  expect(quantity).toHaveValue("32");
  fireEvent.change(quantity, { target: { value: "1000" } });
  expect(quantity).toHaveValue("32");
  fireEvent.change(quantity, { target: { value: "" } });
  expect(quantity).toHaveValue("");
  fireEvent.change(quantity, { target: { value: "999" } });
  expect(quantity).toHaveValue("999");

  const unitPrice = screen.getByRole("textbox", { name: "Unit price (VND) · Tomato" });
  const fee = screen.getByRole("textbox", { name: "Delivery fee (VND)" });
  for (const input of [unitPrice, fee]) {
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "9007199254740991" } });
    expect(input).toHaveValue("9007199254740991");
    fireEvent.change(input, { target: { value: "9007199254740992" } });
    expect(input).toHaveValue("9007199254740991");
    fireEvent.change(input, { target: { value: "0" } });
    expect(input).toHaveValue("0");
  }
});

it("commits a composition only when the full replacement is valid", () => {
  render(<EditableOrder status="delivered" />);
  const quantity = screen.getByRole<HTMLInputElement>("textbox", { name: "Quantity · Tomato" });
  quantity.setSelectionRange(0, 1);
  fireEvent.compositionStart(quantity);
  fireEvent.input(quantity, { target: { value: "32" }, isComposing: true, data: "3" });
  fireEvent.input(quantity, { target: { value: "3e2" }, isComposing: true, data: "3e" });
  fireEvent.compositionEnd(quantity, { data: "3e" });
  expect(quantity).toHaveValue("12");
  expect(quantity).toHaveAccessibleDescription(/the last edit was rejected/i);
  expect(quantity.selectionStart).toBe(0);
  expect(quantity.selectionEnd).toBe(1);

  fireEvent.compositionStart(quantity);
  fireEvent.input(quantity, { target: { value: "42" }, isComposing: true, data: "4" });
  fireEvent.compositionEnd(quantity, { data: "4" });
  expect(quantity).toHaveValue("42");
  expect(quantity).not.toHaveAttribute("aria-invalid", "true");
});

it.each([
  ["en", ["Quantity · Tomato", "Unit price (VND) · Tomato", "Delivery fee (VND)"]],
  ["vi", ["Số lượng · Tomato", "Đơn giá (VND) · Tomato", "Phí giao hàng (VND)"]],
] as const)("keeps every numeric input valid through all edit events in %s", (locale, names) => {
  render(<EditableOrder status="delivered" locale={locale} />);
  names.forEach((name, index) => {
    const input = screen.getByRole<HTMLInputElement>("textbox", { name });
    fireEvent.focus(input);
    const initial = input.value;
    const max = index === 0 ? "999" : "9007199254740991";
    const overflow = index === 0 ? "1000" : "9007199254740992";
    expect(input).toHaveAttribute("inputmode", "numeric");

    for (const invalid of [
      "abc",
      "tiếng Việt",
      "12x",
      "₫500",
      "-12",
      "1.2",
      "1e3",
      "1E3",
      "12\n34",
      overflow,
    ]) {
      input.select();
      paste(input, invalid);
      expect(input).toHaveValue(initial);
      expect(input).toHaveAttribute("aria-invalid", "true");
    }
    for (const invalid of ["x", "đ", "$", "-", ".", "e", "E"]) {
      expect(fireEvent.keyDown(input, { key: invalid })).toBe(false);
      expect(input).toHaveValue(initial);
    }

    input.select();
    paste(input, initial);
    expect(input).not.toHaveAttribute("aria-invalid", "true");
    input.select();
    fireEvent.compositionStart(input);
    for (const fragment of ["T", "Tiê", "Tiếng Việt", "12đ"]) {
      fireEvent.input(input, {
        target: { value: fragment },
        inputType: "insertCompositionText",
        data: fragment,
        isComposing: true,
      });
      expect(input).toHaveValue(initial);
      expect(input).not.toHaveAttribute("aria-invalid", "true");
    }
    fireEvent.compositionEnd(input, { data: "12đ" });
    expect(input).toHaveValue(initial);
    expect(input).toHaveAttribute("aria-invalid", "true");

    for (const invalid of ["1.2", "1e3", "１２", overflow]) {
      fireEvent.input(input, {
        target: { value: invalid },
        inputType: "insertText",
        data: invalid,
      });
      expect(input).toHaveValue(initial);
      expect(input).toHaveAttribute("aria-invalid", "true");
    }
    input.select();
    paste(input, max);
    expect(input).toHaveValue(max);
    expect(input).not.toHaveAttribute("aria-invalid", "true");
    expect(fireEvent.keyDown(input, { key: "ArrowLeft" })).toBe(true);
    expect(fireEvent.keyDown(input, { key: "Backspace" })).toBe(true);
    fireEvent.input(input, {
      target: { value: max.slice(0, -1) },
      inputType: "deleteContentBackward",
    });
    expect(input).toHaveValue(max.slice(0, -1));
    input.select();
    expect(fireEvent.keyDown(input, { key: "Delete" })).toBe(true);
    fireEvent.input(input, { target: { value: "" }, inputType: "deleteContentForward" });
    expect(input).toHaveValue("");
    expect(fireEvent.keyDown(input, { key: "7" })).toBe(true);
    fireEvent.input(input, { target: { value: "7" }, inputType: "insertText", data: "7" });
    expect(input).toHaveValue("7");
  });
});

it("marks rejected replacements and clears the error when the same value is entered again", () => {
  render(<EditableOrder status="delivered" />);
  const quantity = screen.getByRole<HTMLInputElement>("textbox", { name: "Quantity · Tomato" });
  for (const operation of [
    { key: "ArrowLeft" },
    { key: "a", ctrlKey: true },
    { key: "z", metaKey: true },
    { key: "Backspace" },
  ]) {
    expect(fireEvent.keyDown(quantity, operation)).toBe(true);
  }
  expect(quantity).not.toHaveAttribute("aria-invalid", "true");

  quantity.select();
  paste(quantity, "1.5");
  expect(quantity).toHaveValue("12");
  expect(quantity).toHaveAttribute("aria-invalid", "true");
  expect(quantity).toHaveAccessibleDescription(/the last edit was rejected/i);
  paste(quantity, "12");
  expect(quantity).not.toHaveAttribute("aria-invalid", "true");

  const fee = screen.getByRole<HTMLInputElement>("textbox", { name: /Delivery fee/ });
  fireEvent.focus(fee);
  fee.select();
  paste(fee, "-100");
  expect(fee).toHaveValue("10");
  expect(fee).toHaveAccessibleDescription(/the last edit was rejected/i);
  paste(fee, "000100");
  expect(fee).toHaveValue("000100");
  expect(fee).not.toHaveAttribute("aria-invalid", "true");
});

it("shows the typed amounts and the expected payment of each starting status", () => {
  const view = render(<EditableOrder key="waiting" status="preparing" />);
  const row = screen.getByRole("listitem", { name: "Tomato" });
  expect(within(row).getByText("TOMATO · 1.5 kg")).toBeVisible();
  expect(within(row).queryByText("Line total")).not.toBeInTheDocument();
  const payment = screen.getByRole("region", { name: "Payment" });
  expect(within(payment).getByText("Amount due")).toBeVisible();
  expect(within(payment).getByText("Preparing")).toBeVisible();
  expect(within(payment).getByText("Not yet paid")).toBeVisible();
  expect(within(payment).getByText(formatStoreMoney("610", "en"))).toBeVisible();

  view.rerender(<EditableOrder key="delivered" status="delivered" />);
  const delivered = screen.getByRole("region", { name: "Payment" });
  expect(within(delivered).getByText("Total to record")).toBeVisible();
  expect(within(delivered).queryByText("Amount due")).not.toBeInTheDocument();
  expect(within(delivered).getByText("Delivered · Awaiting payment")).toBeVisible();
  expect(within(delivered).getByText("Not yet paid")).toBeVisible();
  expect(within(delivered).getByText(formatStoreMoney("610", "en"))).toBeVisible();
  fireEvent.change(screen.getByRole("textbox", { name: "Unit price (VND) · Tomato" }), {
    target: { value: "0" },
  });
  fireEvent.change(within(delivered).getByRole("textbox", { name: "Delivery fee (VND)" }), {
    target: { value: "0" },
  });
  expect(within(delivered).getByText("Completed")).toBeVisible();
  expect(within(delivered).getByText("Nothing to collect")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Remove Tomato" }));
  expect(screen.queryByRole("listitem", { name: "Tomato" })).not.toBeInTheDocument();
});

it("lets a waiting order choose a Farm from the Backend's proposal and never asks a delivered order", () => {
  const view = render(
    <EditableOrder status="preparing" suggestionQuote={suggestion} farmId={farmA} />,
  );
  const farm = screen.getByRole("combobox", { name: /Farm · Tomato/ });
  expect(farm).toHaveValue("Farm A · 20 left");
  fireEvent.click(farm);
  fireEvent.click(screen.getByRole("option", { name: "Farm B · 3 left" }));
  expect(farm).toHaveValue("Farm A · 20 left");
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity · Tomato/ }), {
    target: { value: "3" },
  });
  if (!screen.queryByRole("option", { name: "Farm B · 3 left" })) fireEvent.click(farm);
  fireEvent.click(screen.getByRole("option", { name: "Farm B · 3 left" }));
  expect(screen.getByRole("combobox", { name: /Farm · Tomato/ })).toHaveValue("Farm B · 3 left");

  view.rerender(<EditableOrder status="delivered" suggestionQuote={suggestion} farmId={farmA} />);
  expect(screen.queryByRole("combobox", { name: /Farm · Tomato/ })).not.toBeInTheDocument();
});

it("hands the line's need to the receipt and takes its Farm once the Farms show the stock", async () => {
  let farmsRead = deferred<boolean>();
  const onStockReceived = vi.fn(() => farmsRead.promise);
  render(
    <EditableOrder
      status="preparing"
      suggestionQuote={suggestion}
      farmId={farmA}
      onStockReceived={onStockReceived}
    />,
  );
  const receive = screen.getByRole("button", { name: "Receive stock for Tomato" });
  fireEvent.click(receive);
  expect(
    screen.getByText(`initial=${farmA} requested=12 available=${farmA}:20,${farmB}:3`),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Received some" }));
  expect(onStockReceived).toHaveBeenCalledTimes(1);
  await act(async () => farmsRead.resolve(true));
  expect(screen.getByRole("combobox", { name: /Farm · Tomato/ })).toHaveValue("Farm A · 20 left");

  farmsRead = deferred<boolean>();
  fireEvent.click(receive);
  fireEvent.click(screen.getByRole("button", { name: "Received enough" }));
  expect(onStockReceived).toHaveBeenCalledTimes(2);
  // Not over the old stock: the line takes the Farm once the Farms are read again.
  expect(screen.getByRole("combobox", { name: /Farm · Tomato/ })).toHaveValue("Farm A · 20 left");
  await act(async () => farmsRead.resolve(true));
  expect(screen.getByRole("combobox", { name: /Farm · Tomato/ })).toHaveValue("Farm B · 3 left");
});

it("leaves the line's Farm as it was when the Farms cannot be read again after a receipt", async () => {
  render(
    <EditableOrder
      status="preparing"
      suggestionQuote={suggestion}
      farmId={farmA}
      onStockReceived={async () => false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Receive stock for Tomato" }));
  fireEvent.click(screen.getByRole("button", { name: "Received enough" }));
  await act(async () => {});
  // Its stock was never seen: the line keeps the Farm it had.
  expect(screen.getByRole("combobox", { name: /Farm · Tomato/ })).toHaveValue("Farm A · 20 left");
});

it("waits for the Backend's Farms and says when no Farm has stock", () => {
  const view = render(<EditableOrder status="preparing" suggestionPending />);
  expect(screen.getByRole("combobox", { name: /Farm · Tomato/ })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Receive stock for Tomato" })).toBeDisabled();
  const empty = {
    lines: [{ ...suggestion.lines[0], farms: [], suggested_farm_id: null }],
  } as unknown as StoreOrderQuote;
  view.rerender(<EditableOrder status="preparing" suggestionQuote={empty} />);
  const farm = screen.getByRole("combobox", { name: /Farm · Tomato/ });
  // The note sits inside the empty field, so it never moves what is below.
  expect(farm).toHaveAttribute("placeholder", "No Farm has stock for this product.");
});

it("puts a stock receipt button beside a waiting order's Farm, standing out when no Farm is enough", () => {
  const view = render(<EditableOrder status="preparing" suggestionQuote={suggestion} />);
  const receive = screen.getByRole("button", { name: "Receive stock for Tomato" });
  // Quantity 12 fits Farm A's 20, so the button stays quiet.
  expect(receive).not.toHaveAttribute("data-variant", "filled");
  const short = {
    lines: [
      {
        ...suggestion.lines[0],
        farms: suggestion.lines[0].farms.map((farm) => ({ ...farm, available_quantity: 1 })),
      },
    ],
  } as unknown as StoreOrderQuote;
  view.rerender(<EditableOrder status="preparing" suggestionQuote={short} />);
  expect(screen.getByRole("button", { name: "Receive stock for Tomato" })).toHaveAttribute(
    "data-variant",
    "filled",
  );

  view.rerender(<EditableOrder status="delivered" suggestionQuote={suggestion} />);
  expect(
    screen.queryByRole("button", { name: "Receive stock for Tomato" }),
  ).not.toBeInTheDocument();
});

it("blocks a discontinued product on a waiting order immediately", () => {
  render(<EditableOrder status="preparing" lineProduct={{ ...product, status: "discontinued" }} />);
  expect(
    within(screen.getByRole("listitem", { name: "Tomato" })).getByRole("alert"),
  ).toHaveTextContent("This product cannot be used for the selected status.");
});

it("shows the suggested delivery fee in Vietnamese", () => {
  render(<EditableOrder status="preparing" locale="vi" />);
  const payment = within(screen.getByRole("region", { name: "Thanh toán" }));
  expect(payment.getByText("Chưa thu tiền")).toBeVisible();
  expect(payment.getByText("610 ₫")).toBeVisible();
});

it("explains when valid individual amounts produce a historical total above the order limit", () => {
  render(<EditableOrder status="delivered" />);
  fireEvent.change(screen.getByRole("textbox", { name: "Unit price (VND) · Tomato" }), {
    target: { value: "9007199254740991" },
  });
  const historical = screen.getByRole("region", { name: "Payment" });
  expect(within(historical).getByRole("alert")).toHaveTextContent(
    "The total is above the Store order limit.",
  );
  expect(within(historical).queryByText("Payment received")).not.toBeInTheDocument();
});

it("associates backend errors with the affected controls and product row", () => {
  render(
    <EditableOrder
      status="delivered"
      productsError="Review the product list."
      lineErrors={{
        [product.id]: {
          product: "This product is no longer available.",
          quantity: "Change this quantity.",
          unitPrice: "Review this unit price.",
        },
      }}
      shippingError="Review the delivery fee."
    />,
  );
  const add = screen.getByRole("button", { name: "Add products" });
  expect(add).toHaveAttribute("aria-invalid", "true");
  expect(add).toHaveAccessibleDescription("Review the product list.");
  const row = within(screen.getByRole("listitem", { name: "Tomato" }));
  expect(row.getByRole("alert")).toHaveTextContent("This product is no longer available.");
  expect(row.getByRole("alert")).toHaveAttribute("tabindex", "-1");
  for (const [name, error] of [
    ["Quantity · Tomato", "Change this quantity."],
    ["Unit price (VND) · Tomato", "Review this unit price."],
    ["Delivery fee (VND)", "Review the delivery fee."],
  ]) {
    const input = screen.getByRole("textbox", { name });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(new RegExp(error));
  }
});

it("shows a free order as needing no payment", () => {
  render(
    <AdminI18nProvider initialLocale="en">
      <StoreOrderAmounts status="preparing" subtotal="0" shipping="0" total="0" />
      <StoreOrderProspectiveStatus status="preparing" total="0" />
    </AdminI18nProvider>,
  );
  expect(screen.getByText("Listed product value")).toBeVisible();
  expect(screen.getByText("Nothing to collect")).toBeVisible();
  expect(screen.queryByText("Calculated at confirmation")).not.toBeInTheDocument();
});
