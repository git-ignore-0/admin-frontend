import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderProductPicker } from "@/components/store-order-product-picker";
import { listStoreCategories, listStoreProducts } from "@/lib/commerce-api";
import type { StoreProduct } from "@/lib/types";

vi.mock("@/lib/commerce-api", () => ({
  listStoreCategories: vi.fn(),
  listStoreProducts: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const active = product("1", "Basil", "active");
const discontinued = product("3", "Carrot", "discontinued");

function product(id: string, name: string, status: StoreProduct["status"]): StoreProduct {
  return {
    id,
    category_id: "category",
    category_slug: "vegetables",
    sku: `SKU-${id}`,
    slug: name.toLowerCase(),
    unit_size: "1.0",
    unit_label_vi: "kg",
    unit_label_en: "kg",
    retail_price_vnd: "12000",
    csa_quota_group_id: null,
    csa_quota_group: null,
    csa_quota_cost: 0,
    primary_image_id: null,
    primary_image: null,
    status,
    translations: [{ locale: "en", name, description: "", short_description: "" }],
    created_at: "2026-07-20T00:00:00Z",
    updated_at: "2026-07-20T00:00:00Z",
  };
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>{children}</AdminQueryProvider>
    </AdminI18nProvider>
  );
}

beforeEach(() => {
  vi.mocked(listStoreCategories).mockResolvedValue([]);
});

it("keeps the rows on screen while a refresh loads, as other lists do", async () => {
  const list = vi.mocked(listStoreProducts);
  const page = { data: [active], meta: { page: 1, page_size: 30, total: 1 } };
  list.mockResolvedValueOnce(page);
  render(
    <StoreOrderProductPicker
      opened
      status="preparing"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  await screen.findByRole("checkbox", { name: /Select Basil/ });
  let finish!: () => void;
  list.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(page))));
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  // The refresh button alone shows the request: no loading line under the rows.
  expect(screen.getByRole("checkbox", { name: /Select Basil/ })).toBeVisible();
  expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
  act(finish);
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
});

it("hides a failed refresh while retrying and keeps the rows, as other lists do", async () => {
  const list = vi.mocked(listStoreProducts);
  const page = { data: [active], meta: { page: 1, page_size: 30, total: 1 } };
  list.mockResolvedValueOnce(page).mockRejectedValueOnce(new Error("offline"));
  render(
    <StoreOrderProductPicker
      opened
      status="preparing"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  await screen.findByRole("checkbox", { name: /Select Basil/ });
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  let finish!: () => void;
  list.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(page))));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(screen.getByRole("checkbox", { name: /Select Basil/ })).toBeVisible();
  act(finish);
  await waitFor(() => expect(screen.getByRole("button", { name: "Refresh" })).toBeEnabled());
});

it("refreshes the applied catalog while preserving page, status, selection and the search draft", async () => {
  const list = vi.mocked(listStoreProducts);
  list.mockResolvedValue({ data: [active], meta: { page: 1, page_size: 1, total: 2 } });
  render(
    <StoreOrderProductPicker
      opened
      status="preparing"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  const input = screen.getByRole("searchbox");
  expect(input).toHaveAttribute("placeholder", "Name or product code");
  fireEvent.change(input, { target: { value: "basil" } });
  fireEvent.submit(input.closest("form")!);
  await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      {
        page: 2,
        search: "basil",
        order_kind: "historical",
        stock_status: "in_stock",
        status: "active",
      },
      expect.any(AbortSignal),
    ),
  );
  fireEvent.change(input, { target: { value: "unsent draft" } });
  expect(screen.getByText("Applied search: basil")).toBeVisible();
  const calls = list.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(calls + 1));
  expect(list).toHaveBeenLastCalledWith(
    {
      page: 2,
      search: "basil",
      order_kind: "historical",
      stock_status: "in_stock",
      status: "active",
    },
    expect.any(AbortSignal),
  );
  expect(input).toHaveValue("unsent draft");
  expect(screen.getByRole("checkbox", { name: /Select Basil/ })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      { page: 1, search: "", order_kind: "historical", stock_status: "in_stock", status: "active" },
      expect.any(AbortSignal),
    ),
  );
  expect(input).toHaveValue("");
  expect(screen.getByRole("button", { name: "1 selected" })).toBeVisible();
});

