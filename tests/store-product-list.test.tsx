import { selectOption } from "./select-option";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deferred } from "@/tests/deferred";

import { StoreProductList } from "@/components/store-product-list";
import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminShell } from "@/components/admin-shell";
import * as storeCategories from "@/lib/store-categories";
import { adminDictionaries } from "@/lib/admin-i18n";
import { ADMIN_SESSION_CHANGED_EVENT } from "@/lib/client-api";

const mocks = vi.hoisted(() => ({
  search: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
  categories: vi.fn(),
  products: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  useSearchParams: () => mocks.search,
  usePathname: () => "/store-catalog/products",
}));
vi.mock("@/lib/commerce-api", () => ({
  listStoreCategories: mocks.categories,
  listStoreProducts: mocks.products,
}));

beforeEach(() => {
  mocks.search = new URLSearchParams("page=2&search=rau&status=draft");
  mocks.push.mockReset();
  mocks.replace.mockReset();
  mocks.categories.mockReset();
  mocks.products.mockReset();
  mocks.categories.mockResolvedValue([]);
  mocks.products.mockImplementation(async ({ page = 1 }) => ({
    data: [],
    meta: { page, page_size: 30, total: 70 },
  }));
});
afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.adminPageSession;
});

function renderList(element = <StoreProductList />) {
  return render(element, {
    wrapper: ({ children }) => <AdminI18nProvider initialLocale="vi">{children}</AdminI18nProvider>,
  });
}

it("shows the subtitle of the same translation between the name and SKU", async () => {
  mocks.search = new URLSearchParams();
  const result = productPage("Rau", 1, 1);
  mocks.products.mockResolvedValue({
    ...result,
    data: [
      {
        ...result.data[0],
        translations: [
          { locale: "vi", name: "Rau", subtitle: "Canh tác tự nhiên" },
          { locale: "en", name: "Greens", subtitle: "English subtitle" },
        ],
      },
    ],
  });
  renderList();
  const name = await screen.findByRole("link", { name: "Rau" });
  const subtitle = screen.getByText("Canh tác tự nhiên");
  expect(name.compareDocumentPosition(subtitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(
    subtitle.compareDocumentPosition(screen.getByText("RAU-01")) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(screen.queryByText("English subtitle")).not.toBeInTheDocument();
});

it("does not independently fallback to another language's subtitle", async () => {
  mocks.search = new URLSearchParams();
  const result = productPage("Rau", 1, 1);
  mocks.products.mockResolvedValue({
    ...result,
    data: [
      {
        ...result.data[0],
        translations: [
          { locale: "vi", name: "Rau", subtitle: " " },
          { locale: "en", name: "Greens", subtitle: "English subtitle" },
        ],
      },
    ],
  });
  renderList();
  await screen.findByRole("link", { name: "Rau" });
  expect(screen.queryByText("English subtitle")).not.toBeInTheDocument();
});

describe("store product sorting", () => {
  const copy = adminDictionaries.vi.storeCatalog;
  const heading = (name: string) => screen.getByRole("columnheader", { name });

  it("asks the server for the chosen order and returns to the first page", async () => {
    mocks.search = new URLSearchParams("page=2&status=draft");
    mocks.products.mockResolvedValue(productPage("Rau", 2, 70));
    const view = renderList();
    const byName = await screen.findByRole("button", { name: copy.productName });
    byName.focus();
    fireEvent.click(byName);
    expect(mocks.push).toHaveBeenLastCalledWith(
      "/store-catalog/products?status=draft&sort=name_asc",
      { scroll: false },
    );

    mocks.search = new URLSearchParams("status=draft&sort=name_asc");
    mocks.products.mockResolvedValue(productPage("Rau", 1, 70));
    view.rerender(<StoreProductList />);
    const link = await screen.findByRole("link", { name: "Rau" });
    expect(mocks.products).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: "name_asc", locale: "vi", status: "draft", page: 1 }),
      expect.any(AbortSignal),
    );
    expect(link.getAttribute("href")).toContain("sort=name_asc");
    expect(heading(copy.productName)).toHaveAttribute("aria-sort", "ascending");
    expect(screen.getByRole("button", { name: copy.productName })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: copy.productName }));
    expect(mocks.push).toHaveBeenLastCalledWith(
      "/store-catalog/products?status=draft&sort=name_desc",
      { scroll: false },
    );
  });

  it("shows the default order and leaves it out of the request", async () => {
    mocks.search = new URLSearchParams("sort=sku_asc");
    mocks.products.mockResolvedValue(productPage("Rau", 1, 1));
    renderList();
    await screen.findByRole("link", { name: "Rau" });
    expect(mocks.products).toHaveBeenLastCalledWith(
      expect.objectContaining({ sort: undefined, locale: undefined }),
      expect.any(AbortSignal),
    );
    expect(heading(copy.updatedAt)).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(screen.getByRole("button", { name: copy.updatedAt }));
    expect(mocks.push).toHaveBeenLastCalledWith("/store-catalog/products?sort=updated_asc", {
      scroll: false,
    });
  });

  it("keeps the sort order when filters are cleared", async () => {
    mocks.search = new URLSearchParams("status=draft&sort=price_asc");
    renderList();
    await screen.findByText("70 kết quả");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
    expect(mocks.push).toHaveBeenLastCalledWith("/store-catalog/products?sort=price_asc", {
      scroll: false,
    });
  });
});

