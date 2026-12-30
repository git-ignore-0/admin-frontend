import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { StoreOrderProducts } from "@/components/store-order-products";
import {
  formatStoreMoney,
  inspectStorePrepareDraft,
  reconcileStorePrepareDraft,
  type StorePrepareDraft,
} from "@/lib/store-orders";
import { addStoreLineEditProducts, storeLineEditDraftFromOrder } from "@/lib/store-line-edit";
import type { StoreOrder, StoreProduct, StoreSourceCandidate } from "@/lib/types";
import { sourceLineFixture, storeOrderFixture } from "@/tests/store-orders-fixture";
import { deferred } from "@/tests/deferred";
import { receivedFarmId } from "@/tests/stock-receipt-dialog-mock";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
// The dialog has its own tests; here only what the line hands it and does with its answer.
vi.mock("@/components/stock-receipt-dialog", () => import("@/tests/stock-receipt-dialog-mock"));

afterEach(cleanup);

function candidate(line: StoreOrder["lines"][number], batch: string, name: string, available = 3) {
  return {
    line_id: line.id,
    product_id: line.product_id,
    farm_id: `farm-${batch}`,
    farm_name: name,
    batch_id: batch,
    start_date: "2026-10-29",
    end_date: "2026-11-01",
    available_quantity: available,
  } satisfies StoreSourceCandidate;
}

function prepareProps(
  order: StoreOrder,
  onChange: (...args: unknown[]) => void,
  draft: StorePrepareDraft = reconcileStorePrepareDraft(order, "vi"),
) {
  return {
    selections: inspectStorePrepareDraft(order, draft, "vi").selections,
    draft,
    onChange,
    disabled: false,
  };
}

/** A Product added while editing a preparing order's lines. */
const addedProduct = {
  id: "44444444-4444-4444-8444-444444444444",
  retail_price_vnd: "12000",
  sale_mode: "unit",
  min_order_quantity: 1,
  unit_size: "1.0",
  unit_label_vi: "bó",
  unit_label_en: "bunch",
  translations: [{ locale: "vi", name: "Cải ngọt", description: "", short_description: "" }],
} as StoreProduct;