it("shows catalog thumbnails beside the product identity in browse and selection review", async () => {
  const imageProduct = {
    ...active,
    primary_image: {
      id: "product-image",
      url: "http://localhost:3000/media/basil.webp",
      width: 600,
      height: 400,
      variants: [{ url: "http://localhost:3000/media/basil-small.webp", width: 120, height: 80 }],
    },
  };
  vi.mocked(listStoreProducts).mockResolvedValue({
    data: [imageProduct, discontinued],
    meta: { page: 1, page_size: 30, total: 2 },
  });
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  const checkbox = await screen.findByRole("checkbox", { name: /Select Basil/ });
  const row = within(checkbox.closest("tr")!);
  expect(row.getByRole("presentation")).toHaveAttribute(
    "src",
    "http://localhost:3000/media/basil-small.webp",
  );
  expect(
    within(screen.getByRole("row", { name: /Select Carrot/ })).queryByRole("presentation"),
  ).not.toBeInTheDocument();
  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole("button", { name: "1 selected" }));
  expect(screen.getByRole("presentation")).toHaveAttribute(
    "src",
    "http://localhost:3000/media/basil-small.webp",
  );
  expect(screen.getByText(imageProduct.sku)).toBeVisible();
  expect(listStoreProducts).toHaveBeenCalledTimes(1);
});