describe("store product filters", () => {
  it("uses a single toolbar create action and preserves the applied list context in record links", async () => {
    mocks.search = new URLSearchParams(
      "search=rau%20c%E1%BA%A3i&status=discontinued&category_id=category-1&csa_eligible=false&page=2&returnTo=https://example.org",
    );
    mocks.products.mockResolvedValue(productPage("Rau cải", 2, 70));
    renderList();

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: /quay lại/i })).not.toBeInTheDocument();
    const create = screen.getAllByRole("link", { name: "Thêm sản phẩm" });
    expect(create).toHaveLength(1);
    const detail = await screen.findByRole("link", { name: "Rau cải" });

    for (const [link, pathname] of [
      [create[0], "/store-catalog/products/new"],
      [detail, "/store-catalog/products/product-1"],
    ] as const) {
      const url = new URL((link as HTMLAnchorElement).href);
      expect(url.pathname).toBe(pathname);
      expect(Object.fromEntries(url.searchParams)).toEqual({
        search: "rau cải",
        status: "discontinued",
        category_id: "category-1",
        csa_eligible: "false",
        page: "2",
      });
    }
  });

  it("loads deep-linked filters and keeps changes in the URL for Back navigation", async () => {
    renderList();
    await waitFor(() =>
      expect(mocks.products).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2, search: "rau", status: "draft" }),
        expect.any(AbortSignal),
      ),
    );
    await screen.findByText("70 kết quả");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
    selectOption(screen.getByRole("combobox", { name: "Hình thức bán" }), "true");
    expect(mocks.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(mocks.push).toHaveBeenCalledWith(
      "/store-catalog/products?search=rau&status=draft&csa_eligible=true",
      { scroll: false },
    );
  });

  it("includes new weighted drafts by default and preserves the explicit selling filter", async () => {
    mocks.search = new URLSearchParams();
    mocks.products.mockImplementation(async ({ status, page = 1 }) => {
      const draft = {
        ...productPage("Thịt bò", page, 1).data[0],
        status: "draft",
        sale_mode: "weight",
        retail_price_vnd: "180500",
      };
      const data = status === "active" ? [] : [draft];
      return { data, meta: { page, page_size: 30, total: data.length } };
    });
    const view = renderList();
    expect(await screen.findByRole("link", { name: "Thịt bò" })).toBeVisible();
    expect(screen.getByText("180.500 ₫/kg")).toBeVisible();
    expect(mocks.products).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: undefined, page: 1 }),
      expect.any(AbortSignal),
    );

    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    expect(screen.getByRole("combobox", { name: "Trạng thái" })).toHaveValue("Tất cả");
    selectOption(screen.getByRole("combobox", { name: "Trạng thái" }), "active");
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(mocks.push).toHaveBeenCalledWith("/store-catalog/products?status=active", {
      scroll: false,
    });
    mocks.search = new URLSearchParams("status=active");
    view.rerender(<StoreProductList />);
    await waitFor(() =>
      expect(mocks.products).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "active", page: 1 }),
        expect.any(AbortSignal),
      ),
    );
    expect(screen.queryByRole("link", { name: "Thịt bò" })).not.toBeInTheDocument();
  });

  it("keeps the pager with the results but outside the horizontally scrollable table", async () => {
    mocks.products.mockResolvedValue(productPage("Rau muống", 2, 70));
    renderList();
    const scrollRegion = await screen.findByRole("region", { name: "Sản phẩm" });
    const table = within(scrollRegion).getByRole("table");
    const pager = screen.getByRole("navigation", { name: "Trang 2/3" });
    const divider = screen.getByRole("separator");

    expect(scrollRegion).toHaveAttribute("tabindex", "0");
    expect(within(table).getByRole("link", { name: "Rau muống" })).toHaveAttribute(
      "href",
      "/store-catalog/products/product-1?search=rau&status=draft&page=2",
    );
    expect(scrollRegion).not.toContainElement(divider);
    expect(scrollRegion).not.toContainElement(pager);
    expect(scrollRegion.parentElement).toContainElement(divider);
    expect(scrollRegion.parentElement).toContainElement(pager);
    expect(screen.getAllByText("70 kết quả")).toHaveLength(1);

    fireEvent.click(within(pager).getByRole("button", { name: "Sau" }));
    expect(mocks.push).toHaveBeenCalledWith(
      "/store-catalog/products?page=3&search=rau&status=draft",
      {
        scroll: false,
      },
    );
    expect(mocks.products).toHaveBeenCalledTimes(1);
    expect(mocks.categories).toHaveBeenCalledTimes(1);
  });

  it.each(["lower", "upper"])("keeps category deselection for %s-case UUIDs", async (format) => {
    const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    mocks.search = new URLSearchParams({
      category_id: format === "upper" ? id.toUpperCase() : id,
      search: "rau",
      status: "draft",
    });
    mocks.categories.mockResolvedValue([{ id, slug: "rau", translations: [] }]);
    renderList();
    await screen.findByText("70 kết quả");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (2)" }));
    const category = screen.getByRole("combobox", { name: "Danh mục" });
    expect(category).toHaveValue("rau");
    expect(
      screen.queryByText(adminDictionaries.vi.storeCatalog.missingCategory),
    ).not.toBeInTheDocument();
    selectOption(category, id);
    expect(category).toHaveValue(adminDictionaries.vi.storeCatalog.all);
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(mocks.push).toHaveBeenCalledWith("/store-catalog/products?search=rau&status=draft", {
      scroll: false,
    });
  });

  it("only warns about a stale category after loading and lets the user replace it", async () => {
    const categories = deferred<{ id: string; slug: string; translations: [] }[]>();
    mocks.categories.mockReturnValueOnce(categories.promise);
    mocks.search = new URLSearchParams("search=rau&category_id=old&status=draft&page=2");
    renderList();
    await screen.findByText("70 kết quả");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (2)" }));
    const warning = "Danh mục đã chọn không còn trong danh sách.";
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    await act(async () => categories.resolve([{ id: "new", slug: "rau", translations: [] }]));
    expect(await screen.findByText(warning)).toBeVisible();
    selectOption(screen.getByRole("combobox", { name: "Danh mục" }), "new");
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
    expect(mocks.push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    expect(mocks.push).toHaveBeenCalledWith(
      "/store-catalog/products?search=rau&category_id=new&status=draft",
      { scroll: false },
    );
  });

  it("clears the filters and page while preserving search", async () => {
    mocks.search = new URLSearchParams(
      "page=2&search=rau&category_id=category-1&status=draft&csa_eligible=false",
    );
    renderList();
    await screen.findByText("70 kết quả");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (3)" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Xóa bộ lọc" }));
    expect(screen.getByRole("searchbox")).toHaveValue("rau");
    expect(mocks.push).toHaveBeenCalledWith("/store-catalog/products?search=rau", {
      scroll: false,
    });
  });

  it("replaces only the invalid page when a filtered result set shrinks", async () => {
    mocks.search = new URLSearchParams(
      "search=rau&status=discontinued&category_id=category-1&csa_eligible=false&page=4",
    );
    mocks.products
      .mockResolvedValueOnce({ data: [], meta: { page: 4, page_size: 30, total: 32 } })
      .mockResolvedValueOnce(productPage("Rau muống", 2, 32));
    const view = renderList();
    await waitFor(() =>
      expect(mocks.replace).toHaveBeenCalledWith(
        "/store-catalog/products?search=rau&category_id=category-1&status=discontinued&csa_eligible=false&page=2",
        { scroll: false },
      ),
    );
    mocks.search = new URLSearchParams(
      new URL(mocks.replace.mock.calls[0][0], "https://example.org").search,
    );
    view.rerender(<StoreProductList />);
    await screen.findByRole("link", { name: "Rau muống" });
    expect(mocks.products).toHaveBeenLastCalledWith(
      {
        page: 2,
        search: "rau",
        category_id: "category-1",
        status: "discontinued",
        csa_eligible: false,
      },
      expect.any(AbortSignal),
    );
    expect(mocks.replace).toHaveBeenCalledTimes(1);
  });

  it("shows product dates in the shared dd/MM/yyyy admin format", async () => {
    mocks.products.mockResolvedValue({
      data: [
        {
          id: "product-1",
          sku: "RAU-01",
          category_id: "category-1",
          category_slug: "rau",
          translations: [{ locale: "vi", name: "Rau muống" }],
          primary_image: null,
          retail_price_vnd: "10000",
          csa_quota_group_id: null,
          status: "active",
          updated_at: "2026-10-15T00:00:00Z",
        },
      ],
      meta: { page: 2, page_size: 30, total: 70 },
    });
    renderList();
    expect(await screen.findByText("Rau muống")).toBeVisible();
    expect(screen.getByText("15/10/2026")).toBeVisible();
  });

  it("distinguishes loading and a completed empty result with applied filters", async () => {
    mocks.search = new URLSearchParams("search=rau&status=draft");
    const pending = deferred<{
      data: [];
      meta: { page: number; page_size: number; total: number };
    }>();
    mocks.products.mockReturnValueOnce(pending.promise);
    renderList();
    const copy = adminDictionaries.vi.storeCatalog;
    expect(screen.getByRole("status")).toHaveTextContent(copy.loading);
    expect(screen.queryByText(copy.noMatchingProducts)).not.toBeInTheDocument();
    await act(async () =>
      pending.resolve({ data: [], meta: { page: 1, page_size: 30, total: 0 } }),
    );
    expect(screen.getByText(copy.noMatchingProducts)).toBeVisible();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("hides rows and totals for superseded filter and page requests", async () => {
    const oldFilter = deferred<ReturnType<typeof productPage>>();
    const newPage = deferred<ReturnType<typeof productPage>>();
    mocks.products
      .mockResolvedValueOnce(productPage("Previous query", 2, 70))
      .mockReturnValueOnce(oldFilter.promise)
      .mockReturnValueOnce(newPage.promise);
    const view = renderList();
    expect(await screen.findByText("Previous query")).toBeVisible();
    expect(screen.getByText("70 kết quả")).toBeVisible();

    mocks.search = new URLSearchParams("status=all");
    view.rerender(<StoreProductList />);
    expect(screen.queryByText("Previous query")).not.toBeInTheDocument();
    expect(screen.queryByText("70 kết quả")).not.toBeInTheDocument();
    const oldSignal = mocks.products.mock.calls[1][1] as AbortSignal;
    expect(oldSignal.aborted).toBe(false);

    mocks.search = new URLSearchParams("status=all&page=3");
    view.rerender(<StoreProductList />);
    expect(oldSignal.aborted).toBe(true);
    await act(async () => newPage.reject(new Error("network_error")));
    expect(screen.getByRole("alert")).toHaveTextContent(adminDictionaries.vi.common.networkError);
    await act(async () => oldFilter.resolve(productPage("Late response", 1, 42)));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("42 kết quả")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeVisible();
  });

  it.each([403, 401])("retires rows and categories when a refresh receives %s", async (status) => {
    const pending = deferred<ReturnType<typeof productPage>>();
    mocks.search = new URLSearchParams();
    mocks.categories.mockResolvedValue([
      { id: "category-1", slug: "rau", translations: [{ locale: "vi", name: "Tên danh mục" }] },
    ]);
    mocks.products
      .mockResolvedValueOnce(productPage("Protected product", 1, 70))
      .mockReturnValueOnce(pending.promise);
    renderList();
    expect(await screen.findByText("Protected product")).toBeVisible();
    expect(within(screen.getByRole("table")).getByText("Tên danh mục")).toBeVisible();
    const refresh = screen.getByRole("button", { name: "Làm mới danh sách" });
    fireEvent.click(refresh);
    expect(screen.getByText("Protected product")).toBeVisible();
    expect(refresh).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await act(async () =>
      pending.reject(
        Object.assign(new Error(status === 403 ? "forbidden" : "session_expired"), { status }),
      ),
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("Tên danh mục")).not.toBeInTheDocument();
    expect(screen.queryByText("70 kết quả")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeVisible();
  });

  it("requires a fresh catalog read after the category filter loses access", async () => {
    const category = deferred<[]>();
    const products = deferred<ReturnType<typeof productPage>>();
    mocks.search = new URLSearchParams();
    mocks.categories.mockReturnValueOnce(category.promise);
    mocks.products
      .mockResolvedValueOnce(productPage("Original list", 1, 70))
      .mockReturnValueOnce(products.promise);
    renderList();
    expect(await screen.findByText("Original list")).toBeVisible();
    await act(async () => category.reject(Object.assign(new Error("forbidden"), { status: 403 })));
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("70 kết quả")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(mocks.products).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Original list")).not.toBeInTheDocument();
    await act(async () => products.resolve(productPage("Verified list", 1, 1)));
    expect(screen.getByText("Verified list")).toBeVisible();
  });

  it("unmounts the protected list and aborts refresh when the bound session changes", async () => {
    const pending = deferred<ReturnType<typeof productPage>>();
    mocks.search = new URLSearchParams();
    mocks.products
      .mockResolvedValueOnce(productPage("Old session product", 1, 70))
      .mockReturnValueOnce(pending.promise);
    renderList(
      <AdminShell
        user={{ name: "Admin", email: null, login_phone_number: null }}
        sessionBinding="catalog-session"
      >
        <StoreProductList />
      </AdminShell>,
    );
    expect(await screen.findByText("Old session product")).toBeVisible();
    fireEvent.submit(screen.getByRole("search"));
    const signal = mocks.products.mock.calls[1][1] as AbortSignal;
    act(() => {
      window.dispatchEvent(
        new CustomEvent(ADMIN_SESSION_CHANGED_EVENT, { detail: "catalog-session" }),
      );
    });
    expect(signal.aborted).toBe(true);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    await act(async () => pending.resolve(productPage("Late old session product", 1, 70)));
    expect(screen.queryByText("Late old session product")).not.toBeInTheDocument();
  });
});

function productPage(name: string, page: number, total: number) {
  return {
    data: [
      {
        id: "product-1",
        sku: "RAU-01",
        category_id: "category-1",
        category_slug: "rau",
        translations: [{ locale: "vi", name }],
        primary_image: null,
        retail_price_vnd: "10000",
        csa_quota_group_id: null,
        status: "active",
        updated_at: "2026-10-15T00:00:00Z",
      },
    ],
    meta: { page, page_size: 30, total },
  };
}

it("reloads category choices on refresh without dropping the applied filters", async () => {
  mocks.search = new URLSearchParams("category_id=old&search=rau");
  mocks.categories.mockResolvedValueOnce([{ id: "old", slug: "rau", translations: [] }]);
  renderList();
  await screen.findByText("70 kết quả");
  fireEvent.click(screen.getByRole("button", { name: "Làm mới danh sách" }));
  await waitFor(() => expect(mocks.categories).toHaveBeenCalledTimes(2));
  const filter = screen.getByRole("button", { name: "Bộ lọc (1)" });
  await waitFor(() => expect(filter).toBeEnabled());
  fireEvent.click(filter);
  expect(await screen.findByText(adminDictionaries.vi.storeCatalog.missingCategory)).toBeVisible();
  expect(mocks.products).toHaveBeenLastCalledWith(
    expect.objectContaining({ category_id: "old", search: "rau" }),
    expect.any(AbortSignal),
  );
  expect(mocks.push).not.toHaveBeenCalled();
});

it("reuses the category paths shown in the table when opening the filter", async () => {
  const build = vi.spyOn(storeCategories, "buildCategoryOptions");
  try {
    mocks.categories.mockResolvedValue([{ id: "category-1", slug: "greens", translations: [] }]);
    mocks.products.mockResolvedValue(productPage("Rau", 2, 70));
    renderList();
    await screen.findByText("greens");
    build.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
    selectOption(screen.getByRole("combobox", { name: "Danh mục" }), "category-1");
    expect(build).not.toHaveBeenCalled();
  } finally {
    build.mockRestore();
  }
});