describe("Store order products and sources", () => {
  it("loads in the products panel with grouped placeholders and a single announcement", () => {
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts />
      </AdminI18nProvider>,
    );
    const panel = screen.getByRole("region", { name: "Sản phẩm" });
    expect(within(panel).getAllByRole("heading", { name: "Sản phẩm", level: 2 })).toHaveLength(1);
    expect(within(panel).getAllByRole("status")).toHaveLength(1);
    expect(within(panel).getByRole("status")).toHaveTextContent("Đang tải chi tiết đơn hàng…");
    expect(panel.querySelector("table")).toBeNull();
    expect(panel.querySelectorAll('ul[aria-hidden="true"] > li')).toHaveLength(3);
    expect(within(panel).queryByRole("button")).toBeNull();
  });

  it("shows snapshot prices and CSA amounts in the correct product item", () => {
    const order = storeOrderFixture({ status: "cancelled" });
    const [line] = order.lines;
    const quotaLine = {
      ...line,
      name: "Rau muống with a long product name ".repeat(8).trim(),
      sku: "RAU-01".repeat(10),
      unit_price_vnd: "9007199254740993",
      cash_subtotal_vnd: "90071992547409930",
      quota_quantity: 2,
      quota_units: 1.5,
      cash_quantity: 1,
    };
    const second = { ...line, id: "second-line", name: "Kale", sku: "K-02" };
    const source = candidate(line, "batch-a", "Farm A");
    render(
      <AdminI18nProvider initialLocale="en">
        <StoreOrderProducts
          order={{
            ...order,
            lines: [quotaLine, second],
            allocations: [
              {
                ...source,
                id: "allocation-a",
                quantity: 3,
              },
            ],
          }}
        />
      </AdminI18nProvider>,
    );

    const panel = screen.getByRole("region", { name: "Products" });
    expect(panel).toHaveAttribute("data-list-paper");
    expect(panel.querySelectorAll("[data-list-paper]")).toHaveLength(0);
    expect(
      panel.querySelector("table, .mantine-ScrollArea-root, .mantine-Table-scrollContainer"),
    ).toBeNull();
    const list = within(panel).getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const [firstItem, secondItem] = within(list).getAllByRole("listitem");
    const product = within(firstItem);
    expect(product.getByText(quotaLine.name)).toBeVisible();
    expect(product.getByText(quotaLine.sku).parentElement).toHaveTextContent(
      `${quotaLine.sku} · 0.5 kg`,
    );
    expect(
      product.getByText(`3 × ${formatStoreMoney(quotaLine.unit_price_vnd, "en")}`),
    ).toBeVisible();
    expect(product.getByText(formatStoreMoney(quotaLine.cash_subtotal_vnd, "en"))).toBeVisible();
    expect(product.getByText("Cash subtotal")).toBeVisible();
    expect(product.getByText("CSA benefits: 2 items · 1.5 units")).toBeVisible();
    expect(product.getByText("Cash: 1 items")).toBeVisible();
    const farm = product.getByRole("group", { name: "Supplying farm" });
    expect(within(farm).getByText("Supplying farm")).not.toBeVisible();
    expect(within(farm).getByText("Farm A")).toBeVisible();
    expect(within(farm).getByText("29/10/2026 – 01/11/2026")).toBeVisible();
    expect(farm).not.toHaveTextContent(/quantity|allocated/iu);
    expect(within(secondItem).getByText("Kale")).toBeVisible();
    expect(within(secondItem).queryByRole("group", { name: "Supplying farm" })).toBeNull();
    expect(within(panel).queryByRole("combobox")).toBeNull();
  });

  it("keeps same-name farms distinct and requests a farm change for the correct product", () => {
    const base = storeOrderFixture();
    const [first] = base.lines;
    const second = { ...first, id: "second-line", name: "Cà chua" };
    const farmA = {
      farm_id: "farm-a",
      farm_name: "Cùng tên",
      available_quantity: 4,
      eligible: true,
    };
    const farmB = { ...farmA, farm_id: "farm-b", available_quantity: 7 };
    const farmC = { ...farmA, farm_id: "farm-c", available_quantity: 2, eligible: false };
    const order = storeOrderFixture({
      lines: [first, second],
      source_inventory: {
        refresh_required_before_prepare: true,
        product_reservations: [],
        candidates: [],
        lines: [
          sourceLineFixture(first, [farmA, farmB, farmC], farmA.farm_id),
          sourceLineFixture(second, [farmB], farmB.farm_id),
        ],
      },
    });
    const change = vi.fn();
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts order={order} prepare={prepareProps(order, change)} />
      </AdminI18nProvider>,
    );
    const firstSelect = screen.getByRole("combobox", { name: /Trang trại cung cấp Rau muống/ });
    const secondSelect = screen.getByRole("combobox", { name: /Trang trại cung cấp Cà chua/ });
    const [firstItem, secondItem] = screen.getAllByRole("listitem");
    expect(within(firstItem).getAllByRole("combobox")).toEqual([firstSelect]);
    expect(within(secondItem).getAllByRole("combobox")).toEqual([secondSelect]);
    expect(firstSelect).toHaveAccessibleName("Trang trại cung cấp Rau muống RAU-01");
    // Quantity and Farm share a row, each with its short label shown.
    expect(within(firstItem).getByText("Trang trại cung cấp")).toBeVisible();
    expect(within(firstItem).getByText("Số lượng thực tế")).toBeVisible();
    const row = within(firstItem)
      .getByRole("textbox", { name: "Số lượng thực tế · Rau muống" })
      .closest('[class*="controls"]');
    expect(row).toContainElement(firstSelect);
    expect(firstSelect).toHaveValue("Cùng tên · Còn 4");
    expect(secondSelect).toHaveValue("Cùng tên · Còn 7");
    fireEvent.click(firstSelect);
    fireEvent.click(screen.getByRole("option", { name: /Cùng tên.*Còn 2/ }));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option", { name: /Cùng tên.*Còn 7/ }));
    expect(change).toHaveBeenCalledExactlyOnceWith(first.id, { farmId: farmB.farm_id });
  });

  it("shows an inline validation error and preserves the complete selected Farm name", () => {
    const [line] = storeOrderFixture().lines;
    const farm = {
      farm_id: "farm-a",
      farm_name: "Trang trại ".repeat(25).trim(),
      eligible: false,
      available_quantity: 2,
    };
    const order = storeOrderFixture({
      source_inventory: {
        refresh_required_before_prepare: true,
        candidates: [],
        product_reservations: [],
        lines: [sourceLineFixture(line, [farm])],
      },
    });
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          prepare={prepareProps(
            order,
            vi.fn(),
            new Map([[line.id, { farmId: farm.farm_id, quantity: "3", locale: "vi" as const }]]),
          )}
        />
      </AdminI18nProvider>,
    );
    const select = screen.getByRole("combobox", { name: /Trang trại cung cấp Rau muống/ });
    expect(select).toHaveValue(`${farm.farm_name} · Còn 2`);
    expect(select).toHaveAttribute("title", `${farm.farm_name} · Còn 2`);
    expect(select).toHaveAccessibleDescription(/không còn đáp ứng đủ số lượng/i);
  });

  it("uses native keyboard selection and skips a disabled farm", () => {
    const base = storeOrderFixture();
    const [line] = base.lines;
    const unavailable = {
      farm_id: "unavailable",
      farm_name: "Vườn thiếu",
      eligible: false,
      available_quantity: 2,
    };
    const available = {
      ...unavailable,
      farm_id: "available",
      farm_name: "Vườn đủ",
      eligible: true,
      available_quantity: 4,
    };
    const order = {
      ...base,
      source_inventory: {
        refresh_required_before_prepare: true,
        candidates: [],
        product_reservations: [],
        lines: [sourceLineFixture(line, [unavailable, available])],
      },
    };
    const onChange = vi.fn();
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts order={order} prepare={prepareProps(order, onChange)} />
      </AdminI18nProvider>,
    );
    const select = screen.getByRole("combobox", { name: /Trang trại cung cấp Rau muống/ });
    fireEvent.keyDown(select, { key: "ArrowDown", code: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeVisible();
    fireEvent.keyDown(select, { key: "ArrowDown", code: "ArrowDown" });
    fireEvent.keyDown(select, { key: "Enter", code: "Enter" });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(line.id, { farmId: available.farm_id });
  });

  it.each([
    "pending_review",
    "preparing",
    "pending_delivery",
    "shipping",
    "delivered",
    "completed",
    "cancelled",
  ] as const)("groups historical batches by Farm ID for %s", (status) => {
    const order = storeOrderFixture({ status });
    const [line] = order.lines;
    const allocations = ["batch-a", "batch-b", "batch-c"].map((batch, index) => ({
      ...candidate(line, batch, "Same Farm name"),
      id: batch,
      farm_id: index < 2 ? "farm-a" : "farm-b",
      end_date: `2026-11-0${index + 1}`,
      quantity: index + 1,
    }));
    render(
      <AdminI18nProvider initialLocale="en">
        <StoreOrderProducts order={{ ...order, allocations }} />
      </AdminI18nProvider>,
    );
    const farmSection = within(screen.getByRole("listitem")).getByRole("group", {
      name: "Supplying farm",
    });
    const section = within(farmSection);
    expect(section.getAllByText("Same Farm name")).toHaveLength(2);
    for (let index = 1; index <= 3; index++) {
      expect(section.getByText(`29/10/2026 – 0${index}/11/2026`)).toBeVisible();
      expect(section.getByText(`Qty: ${index}`)).toBeVisible();
    }
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("labels the lines removed and added while preparing once saved", () => {
    const [line] = storeOrderFixture().lines;
    const order = storeOrderFixture({
      status: "pending_delivery",
      lines: [
        { ...line, quantity: 0, cash_quantity: 0, cash_subtotal_vnd: "0" },
        {
          ...line,
          id: "55555555-5555-4555-8555-555555555555",
          name: "Cải ngọt",
          ordered_quantity: 0,
          ordered_cash_quantity: 0,
          ordered_cash_subtotal_vnd: "0",
        },
      ],
    });
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts order={order} />
      </AdminI18nProvider>,
    );
    const [removed, added] = screen.getAllByRole("listitem");
    expect(within(removed).getByText("Rau muống")).toHaveStyle({ textDecoration: "line-through" });
    expect(within(removed).getByText("Đã bỏ khi chuẩn bị")).toBeVisible();
    expect(within(added).getByText("Thêm khi chuẩn bị")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("edits lines with a delete button each and a CSA choice only for a Product added", () => {
    const order = storeOrderFixture({
      status: "preparing",
      allowed_actions: ["prepare", "cancel", "edit_lines"],
    });
    const product: StoreProduct = {
      id: "44444444-4444-4444-8444-444444444444",
      category_id: "category",
      category_slug: "vegetables",
      sku: "CAI-01",
      slug: "cai",
      unit_size: "1.0",
      unit_label_vi: "bó",
      unit_label_en: "bunch",
      retail_price_vnd: "12000",
      csa_quota_group_id: "77777777-7777-4777-8777-777777777777",
      csa_quota_group: null,
      csa_quota_cost: 1,
      primary_image_id: null,
      primary_image: null,
      status: "active",
      sale_mode: "unit",
      translations: [{ locale: "vi", name: "Cải ngọt", description: "", short_description: "" }],
      created_at: "2026-07-20T00:00:00Z",
      updated_at: "2026-07-20T00:00:00Z",
    };
    const rows = addStoreLineEditProducts(
      storeLineEditDraftFromOrder<StoreProduct>(order, "vi"),
      order,
      [product],
      "vi",
    );
    const onEdit = vi.fn();
    const onRemove = vi.fn();
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          prepare={prepareProps(order, vi.fn())}
          edit={{
            rows,
            errors: new Map(),
            quotaEligible: new Set([product.id, order.lines[0].product_id]),
            disabled: false,
            onAdd: vi.fn(),
            onEdit,
            onRemove,
            onStockReceived: vi.fn(),
          }}
        />
      </AdminI18nProvider>,
    );
    const [kept, added] = screen.getAllByRole("listitem");
    expect(within(kept).queryByRole("checkbox")).toBeNull();
    expect(within(kept).getByRole("combobox")).toBeInTheDocument();
    expect(within(added).getByText("Thêm khi chuẩn bị")).toBeVisible();
    // A Product added picks its Farm here; a kept line picks it when prepared.
    expect(
      within(added).getByRole("combobox", { name: /Trang trại cung cấp · Cải ngọt/ }),
    ).toBeDisabled();
    fireEvent.click(within(added).getByRole("checkbox", { name: "Dùng điểm CSA · Cải ngọt" }));
    expect(onEdit).toHaveBeenCalledWith(product.id, { useQuota: true });
    fireEvent.change(within(kept).getByRole("textbox", { name: "Số lượng thực tế · Rau muống" }), {
      target: { value: "2" },
    });
    expect(onEdit).toHaveBeenCalledWith(order.lines[0].id, { quantity: "2", locale: "vi" });
    fireEvent.click(within(kept).getByRole("button", { name: "Xóa Rau muống" }));
    expect(onRemove).toHaveBeenCalledWith(order.lines[0].id);
    expect(screen.getByRole("button", { name: "Thêm sản phẩm" })).toBeEnabled();
  });

  it("tells a weighed Product added below its minimum the weight it starts from", () => {
    const order = storeOrderFixture({
      status: "preparing",
      allowed_actions: ["prepare", "cancel", "edit_lines"],
    });
    const product = {
      id: "44444444-4444-4444-8444-444444444444",
      retail_price_vnd: "80000",
      sale_mode: "weight",
      min_order_quantity: 500,
      translations: [{ locale: "vi", name: "Cà chua", description: "", short_description: "" }],
    } as StoreProduct;
    const row = {
      key: product.id,
      lineId: null,
      productId: product.id,
      saleMode: "weight" as const,
      quantity: "0,2",
      locale: "vi" as const,
      useQuota: false,
      product,
    };
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          edit={{
            rows: [row],
            errors: new Map([[row.key, "outOfRange" as const]]),
            disabled: false,
            onAdd: vi.fn(),
            onEdit: vi.fn(),
            onRemove: vi.fn(),
            onStockReceived: vi.fn(),
          }}
        />
      </AdminI18nProvider>,
    );
    expect(screen.getByText("Nhập khối lượng từ 0,5 kg, tối đa 3 chữ số thập phân.")).toBeVisible();
  });

  it("picks the Farm of a Product added and says when its stock fell short", () => {
    const order = storeOrderFixture({
      status: "preparing",
      allowed_actions: ["prepare", "cancel", "edit_lines"],
    });
    const product = {
      id: "44444444-4444-4444-8444-444444444444",
      retail_price_vnd: "12000",
      sale_mode: "unit",
      min_order_quantity: 1,
      sku: "CAI-01",
      unit_size: "1.0",
      unit_label_vi: "bó",
      unit_label_en: "bunch",
      translations: [{ locale: "vi", name: "Cải ngọt", description: "", short_description: "" }],
    } as StoreProduct;
    const farmA = "55555555-5555-4555-8555-555555555555";
    const farmB = receivedFarmId;
    const row = {
      key: product.id,
      lineId: null,
      productId: product.id,
      saleMode: "unit" as const,
      quantity: "5",
      locale: "vi" as const,
      useQuota: false,
      product,
      farmId: "",
      rejectedFarmId: farmA,
    };
    const onEdit = vi.fn();
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          edit={{
            rows: [row],
            errors: new Map([[row.key, "farm" as const]]),
            farmOptions: new Map([
              [
                product.id,
                {
                  product_id: product.id,
                  farms: [
                    { farm_id: farmA, farm_name: "Farm A", available_quantity: 3 },
                    { farm_id: farmB, farm_name: "Farm B", available_quantity: 10 },
                  ],
                  suggested_farm_id: farmB,
                },
              ],
            ]),
            disabled: false,
            onAdd: vi.fn(),
            onEdit,
            onRemove: vi.fn(),
            onStockReceived: vi.fn(),
          }}
        />
      </AdminI18nProvider>,
    );
    expect(screen.getByText("Farm A còn 3, đơn cần 5.")).toBeVisible();
    fireEvent.click(screen.getByRole("combobox", { name: /Trang trại cung cấp · Cải ngọt/ }));
    fireEvent.click(screen.getByRole("option", { name: "Farm B · còn 10" }));
    expect(onEdit).toHaveBeenCalledWith(product.id, { farmId: farmB, rejectedFarmId: undefined });
  });

  it("receives stock from a line: an added Product beside its Farm, a kept line beside its quantity", async () => {
    const [line] = storeOrderFixture().lines;
    const farmA = "55555555-5555-4555-8555-555555555555";
    const farmB = "66666666-6666-4666-8666-666666666666";
    const order = storeOrderFixture({
      status: "preparing",
      allowed_actions: ["prepare", "cancel", "edit_lines"],
      allocations: [
        {
          id: "a1",
          line_id: line.id,
          batch_id: "b1",
          quantity: 1,
          product_id: line.product_id,
          farm_id: farmA.toUpperCase(),
          farm_name: "Farm A",
          start_date: "2026-10-29",
          end_date: "2026-11-01",
        },
      ],
    });
    const product = addedProduct;
    const rows = addStoreLineEditProducts(
      storeLineEditDraftFromOrder<StoreProduct>(order, "vi"),
      order,
      [product],
      "vi",
    ).map((row) =>
      row.productId === product.id ? { ...row, quantity: "5", rejectedFarmId: farmA } : row,
    );
    const onEdit = vi.fn();
    let farmsRead = deferred<boolean>();
    const onStockReceived = vi.fn(() => farmsRead.promise);
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          edit={{
            rows,
            errors: new Map(),
            farmOptions: new Map([
              [
                product.id,
                {
                  product_id: product.id,
                  farms: [
                    { farm_id: farmA, farm_name: "Farm A", available_quantity: 3 },
                    { farm_id: farmB, farm_name: "Farm B", available_quantity: 4 },
                  ],
                  suggested_farm_id: null,
                },
              ],
            ]),
            disabled: false,
            onAdd: vi.fn(),
            onEdit,
            onRemove: vi.fn(),
            onStockReceived,
          }}
        />
      </AdminI18nProvider>,
    );
    const [kept, added] = screen.getAllByRole("listitem");

    // An added Product: its quantity against each Farm's stock today, and the Farm it tried.
    const addedReceive = within(added).getByRole("button", { name: "Nhập hàng cho Cải ngọt" });
    expect(addedReceive).toHaveAttribute("data-variant", "filled");
    fireEvent.click(addedReceive);
    expect(
      screen.getByText(`initial=${farmA} requested=5 available=${farmA}:3,${farmB}:4`),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Received some" }));
    expect(onStockReceived).toHaveBeenCalledTimes(1);
    await act(async () => farmsRead.resolve(true));
    expect(onEdit).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Receipt" })).toBeNull();
    farmsRead = deferred<boolean>();
    fireEvent.click(addedReceive);
    fireEvent.click(screen.getByRole("button", { name: "Received enough" }));
    expect(onStockReceived).toHaveBeenCalledTimes(2);
    // Not over the old stock: the line takes the Farm once the Farms are read again.
    expect(onEdit).not.toHaveBeenCalled();
    await act(async () => farmsRead.resolve(true));
    expect(onEdit).toHaveBeenCalledWith(product.id, { farmId: farmB, rejectedFarmId: undefined });

    // A kept line holds its stock where Core put it: nothing to choose, no quantity compared.
    const keptReceive = within(kept).getByRole("button", { name: "Nhập hàng cho Rau muống" });
    expect(keptReceive).not.toHaveAttribute("data-variant", "filled");
    fireEvent.click(keptReceive);
    expect(
      screen.getByText(`initial=${farmA.toUpperCase()} requested= available=none`),
    ).toBeInTheDocument();
    onEdit.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Received enough" }));
    expect(onStockReceived).toHaveBeenCalledTimes(3);
    await act(async () => {});
    expect(onEdit).not.toHaveBeenCalled();

    // The Farms could not be read again: the added Product keeps the Farm it had.
    farmsRead = deferred<boolean>();
    fireEvent.click(addedReceive);
    fireEvent.click(screen.getByRole("button", { name: "Received enough" }));
    await act(async () => farmsRead.resolve(false));
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("puts the receipt after the Farm, or after the quantity when no Farm shows", () => {
    const base = storeOrderFixture({ status: "preparing" });
    const [line] = base.lines;
    const farm = { farm_id: "farm-a", farm_name: "Vườn A", eligible: true, available_quantity: 4 };
    const order = {
      ...base,
      source_inventory: {
        refresh_required_before_prepare: true,
        candidates: [],
        product_reservations: [],
        lines: [sourceLineFixture(line, [farm], farm.farm_id)],
      },
    };
    const edit = {
      rows: storeLineEditDraftFromOrder<StoreProduct>(order, "vi"),
      errors: new Map(),
      disabled: false,
      onAdd: vi.fn(),
      onEdit: vi.fn(),
      onRemove: vi.fn(),
      onStockReceived: vi.fn(),
    };
    const list = (withFarm: boolean) => (
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          edit={edit}
          prepare={withFarm ? prepareProps(order, vi.fn()) : undefined}
        />
      </AdminI18nProvider>
    );
    const { rerender } = render(list(true));
    const receive = () => screen.getAllByRole("button", { name: "Nhập hàng cho Rau muống" });
    const select = screen.getByRole("combobox", { name: /Trang trại cung cấp Rau muống/ });
    expect(receive()).toHaveLength(1);
    expect(select.compareDocumentPosition(receive()[0])).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    rerender(list(false));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(receive()).toHaveLength(1);
  });

  it("locks an added Product's receipt until its Farms are read", () => {
    const order = storeOrderFixture({
      status: "preparing",
      allowed_actions: ["prepare", "cancel", "edit_lines"],
    });
    const product = addedProduct;
    const rows = addStoreLineEditProducts(
      storeLineEditDraftFromOrder<StoreProduct>(order, "vi"),
      order,
      [product],
      "vi",
    );
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          edit={{
            rows,
            errors: new Map(),
            farmPending: true,
            disabled: false,
            onAdd: vi.fn(),
            onEdit: vi.fn(),
            onRemove: vi.fn(),
            onStockReceived: vi.fn(),
          }}
        />
      </AdminI18nProvider>,
    );
    expect(screen.getByRole("button", { name: "Nhập hàng cho Cải ngọt" })).toBeDisabled();
    // A kept line reads no Farms here.
    expect(screen.getByRole("button", { name: "Nhập hàng cho Rau muống" })).toBeEnabled();
  });

  it("does not call a row whose line went meanwhile added", () => {
    const order = storeOrderFixture({
      status: "preparing",
      allowed_actions: ["prepare", "cancel", "edit_lines"],
    });
    const gone = {
      key: "99999999-9999-4999-8999-999999999999",
      lineId: "99999999-9999-4999-8999-999999999999",
      productId: "88888888-8888-4888-8888-888888888888",
      saleMode: "unit" as const,
      quantity: "2",
      locale: "vi" as const,
      useQuota: false,
      product: null,
      name: "Mồng tơi",
    };
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          edit={{
            rows: [gone],
            errors: new Map([[gone.key, "missing" as const]]),
            disabled: false,
            onAdd: vi.fn(),
            onEdit: vi.fn(),
            onRemove: vi.fn(),
            onStockReceived: vi.fn(),
          }}
        />
      </AdminI18nProvider>,
    );
    const [item] = screen.getAllByRole("listitem");
    expect(within(item).getByText("Mồng tơi")).toBeVisible();
    expect(within(item).queryByText("Thêm khi chuẩn bị")).toBeNull();
    expect(within(item).queryByRole("button", { name: "Nhập hàng cho Mồng tơi" })).toBeNull();
  });

  it("shows a removed line picked again as coming back, not as removed", () => {
    const [line] = storeOrderFixture().lines;
    const order = storeOrderFixture({
      status: "preparing",
      allowed_actions: ["prepare", "cancel", "edit_lines"],
      lines: [{ ...line, quantity: 0, cash_quantity: 0, cash_subtotal_vnd: "0" }],
    });
    const rows = addStoreLineEditProducts(
      storeLineEditDraftFromOrder<StoreProduct>(order, "vi"),
      order,
      [{ id: line.product_id } as StoreProduct],
      "vi",
    );
    render(
      <AdminI18nProvider initialLocale="vi">
        <StoreOrderProducts
          order={order}
          edit={{
            rows,
            errors: new Map(),
            disabled: false,
            onAdd: vi.fn(),
            onEdit: vi.fn(),
            onRemove: vi.fn(),
            onStockReceived: vi.fn(),
          }}
        />
      </AdminI18nProvider>,
    );
    const [item] = screen.getAllByRole("listitem");
    expect(within(item).getByText("Rau muống")).not.toHaveStyle({ textDecoration: "line-through" });
    expect(within(item).queryByText("Đã bỏ khi chuẩn bị")).toBeNull();
    expect(within(item).queryByRole("checkbox")).toBeNull();
    expect(within(item).getByRole("textbox", { name: "Số lượng thực tế · Rau muống" })).toHaveValue(
      "3",
    );
  });
});