it("keeps the selection summary and actions outside the dialog's scrolling body", async () => {
  vi.mocked(listStoreProducts).mockResolvedValue({
    data: [active],
    meta: { page: 1, page_size: 30, total: 1 },
  });
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  await screen.findByRole("checkbox", { name: /Select Basil/ });
  const dialog = screen.getByRole("dialog", { name: "Add products" });
  const action = within(dialog).getByRole("button", { name: "Add products" });
  const footer = action.closest("footer");
  expect(footer).not.toBeNull();
  expect(footer).toContainElement(screen.getByText("0 selected"));
  expect(dialog.querySelector(".mantine-Modal-body")).not.toContainElement(action);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("lists the products on sale for a waiting order, only on open", async () => {
  const list = vi.mocked(listStoreProducts);
  list.mockResolvedValue({ data: [active], meta: { page: 1, page_size: 30, total: 1 } });
  const props = {
    status: "preparing",
    selected: [active],
    onClose: vi.fn(),
    onAdd: vi.fn(),
  } as const;
  const view = render(<StoreOrderProductPicker {...props} opened={false} />, { wrapper });
  expect(list).not.toHaveBeenCalled();
  view.rerender(<StoreOrderProductPicker {...props} opened />);
  expect(await screen.findByText("Basil")).toBeVisible();
  expect(list).toHaveBeenCalledWith(
    { page: 1, search: "", order_kind: "historical", stock_status: "in_stock", status: "active" },
    expect.any(AbortSignal),
  );
  expect(screen.getByRole("checkbox", { name: /Basil/ })).toBeDisabled();
});

it("keeps selections across delivered-order pages and searches", async () => {
  const list = vi.mocked(listStoreProducts);
  list.mockImplementation(async ({ page = 1, search, product_ids }) => ({
    data: product_ids ? [discontinued, active] : search || page === 2 ? [discontinued] : [active],
    meta: { page, page_size: product_ids ? 50 : 1, total: search ? 1 : 2 },
  }));
  const add = vi.fn();
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={add}
    />,
    { wrapper },
  );

  fireEvent.click(await screen.findByRole("checkbox", { name: /Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByRole("checkbox", { name: /Carrot/ })).toBeEnabled();
  expect(list).toHaveBeenLastCalledWith(
    { page: 2, search: "", order_kind: "historical", stock_status: "in_stock" },
    expect.any(AbortSignal),
  );

  fireEvent.change(screen.getByRole("searchbox", { name: "Search by product name or code" }), {
    target: { value: "Carrot" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  const carrot = await screen.findByRole("checkbox", { name: /Carrot/ });
  expect(list).toHaveBeenLastCalledWith(
    { page: 1, search: "Carrot", order_kind: "historical", stock_status: "in_stock" },
    expect.any(AbortSignal),
  );
  fireEvent.click(carrot);
  await waitFor(() => expect(screen.getByRole("button", { name: "Add products" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  await waitFor(() => expect(add).toHaveBeenCalledWith([active, discontinued]));
  expect(list).toHaveBeenLastCalledWith(
    { order_kind: "historical", product_ids: [active.id, discontinued.id] },
    expect.any(AbortSignal),
  );
});

it("keeps a selection visible when it disappears and lets the user remove it after verification", async () => {
  const list = vi.mocked(listStoreProducts);
  let changed = false;
  list.mockImplementation(async ({ page = 1, product_ids }) => {
    const eligible = changed ? [discontinued] : [active, discontinued];
    const data = product_ids
      ? eligible.filter(({ id }) => product_ids.includes(id))
      : eligible.slice(page - 1, page);
    return {
      data,
      meta: {
        page,
        page_size: product_ids ? 50 : 1,
        total: product_ids ? data.length : eligible.length,
      },
    };
  });
  const add = vi.fn();
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={add}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /Carrot/ }));
  changed = true;
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  await screen.findByRole("checkbox", { name: /Carrot/ });
  expect(screen.getByRole("button", { name: "2 selected" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  expect(
    await screen.findByText("This product cannot be used for the selected status."),
  ).toBeVisible();
  expect(screen.getByText("Basil")).toBeVisible();
  expect(screen.getByRole("button", { name: "Add products" })).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: /Remove Basil/ })).toHaveFocus();
  expect(add).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Remove Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  await waitFor(() => expect(add).toHaveBeenCalledWith([discontinued]));
});

it("keeps focus in the picker when removing a focused selected row", async () => {
  vi.mocked(listStoreProducts).mockResolvedValue({
    data: [active, discontinued],
    meta: { page: 1, page_size: 30, total: 2 },
  });
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: /Select Carrot/ }));
  fireEvent.click(screen.getByRole("button", { name: "2 selected" }));
  const basil = screen.getByRole("checkbox", { name: /Remove Basil/ });
  const carrot = screen.getByRole("checkbox", { name: /Remove Carrot/ });
  basil.focus();
  fireEvent.click(basil);
  expect(carrot).toHaveFocus();
  fireEvent.click(carrot);
  expect(screen.getByRole("button", { name: "Back to catalog" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Back to catalog" }));
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
});

it("selects only unadded products on the current page and explains when a whole page won't fit", async () => {
  const list = vi.mocked(listStoreProducts);
  const kale = product("4", "Kale", "active");
  list.mockResolvedValue({
    data: [active, discontinued, kale],
    meta: { page: 1, page_size: 30, total: 3 },
  });
  const props = { opened: true, status: "delivered", onClose: vi.fn(), onAdd: vi.fn() } as const;
  const view = render(<StoreOrderProductPicker {...props} selected={[active]} />, { wrapper });
  const selectPage = await screen.findByRole("checkbox", { name: /Select products on this page/ });
  fireEvent.click(selectPage);
  expect(screen.getByRole("button", { name: "2 selected" })).toBeEnabled();
  expect(screen.getByRole("checkbox", { name: /Select Basil/ })).toBeDisabled();
  fireEvent.click(selectPage);
  expect(screen.getByText("0 selected")).toBeVisible();

  const almostFull = [
    active,
    ...Array.from({ length: 48 }, (_, index) => ({ id: `extra-${index}` })),
  ];
  view.rerender(<StoreOrderProductPicker {...props} selected={almostFull} />);
  expect(selectPage).toBeDisabled();
  expect(screen.getByText("Up to 50 product lines per order.")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: /Select Carrot/ }));
  expect(screen.getByRole("checkbox", { name: /Select Kale/ })).toBeDisabled();
});

it("retains selections after a verification error and retries the same batch with fresh snapshots", async () => {
  const list = vi.mocked(listStoreProducts);
  const meta = { page: 1, page_size: 30, total: 1 };
  const updated = { ...active, sku: "RENAMED", retail_price_vnd: "16000" };
  list
    .mockResolvedValueOnce({ data: [active], meta })
    .mockRejectedValueOnce(new Error("network_error"))
    .mockResolvedValueOnce({ data: [updated], meta: { ...meta, page_size: 50 } });
  const add = vi.fn();
  render(
    <StoreOrderProductPicker
      opened
      status="preparing"
      selected={[]}
      onClose={vi.fn()}
      onAdd={add}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByRole("checkbox", { name: /Select Basil/ })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(add).toHaveBeenCalledWith([updated]));
  expect(list).toHaveBeenCalledTimes(3);
  expect(list).toHaveBeenLastCalledWith(
    { order_kind: "new", product_ids: [active.id] },
    expect.any(AbortSignal),
  );
});

it("discards a late verification after the modal closes", async () => {
  const list = vi.mocked(listStoreProducts);
  const response = { data: [active], meta: { page: 1, page_size: 50, total: 1 } };
  let finish = () => {};
  list.mockResolvedValueOnce(response).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(response);
      }),
  );
  const props = {
    status: "preparing",
    selected: [],
    onClose: vi.fn(),
    onAdd: vi.fn(),
  } as const;
  const view = render(<StoreOrderProductPicker {...props} opened />, { wrapper });
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  const signal = list.mock.calls[1]?.[1];
  expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
  view.rerender(<StoreOrderProductPicker {...props} opened={false} />);
  expect(signal?.aborted).toBe(true);
  await act(async () => finish());
  expect(props.onAdd).not.toHaveBeenCalled();
});

it("does not add products when a concurrent catalog read withdraws access", async () => {
  const list = vi.mocked(listStoreProducts);
  const response = { data: [active], meta: { page: 1, page_size: 50, total: 1 } };
  let denyPage = () => {};
  let finishVerification = () => {};
  list.mockImplementation(({ page, product_ids }) => {
    if (product_ids) {
      return new Promise((resolve) => {
        finishVerification = () => resolve(response);
      });
    }
    if (page === 2) {
      return new Promise((_resolve, reject) => {
        denyPage = () => reject(Object.assign(new Error("forbidden"), { status: 403 }));
      });
    }
    return Promise.resolve({ data: [active], meta: { page: 1, page_size: 1, total: 2 } });
  });
  const add = vi.fn();
  render(
    <StoreOrderProductPicker
      opened
      status="preparing"
      selected={[]}
      onClose={vi.fn()}
      onAdd={add}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  await act(async () => denyPage());
  expect(await screen.findByRole("alert")).toBeVisible();
  await act(async () => finishVerification());
  expect(add).not.toHaveBeenCalled();
  expect(screen.queryByText("Basil")).not.toBeInTheDocument();
});

it("lists a discontinued product on a waiting order but does not let the Admin choose it", async () => {
  const list = vi.mocked(listStoreProducts);
  list.mockResolvedValue({
    data: [active, discontinued],
    meta: { page: 1, page_size: 30, total: 2 },
  });
  const add = vi.fn();
  render(
    <StoreOrderProductPicker
      opened
      status="preparing"
      selected={[]}
      onClose={vi.fn()}
      onAdd={add}
    />,
    { wrapper },
  );
  expect(await screen.findByRole("checkbox", { name: /Select Carrot/ })).toBeDisabled();
  expect(
    screen.getByText("Discontinued, so it can only be chosen for a Delivered order."),
  ).toBeVisible();
  expect(screen.getByRole("checkbox", { name: /Select Basil/ })).toBeEnabled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Select products on this page/ }));
  expect(screen.getByRole("button", { name: "1 selected" })).toBeEnabled();
});

it("lets a delivered order choose a discontinued product and starts on every status", async () => {
  const list = vi.mocked(listStoreProducts);
  list.mockResolvedValue({
    data: [active, discontinued],
    meta: { page: 1, page_size: 30, total: 2 },
  });
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  expect(await screen.findByRole("checkbox", { name: /Select Carrot/ })).toBeEnabled();
  expect(list).toHaveBeenCalledWith(
    { page: 1, search: "", order_kind: "historical", stock_status: "in_stock" },
    expect.any(AbortSignal),
  );
  expect(
    screen.queryByText("Discontinued, so it can only be chosen for a Delivered order."),
  ).not.toBeInTheDocument();
});

it("filters the catalog by category and status and returns to page one", async () => {
  const list = vi.mocked(listStoreProducts);
  vi.mocked(listStoreCategories).mockResolvedValue([
    {
      id: "category",
      parent_id: null,
      slug: "vegetables",
      is_active: true,
      depth: 1,
      translations: [{ locale: "en", name: "Vegetables" }],
    },
  ] as never);
  list.mockResolvedValue({ data: [active], meta: { page: 1, page_size: 1, total: 2 } });
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  await screen.findByRole("checkbox", { name: /Select Basil/ });
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      { page: 2, search: "", order_kind: "historical", stock_status: "in_stock" },
      expect.any(AbortSignal),
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
  await waitFor(() => expect(screen.getByRole("dialog", { name: "Filter (1)" })).toHaveFocus());
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole("combobox", { name: "Status" }));
  fireEvent.click(screen.getByRole("option", { name: "Discontinued" }));
  expect(list).toHaveBeenLastCalledWith(
    { page: 2, search: "", order_kind: "historical", stock_status: "in_stock" },
    expect.any(AbortSignal),
  );
  fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
  fireEvent.click(screen.getByRole("option", { name: "Vegetables" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      {
        page: 1,
        search: "",
        order_kind: "historical",
        stock_status: "in_stock",
        status: "discontinued",
        category_id: "category",
      },
      expect.any(AbortSignal),
    ),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Filter (3)" }));
  await waitFor(() => expect(screen.getByRole("dialog", { name: "Filter (3)" })).toHaveFocus());
  expect(screen.getByRole("combobox", { name: "Category" })).toHaveValue("Vegetables");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("restores the picker Escape action after review removes an open filter", async () => {
  vi.mocked(listStoreProducts).mockResolvedValue({
    data: [active],
    meta: { page: 1, page_size: 30, total: 1 },
  });
  const close = vi.fn();
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={close}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
  // Assistive technology can activate a control without a preceding pointer event.
  fireEvent.click(screen.getByRole("button", { name: "1 selected" }));
  expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole("button", { name: "Back to catalog" }), { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
});

it("verifies the whole selection after category and status filters hide an earlier product", async () => {
  vi.mocked(listStoreCategories).mockResolvedValue([
    {
      id: "category",
      parent_id: null,
      slug: "vegetables",
      is_active: true,
      depth: 1,
      translations: [{ locale: "en", name: "Vegetables" }],
    },
  ] as never);
  const freshActive = { ...active, retail_price_vnd: "15000" };
  vi.mocked(listStoreProducts).mockImplementation(async ({ product_ids, status }) => ({
    data: product_ids
      ? [freshActive, discontinued]
      : status === "discontinued"
        ? [discontinued]
        : [active],
    meta: { page: 1, page_size: product_ids ? 50 : 30, total: product_ids ? 2 : 1 },
  }));
  const add = vi.fn();
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={add}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Category" }));
  fireEvent.click(screen.getByRole("option", { name: "Vegetables" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
  fireEvent.click(screen.getByRole("option", { name: "Discontinued" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Carrot/ }));
  expect(screen.queryByRole("checkbox", { name: /Select Basil/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  await waitFor(() => expect(add).toHaveBeenCalledExactlyOnceWith([freshActive, discontinued]));
  expect(listStoreProducts).toHaveBeenLastCalledWith(
    { order_kind: "historical", product_ids: [active.id, discontinued.id] },
    expect.any(AbortSignal),
  );
});

it("dismisses only the filter draft on Escape without closing the picker or losing selected products", async () => {
  vi.mocked(listStoreProducts).mockResolvedValue({
    data: [active],
    meta: { page: 1, page_size: 30, total: 1 },
  });
  const onClose = vi.fn();
  const view = render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={onClose}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
  fireEvent.click(screen.getByRole("option", { name: "Discontinued" }));
  const statusControl = screen.getByRole("combobox", { name: "Status" });
  fireEvent.click(statusControl);
  fireEvent.keyDown(statusControl, { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Apply" })).toBeVisible();
  fireEvent.keyDown(screen.getByRole("button", { name: "Apply" }), { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /Select Basil/ })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
  expect(screen.getByRole("combobox", { name: "Status" })).toHaveValue("All");
  expect(listStoreProducts).toHaveBeenCalledTimes(1);
  view.rerender(
    <StoreOrderProductPicker
      opened={false}
      status="delivered"
      selected={[]}
      onClose={onClose}
      onAdd={vi.fn()}
    />,
  );
  view.rerender(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={onClose}
      onAdd={vi.fn()}
    />,
  );
  await screen.findByRole("checkbox", { name: /Select Basil/ });
  fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
});

it("explains a category load failure and retries on refresh without losing selection", async () => {
  vi.mocked(listStoreCategories).mockRejectedValueOnce(new Error("network_error"));
  vi.mocked(listStoreProducts).mockResolvedValue({
    data: [active],
    meta: { page: 1, page_size: 1, total: 1 },
  });
  render(
    <StoreOrderProductPicker
      opened
      status="delivered"
      selected={[]}
      onClose={vi.fn()}
      onAdd={vi.fn()}
    />,
    { wrapper },
  );
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  const filter = screen.getByRole("button", { name: "Filter (1)" });
  fireEvent.click(filter);
  expect(
    await screen.findByText("Could not connect. Check your network connection and try again."),
  ).toBeVisible();
  expect(screen.getByRole("combobox", { name: "Category" })).toBeDisabled();
  fireEvent.click(filter);
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(vi.mocked(listStoreCategories)).toHaveBeenCalledTimes(2));
  fireEvent.click(filter);
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Category" })).toBeEnabled());
  expect(screen.getByRole("checkbox", { name: /Select Basil/ })).toBeChecked();
});

function chooseStock(filterButton: string, option: string) {
  fireEvent.click(screen.getByRole("button", { name: filterButton }));
  fireEvent.click(screen.getByRole("combobox", { name: "Stock" }));
  fireEvent.click(screen.getByRole("option", { name: option }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
}

it.each(["preparing", "delivered"] as const)(
  "starts a %s order on products in stock and clears that filter to every status",
  async (status) => {
    const list = vi.mocked(listStoreProducts);
    list.mockResolvedValue({ data: [], meta: { page: 1, page_size: 30, total: 0 } });
    render(
      <StoreOrderProductPicker
        opened
        status={status}
        selected={[]}
        onClose={vi.fn()}
        onAdd={vi.fn()}
      />,
      { wrapper },
    );
    expect(await screen.findByText("No products match these filters.")).toBeVisible();
    expect(list.mock.calls[0]?.[0]).toMatchObject({ stock_status: "in_stock" });
    fireEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
    expect(screen.getByRole("combobox", { name: "Stock" })).toHaveValue("In stock");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 1, stock_status: "all" }),
        expect.any(AbortSignal),
      ),
    );
    // Every status counts as no filter, so there is nothing left to clear.
    await waitFor(() => expect(screen.getByRole("button", { name: "Filter" })).toBeVisible());
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeDisabled();
  },
);

it("keeps selections across stock filters and verifies them without the stock status", async () => {
  const list = vi.mocked(listStoreProducts);
  list.mockImplementation(async ({ page = 1, stock_status, product_ids }) => ({
    data: product_ids ? [active] : stock_status === "out_of_stock" ? [discontinued] : [active],
    meta: { page, page_size: product_ids ? 50 : 1, total: product_ids ? 1 : 2 },
  }));
  const add = vi.fn();
  render(
    <StoreOrderProductPicker
      opened
      status="preparing"
      selected={[]}
      onClose={vi.fn()}
      onAdd={add}
    />,
    { wrapper },
  );
  const catalogQuery = { search: "", order_kind: "historical", status: "active" };
  fireEvent.click(await screen.findByRole("checkbox", { name: /Select Basil/ }));
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      { ...catalogQuery, page: 2, stock_status: "in_stock" },
      expect.any(AbortSignal),
    ),
  );
  chooseStock("Filter (1)", "All");
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      { ...catalogQuery, page: 1, stock_status: "all" },
      expect.any(AbortSignal),
    ),
  );
  chooseStock("Filter", "Out of stock");
  expect(await screen.findByRole("checkbox", { name: /Select Carrot/ })).toBeVisible();
  expect(screen.getByRole("button", { name: "1 selected" })).toBeEnabled();

  fireEvent.click(screen.getByRole("button", { name: "Filter (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await waitFor(() =>
    expect(list).toHaveBeenLastCalledWith(
      { ...catalogQuery, page: 1, stock_status: "all" },
      expect.any(AbortSignal),
    ),
  );

  await waitFor(() => expect(screen.getByRole("button", { name: "Add products" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  await waitFor(() => expect(add).toHaveBeenCalledWith([active]));
  expect(list).toHaveBeenLastCalledWith(
    { order_kind: "new", product_ids: [active.id] },
    expect.any(AbortSignal),
  );
});
