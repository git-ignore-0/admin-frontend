import { observeDashboardChanges } from "./dashboard-events";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect, useState, useSyncExternalStore } from "react";
import { deferred } from "@/tests/deferred";
import { selectOption } from "@/tests/select-option";

import { FarmList } from "@/components/farm-list";
import { FarmEditor } from "@/components/farm-editor";
import { FarmProducts } from "@/components/farm-products";
import { StockFarmBatches } from "@/components/stock-farm-batches";
import { FarmStockBatches } from "@/components/farm-stock-batches";
import { FarmSourceDeleteDialog } from "@/components/farm-source-delete-dialog";
import { FarmDetail } from "@/components/farm-detail";
import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import {
  AdminBreadcrumbProvider,
  useAdminBreadcrumbs,
} from "@/components/admin-breadcrumb-context";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ToastProvider } from "@/components/toast-provider";
import {
  farmAccess,
  farmDetailKey,
  farmListKey,
  farmProductLinkWriteKey,
  farmSupplyKey,
} from "@/lib/farm-query";
import { farmBatchQuery, farmSourceQuery } from "@/lib/farm-supply-query";
import { stockReportKey } from "@/lib/stock-ledger-api";
import type {
  AvailableFarmProduct,
  Farm,
  FarmProduct,
  FarmProductDetail,
  FarmProductListItem,
  FarmStockBatch,
  LinkableFarmProduct,
  MediaAsset,
  StoreCategory,
  TrackerFarm,
} from "@/lib/types";

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  save: vi.fn(),
  upload: vi.fn(),
  deleteImage: vi.fn(),
  linked: vi.fn(),
  add: vi.fn(),
  recoverAdd: vi.fn(),
  source: vi.fn(),
  bulkRemove: vi.fn(),
  recoverBulkRemove: vi.fn(),
  batches: vi.fn(),
  updateBatch: vi.fn(),
  cancelBatch: vi.fn(),
  deleteBatch: vi.fn(),
  getBatch: vi.fn(),
  deleteSource: vi.fn(),
  writeOff: vi.fn(),
  productDetail: vi.fn(),
  categories: vi.fn(),
  available: vi.fn(),
  removeFarm: vi.fn(),
  tracker: vi.fn(),
  enableTracker: vi.fn(),
  updateTracker: vi.fn(),
  disableTracker: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  farmerLink: vi.fn(),
}));
// The independent link section has its own tests; provide its confirmed read here.
vi.mock("@/lib/farm-supply-request-api", () => ({
  farmerLink: mocks.farmerLink,
}));

vi.mock("@/lib/commerce-api", () => ({
  getStoreProduct: mocks.productDetail,
  listStoreCategories: mocks.categories,
}));
vi.mock("@/lib/farms-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/farms-api")>()),
  listFarms: mocks.list,
  getFarm: mocks.get,
  getFarmTracker: mocks.tracker,
  enableFarmTracker: mocks.enableTracker,
  updateFarmTracker: mocks.updateTracker,
  disableFarmTracker: mocks.disableTracker,
  saveFarm: mocks.save,
  deleteFarm: mocks.removeFarm,
  uploadFarmImage: mocks.upload,
  deleteFarmImage: mocks.deleteImage,
  listFarmProducts: mocks.linked,
  listAvailableFarmProducts: mocks.available,
  linkFarmProducts: mocks.add,
  recoverFarmProductLinking: mocks.recoverAdd,
  getFarmProduct: mocks.source,
  removeFarmProductsBulk: mocks.bulkRemove,
  recoverFarmProductBulkRemove: mocks.recoverBulkRemove,
  listFarmStockBatches: mocks.batches,
  updateFarmStockBatch: mocks.updateBatch,
  cancelFarmStockBatch: mocks.cancelBatch,
  deleteFarmStockBatch: mocks.deleteBatch,
  getFarmStockBatch: mocks.getBatch,
  deleteFarmProduct: mocks.deleteSource,
  createFarmStockWriteOff: mocks.writeOff,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, push: mocks.push, refresh: mocks.refresh }),
  useSearchParams: () => useSyncExternalStore(subscribeRoute, readSearch),
}));

let search = new URLSearchParams();
const readSearch = () => search;
function subscribeRoute(listener: () => void) {
  window.addEventListener("test:farm-navigation", listener);
  return () => window.removeEventListener("test:farm-navigation", listener);
}
function setRoute(href: string) {
  search = new URL(href, "https://admin.example.test").searchParams;
  window.dispatchEvent(new Event("test:farm-navigation"));
}

const farm = {
  id: "farm-1",
  name_vi: "Nông trại Xanh",
  name_en: "Green Farm",
  location_vi: "Đà Lạt",
  location_en: "Da Lat",
  contact_phone: "",
  description_vi: "Rau sạch",
  description_en: "Organic greens",
  image: null,
  photos: [],
  is_active: true,
  in_stock_product_count: 8,
  out_of_stock_product_count: 4,
  capabilities: { delete: { allowed: true, reasons: [], revision: "c".repeat(64) } },
  version: 2,
  created_at: "2026-01-01",
  updated_at: "2026-10-15",
} as Farm;
const supplyingDeleteReason = {
  code: "supplying_product" as const,
  id: "22222222-2222-4222-8222-222222222222",
  label: "RAU-01",
  name_vi: "Rau muống",
  name_en: "Water spinach",
};
const orderDeleteReason = {
  code: "store_order" as const,
  id: "33333333-3333-4333-8333-333333333333",
  label: "NFV-000123",
};
const trackerProfile: TrackerFarm = {
  ...farm,
  signup_count: 24,
  one_month_signup_count: 8,
  is_visible: true,
  sort_order: 0,
};
const product: AvailableFarmProduct = {
  id: "product-1",
  sku: "RAU-01",
  name_vi: "Rau muống",
  name_en: "Water spinach",
  unit_size: "500.000",
  unit_label_vi: "g",
  unit_label_en: "g",
};
const greensCategoryId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const fruitCategoryId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const categoryRoot: StoreCategory = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  parent_id: null,
  slug: "produce",
  sort_order: 0,
  is_active: true,
  depth: 1,
  has_children: true,
  product_count: 0,
  translations: [
    { locale: "vi", name: "Nông sản", description: "" },
    { locale: "en", name: "Produce", description: "" },
  ],
  created_at: "2026-10-26T00:00:00Z",
  updated_at: "2026-10-26T00:00:00Z",
};
const pickerCategories: StoreCategory[] = [
  categoryRoot,
  ...[
    { id: greensCategoryId, slug: "greens", nameVi: "Rau lá", nameEn: "Greens" },
    { id: fruitCategoryId, slug: "fruit", nameVi: "Trái cây", nameEn: "Fruit" },
  ].map(({ id, slug, nameVi, nameEn }) => ({
    ...categoryRoot,
    id,
    slug,
    parent_id: categoryRoot.id,
    depth: 2,
    has_children: false,
    product_count: 1,
    translations: [
      { locale: "vi" as const, name: nameVi, description: "" },
      { locale: "en" as const, name: nameEn, description: "" },
    ],
  })),
];
const unlinkedProduct: LinkableFarmProduct = {
  ...product,
  link_state: "unlinked",
  removed_source: null,
  primary_image: null,
};
const removedPickerProduct: LinkableFarmProduct = {
  ...product,
  id: "product-2",
  sku: "RAU-02",
  name_vi: "Cải ngọt",
  name_en: "Choy sum",
  link_state: "removed",
  removed_source: { id: "source-2", version: 4, supply_generation: 2 },
  primary_image: null,
};
const linkedProduct: FarmProductListItem = {
  primary_image: null,
  sale_mode: "unit",
  id: "link-1",
  farm_id: "farm-1",
  product_id: "product-1",
  sku: "RAU-01",
  name_vi: "Rau muống",
  name_en: "Water spinach",
  unit_size: "500.000",
  unit_label_vi: "gói",
  unit_label_en: "pack",
  is_active: true,
  supply_status: "supplying",
  removed_at: null,
  version: 2,
  supply_generation: 1,
  product_status: "active",
  initial_quantity: 10,
  net_sold_quantity: 0,
  available_quantity: 10,
  batch_count: 1,
  active_batch_count: 1,
  has_supply_history: true,
  next_expiry_date: "2026-11-01",
};
const supplying: FarmProductDetail = {
  ...linkedProduct,
  capabilities: {
    can_remove: true,
    can_create_batch: true,
    can_readd: false,
    blockers: { readd: { code: "farm_product_not_removed" } },
  },
};
const removedSupply: FarmProductDetail = {
  ...supplying,
  version: 3,
  supply_status: "removed",
  removed_at: "2026-10-31T03:00:00Z",
  capabilities: {
    can_remove: false,
    can_create_batch: false,
    can_readd: true,
    blockers: {
      remove: { code: "farm_product_removed" },
      create_batch: { code: "farm_product_removed" },
    },
  },
  is_active: false,
  initial_quantity: 0,
  available_quantity: 0,
  active_batch_count: 0,
  next_expiry_date: null,
};
function linkedResult<T>(data: T[], page = 1, total = data.length) {
  return { data, meta: { page, page_size: 20, total } };
}
function farmPhoto(id: string): MediaAsset {
  return { id, url: `/${id}.webp`, width: 120, height: 100, variants: [] };
}
function chooseFarmPhotos(...files: File[]) {
  fireEvent.change(screen.getByLabelText("Chọn ảnh"), { target: { files } });
}
function photoFile(name: string) {
  return new File(["image"], `${name}.webp`, { type: "image/webp" });
}
function CaptureQueryClient({ capture }: { capture: (client: QueryClient) => void }) {
  const client = useQueryClient();
  useEffect(() => capture(client), [capture, client]);
  return null;
}
function view(node: React.ReactNode, locale: "vi" | "en" = "vi") {
  const shell = (content: React.ReactNode) => (
    <AdminI18nProvider initialLocale={locale}>
      <ToastProvider>
        <AdminQueryProvider>{content}</AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>
  );
  const rendered = render(shell(node));
  return {
    ...rendered,
    change: (next: React.ReactNode) => rendered.rerender(shell(next)),
    close: () => rendered.rerender(shell(null)),
  };
}
function viewFarmInformation(extra?: React.ReactNode) {
  search = new URLSearchParams("tab=information");
  return view(
    <>
      {extra}
      <FarmDetail farmId={farm.id} />
    </>,
  );
}
async function saveFarmInformation() {
  const save = screen.getByRole("button", { name: "Lưu thay đổi" });
  await waitFor(() => expect(save).toBeEnabled());
  await act(async () => fireEvent.click(save));
}
beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.farmerLink.mockImplementation(async (farmId: string) => ({
    farm_id: farmId,
    url: `/farmer#token=${"A".repeat(43)}`,
  }));
  search = new URLSearchParams();
  mocks.push.mockImplementation(setRoute);
  mocks.replace.mockImplementation(setRoute);
  mocks.list.mockResolvedValue({ data: [farm], meta: { page: 1, page_size: 20, total: 1 } });
  mocks.get.mockResolvedValue(farm);
  mocks.linked.mockResolvedValue(linkedResult([]));
  mocks.source.mockResolvedValue(supplying);
  mocks.available.mockResolvedValue({
    data: [unlinkedProduct],
    meta: { page: 1, page_size: 30, total: 1 },
  });
  mocks.categories.mockResolvedValue(pickerCategories);
  mocks.batches.mockResolvedValue({ data: [], meta: { page: 1, page_size: 20, total: 0 } });
  mocks.productDetail.mockImplementation(async (id: string) => ({
    id,
    status: "active",
    unit_size: "0.500",
    unit_label_vi: "kg",
    unit_label_en: "kg",
  }));
  mocks.tracker.mockRejectedValue(Object.assign(new Error("not_found"), { status: 404 }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("lists canonical Farms with search and status without fetching tracker data", async () => {
  const filtered = deferred<ReturnType<typeof linkedResult<Farm>>>();
  mocks.list.mockResolvedValueOnce(linkedResult([farm], 1, 21));
  mocks.list.mockReturnValueOnce(filtered.promise);
  view(<FarmList />);
  expect(await screen.findByText("Nông trại Xanh")).toBeVisible();
  expect(screen.getByText("8 có hàng")).toBeVisible();
  expect(screen.getByText("12 sản phẩm")).toBeVisible();
  expect(screen.getByRole("link", { name: "Nông trại Xanh" })).toHaveAttribute(
    "href",
    "/farms/farm-1",
  );
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Đà Lạt" } });
  fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm" }));
  expect(screen.queryByRole("link", { name: "Nông trại Xanh" })).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toBeInTheDocument();
  await act(async () =>
    filtered.resolve(linkedResult([{ ...farm, name_vi: "Trang trại Đà Lạt" }])),
  );
  expect(await screen.findByRole("link", { name: "Trang trại Đà Lạt" })).toBeVisible();
  await waitFor(() =>
    expect(mocks.list).toHaveBeenCalledWith(
      expect.objectContaining({ search: "Đà Lạt" }),
      expect.any(AbortSignal),
    ),
  );
  expect(mocks.tracker).not.toHaveBeenCalled();
});

it("saves only the changed Farm information fields at the current version", async () => {
  mocks.save.mockResolvedValue({ ...farm, name_vi: "Nông trại Mới", version: 3 });
  viewFarmInformation();
  expect(await screen.findByDisplayValue("Nông trại Xanh")).toBeVisible();
  expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Tên trang trại *"), {
    target: { value: "Nông trại Mới" },
  });
  await saveFarmInformation();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith("farm-1", {
    name_vi: "Nông trại Mới",
    version: 2,
  });
  expect(screen.getByRole("heading", { name: "Nông trại Mới", level: 1 })).toBeVisible();
  expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
  expect(mocks.enableTracker).not.toHaveBeenCalled();
  expect(mocks.updateTracker).not.toHaveBeenCalled();
  expect(mocks.replace).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
});

it("keeps Farm edits and temporary photos when the Admin language changes", async () => {
  const temp = { id: "temp-locale", url: "/temp.webp", width: 100, height: 100, variants: [] };
  mocks.upload.mockResolvedValue(temp);
  mocks.deleteImage.mockResolvedValue(undefined);
  viewFarmInformation(<LanguageSwitcher />);
  fireEvent.change(await screen.findByDisplayValue("Nông trại Xanh"), {
    target: { value: "Nông trại đang sửa" },
  });
  fireEvent.change(screen.getByLabelText("Chọn ảnh"), {
    target: { files: [new File(["image"], "farm.webp", { type: "image/webp" })] },
  });
  expect(await screen.findByRole("button", { name: "Chọn ảnh số 1" })).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "EN" }));
  expect(screen.getByDisplayValue("Nông trại đang sửa")).toBeVisible();
  expect(screen.getByRole("button", { name: "Select image 1" })).toBeVisible();
  expect(mocks.get).toHaveBeenCalledTimes(2);
  expect(mocks.deleteImage).not.toHaveBeenCalled();
});

it("groups name, location, and description by locale in Farm Information", async () => {
  mocks.save.mockResolvedValue({ ...farm, location_en: "Da Lat City", version: 3 });
  viewFarmInformation();
  expect(await screen.findByDisplayValue("Nông trại Xanh")).toBeVisible();
  expect(screen.getByLabelText("Địa điểm *")).toHaveValue("Đà Lạt");
  expect(screen.getByLabelText("Mô tả")).toHaveValue("Rau sạch");
  expect(screen.queryByDisplayValue("Da Lat")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: /English/ }));
  expect(screen.getByLabelText("Tên trang trại *")).toHaveValue("Green Farm");
  expect(screen.getByLabelText("Địa điểm *")).toHaveValue("Da Lat");
  expect(screen.getByLabelText("Mô tả")).toHaveValue("Organic greens");
  fireEvent.change(screen.getByLabelText("Địa điểm *"), { target: { value: "Da Lat City" } });
  await saveFarmInformation();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith("farm-1", {
    version: 2,
    location_en: "Da Lat City",
  });
  fireEvent.click(screen.getByRole("tab", { name: /Tiếng Việt/ }));
  expect(screen.getByLabelText("Địa điểm *")).toHaveValue("Đà Lạt");
});

it("opens and focuses the missing language field before creating a Farm", () => {
  view(<FarmEditor />);
  fireEvent.change(screen.getByLabelText("Tên trang trại *"), { target: { value: farm.name_vi } });
  fireEvent.change(screen.getByLabelText("Địa điểm *"), { target: { value: farm.location_vi } });
  fireEvent.click(screen.getByRole("tab", { name: /English/ }));
  fireEvent.change(screen.getByLabelText("Tên trang trại *"), { target: { value: farm.name_en } });
  fireEvent.click(screen.getByRole("tab", { name: /Tiếng Việt/ }));
  fireEvent.click(screen.getByRole("button", { name: "Tạo trang trại" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Nhập tên và địa điểm ở cả hai ngôn ngữ.");
  expect(screen.getByRole("tab", { name: /English/ })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByLabelText("Địa điểm *")).toHaveFocus();
  expect(mocks.save).not.toHaveBeenCalled();
});

const farmMenu = () => screen.findByRole("button", { name: "Tùy chọn khác" });

async function openFarmAction(action = "Xóa trang trại") {
  const trigger = await farmMenu();
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
  return screen.findByRole("dialog", { name: action });
}

it("opens newly created Farm details with one canonical capability read", async () => {
  setRoute("/farms/new?search=Hue&page=2");
  mocks.save.mockResolvedValue({ ...farm, capabilities: undefined });
  const rendered = view(<FarmEditor />);
  fireEvent.change(screen.getByLabelText("Tên trang trại *"), { target: { value: farm.name_vi } });
  fireEvent.change(screen.getByLabelText("Địa điểm *"), { target: { value: farm.location_vi } });
  fireEvent.click(screen.getByRole("tab", { name: /English/ }));
  fireEvent.change(screen.getByLabelText("Tên trang trại *"), { target: { value: farm.name_en } });
  fireEvent.change(screen.getByLabelText("Địa điểm *"), { target: { value: farm.location_en } });
  fireEvent.click(screen.getByRole("button", { name: "Tạo trang trại" }));
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith("/farms/farm-1?search=Hue&page=2"),
  );
  expect(mocks.get).not.toHaveBeenCalled();
  rendered.change(<FarmDetail farmId={farm.id} />);
  expect(within(await openFarmAction()).getByRole("button", { name: "Xóa" })).toBeEnabled();
  expect(mocks.get).toHaveBeenCalledExactlyOnceWith(farm.id, expect.any(AbortSignal));
});

it.each(["vi", "en"] as const)(
  "focuses the missing %s Farm name through the shared Mantine fields",
  (language) => {
    view(<FarmEditor />);
    fireEvent.change(screen.getByLabelText("Tên trang trại *"), {
      target: { value: language === "vi" ? "" : farm.name_vi },
    });
    fireEvent.change(screen.getByLabelText("Địa điểm *"), { target: { value: farm.location_vi } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo trang trại" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Nhập tên và địa điểm ở cả hai ngôn ngữ.");
    expect(
      screen.getByRole("tab", { name: language === "vi" ? /Tiếng Việt/ : /English/ }),
    ).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Tên trang trại *")).toHaveFocus();
    expect(mocks.save).not.toHaveBeenCalled();
  },
);

it("preserves an existing cover image when the older Farm has no gallery rows", async () => {
  const cover = { id: "cover-1", url: "/cover.webp", width: 100, height: 100, variants: [] };
  mocks.get.mockResolvedValue({ ...farm, image: cover, photos: [] });
  mocks.save.mockResolvedValue({
    ...farm,
    name_vi: "Tên mới",
    image: cover,
    photos: [],
    version: 3,
  });
  viewFarmInformation();
  fireEvent.change(await screen.findByDisplayValue(farm.name_vi), { target: { value: "Tên mới" } });
  await saveFarmInformation();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(farm.id, { version: 2, name_vi: "Tên mới" });
  const photo = screen.getByRole("button", { name: "Chọn ảnh số 1" });
  expect(photo).toHaveAccessibleDescription("Ảnh đại diện");
  expect(within(photo).getByRole("img")).toHaveAttribute("src", "/cover.webp");
  expect(mocks.deleteImage).not.toHaveBeenCalled();
});

it("reorders Farm photos and sets the cover using the compact image picker", async () => {
  const photos = ["photo-1", "photo-2", "photo-3"].map((id) => ({
    id,
    url: `/${id}.webp`,
    width: 100,
    height: 100,
    variants: [],
  }));
  mocks.get.mockResolvedValue({ ...farm, image: photos[0], photos });
  mocks.save.mockResolvedValue({
    ...farm,
    image: photos[2],
    photos: [photos[2], photos[0], photos[1]],
    version: 3,
  });
  viewFarmInformation();
  expect(await screen.findByDisplayValue("Nông trại Xanh")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Chọn ảnh số 3" }));
  fireEvent.click(screen.getByRole("button", { name: "Đưa ảnh lên trước 3" }));
  fireEvent.click(screen.getByRole("button", { name: "Đặt làm đại diện" }));
  await saveFarmInformation();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(farm.id, {
    photo_ids: ["photo-3", "photo-1", "photo-2"],
    version: 2,
  });
});

it("promotes the next Farm photo to cover when the existing cover is removed", async () => {
  const photos = [farmPhoto("cover"), farmPhoto("next")];
  mocks.get.mockResolvedValue({ ...farm, image: photos[0], photos });
  mocks.save.mockResolvedValue({ ...farm, image: photos[1], photos: [photos[1]], version: 3 });
  viewFarmInformation();

  fireEvent.click(await screen.findByRole("button", { name: "Chọn ảnh số 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Bỏ ảnh" }));
  const next = screen.getByRole("button", { name: "Chọn ảnh số 1" });
  expect(within(next).getByRole("img", { name: "Ảnh trang trại 1" })).toHaveAttribute(
    "src",
    "/next.webp",
  );
  expect(next).toHaveAccessibleDescription("Ảnh đại diện");
  await saveFarmInformation();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(farm.id, { photo_ids: ["next"], version: 2 });
  expect(mocks.deleteImage).not.toHaveBeenCalled();
});

it("clears a legacy Farm cover through the photo order payload", async () => {
  mocks.get.mockResolvedValue({ ...farm, image: farmPhoto("legacy"), photos: [] });
  mocks.save.mockResolvedValue({ ...farm, version: 3 });
  viewFarmInformation();

  fireEvent.click(await screen.findByRole("button", { name: "Chọn ảnh số 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Bỏ ảnh" }));
  expect(screen.getByText("0/12")).toBeVisible();
  await saveFarmInformation();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(farm.id, { photo_ids: [], version: 2 });
  expect(mocks.deleteImage).not.toHaveBeenCalled();
});

it("rejects a batch beyond the remaining Farm photo capacity and disables choosing when full", async () => {
  const photos = Array.from({ length: 11 }, (_, index) => farmPhoto(`photo-${index}`));
  mocks.get.mockResolvedValue({ ...farm, photos });
  mocks.upload.mockResolvedValue(farmPhoto("last"));
  mocks.deleteImage.mockResolvedValue(undefined);
  viewFarmInformation();
  await screen.findByText("11/12");

  const file = photoFile("last");
  chooseFarmPhotos(file, photoFile("extra"));
  expect(screen.getByRole("alert")).toHaveTextContent("12");
  expect(screen.getByText("11/12")).toBeVisible();
  expect(mocks.upload).not.toHaveBeenCalled();

  chooseFarmPhotos(file);
  expect(await screen.findByText("12/12")).toBeVisible();
  expect(screen.getByLabelText("Chọn ảnh")).toBeDisabled();
});

it("uploads Farm photos one at a time and keeps the successful files after another file fails", async () => {
  let rejectFirst!: (cause: Error) => void;
  const first = photoFile("broken");
  const second = photoFile("working");
  const uploaded = farmPhoto("working");
  mocks.upload
    .mockReturnValueOnce(
      new Promise<MediaAsset>((_, reject) => {
        rejectFirst = reject;
      }),
    )
    .mockResolvedValueOnce(uploaded);
  mocks.save.mockResolvedValue({ ...farm, image: uploaded, photos: [uploaded], version: 3 });
  mocks.deleteImage.mockResolvedValue(undefined);
  const rendered = viewFarmInformation();
  await screen.findByDisplayValue("Nông trại Xanh");
  chooseFarmPhotos(first, second);
  expect(mocks.upload.mock.calls).toEqual([[first]]);
  expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();

  await act(async () => rejectFirst(new Error("network_error")));
  expect(mocks.upload.mock.calls).toEqual([[first], [second]]);
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.getByRole("button", { name: "Chọn ảnh số 1" })).toBeVisible();
  await saveFarmInformation();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(farm.id, {
    photo_ids: ["working"],
    version: 2,
  });
  expect(mocks.replace).not.toHaveBeenCalled();
  rendered.unmount();
  expect(mocks.deleteImage).not.toHaveBeenCalled();
});

it("cleans a temporary Farm upload when removed from the draft", async () => {
  mocks.upload.mockResolvedValue(farmPhoto("temporary"));
  mocks.deleteImage.mockResolvedValue(undefined);
  const rendered = view(<FarmEditor />);
  chooseFarmPhotos(photoFile("temporary"));
  fireEvent.click(await screen.findByRole("button", { name: "Chọn ảnh số 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Bỏ ảnh" }));
  expect(screen.getByText("0/12")).toBeVisible();
  await act(async () => undefined);
  rendered.unmount();
  expect(mocks.deleteImage.mock.calls).toEqual([["temporary"]]);
});

it("cleans temporary uploads when leaving Farm Information and preserves removed persisted images", async () => {
  const saved = farmPhoto("persisted");
  mocks.get.mockResolvedValue({ ...farm, image: saved, photos: [saved] });
  mocks.upload
    .mockResolvedValueOnce(farmPhoto("temporary-one"))
    .mockResolvedValueOnce(farmPhoto("temporary-two"));
  mocks.deleteImage.mockResolvedValue(undefined);
  const rendered = viewFarmInformation();
  fireEvent.click(await screen.findByRole("button", { name: "Chọn ảnh số 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Bỏ ảnh" }));
  chooseFarmPhotos(photoFile("temporary-one"), photoFile("temporary-two"));
  await screen.findByText("2/12");
  expect(screen.getByRole("button", { name: "Hoàn tác" })).toBeEnabled();
  expect(mocks.deleteImage).not.toHaveBeenCalled();
  rendered.close();
  expect(mocks.deleteImage.mock.calls).toEqual([
    ["temporary-one", { keepalive: true }],
    ["temporary-two", { keepalive: true }],
  ]);
});

it("keeps a submitted Farm photo when Information unmounts after a successful save", async () => {
  const uploaded = farmPhoto("accepted");
  mocks.upload.mockResolvedValue(uploaded);
  mocks.save.mockResolvedValue({ ...farm, image: uploaded, photos: [uploaded], version: 3 });
  const rendered = viewFarmInformation();
  await screen.findByDisplayValue("Nông trại Xanh");
  chooseFarmPhotos(photoFile("accepted"));
  await screen.findByText("1/12");
  await saveFarmInformation();
  expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(farm.id, {
    photo_ids: ["accepted"],
    version: 2,
  });
  rendered.unmount();
  expect(mocks.deleteImage).not.toHaveBeenCalled();
});

it("keeps a failed cleanup out of the Farm draft and retries it on unmount", async () => {
  const conflict = Object.assign(new Error("media_asset_referenced"), { status: 409 });
  mocks.upload.mockResolvedValue(farmPhoto("temporary"));
  mocks.deleteImage.mockRejectedValue(conflict);
  const rendered = view(<FarmEditor />);
  chooseFarmPhotos(photoFile("temporary"));
  fireEvent.click(await screen.findByRole("button", { name: "Chọn ảnh số 1" }));
  fireEvent.click(screen.getByRole("button", { name: "Bỏ ảnh" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.getByText("0/12")).toBeVisible();
  expect(screen.getByRole("link", { name: "Hủy" })).toHaveAttribute("href", "/farms");
  rendered.close();
  expect(mocks.deleteImage.mock.calls).toEqual([["temporary"], ["temporary", { keepalive: true }]]);
});

it("closes Farm photo actions after clicking outside, pressing Escape, or clicking the selected photo", async () => {
  const photos = ["photo-1", "photo-2"].map((id) => ({
    id,
    url: `/${id}.webp`,
    width: 100,
    height: 100,
    variants: [],
  }));
  mocks.get.mockResolvedValue({ ...farm, image: photos[0], photos });
  viewFarmInformation();
  expect(await screen.findByDisplayValue("Nông trại Xanh")).toBeVisible();

  const secondPhoto = screen.getByRole("button", { name: "Chọn ảnh số 2" });
  fireEvent.click(secondPhoto);
  expect(screen.getByRole("button", { name: "Đưa ảnh lên trước 2" })).toBeVisible();
  fireEvent.pointerDown(screen.getByRole("heading", { name: /Ảnh trang trại/ }));
  expect(screen.queryByRole("button", { name: "Đưa ảnh lên trước 2" })).not.toBeInTheDocument();

  fireEvent.click(secondPhoto);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("button", { name: "Đưa ảnh lên trước 2" })).not.toBeInTheDocument();

  fireEvent.click(secondPhoto);
  fireEvent.click(secondPhoto);
  expect(screen.queryByRole("button", { name: "Đưa ảnh lên trước 2" })).not.toBeInTheDocument();
});

it("opens the supplied products tab before loading Tracker on Information", async () => {
  mocks.tracker.mockResolvedValue(trackerProfile);
  view(<FarmDetail farmId="farm-1" />);
  expect(await screen.findByRole("heading", { name: "Nông trại Xanh" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Sửa thông tin" })).not.toBeInTheDocument();
  const header = within(screen.getByRole("banner"));
  const menu = await farmMenu();
  expect(header.getAllByRole("button")).toEqual([menu]);
  menu.focus();
  const dialog = within(await openFarmAction());
  expect(dialog.getAllByRole("button")).toEqual([
    dialog.getByRole("button", { name: "Hủy" }),
    dialog.getByRole("button", { name: "Xóa" }),
  ]);
  expect(mocks.get).toHaveBeenCalledTimes(1);
  fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
  await waitFor(() => expect(menu).toHaveFocus());
  expect(await screen.findByText("Trang trại chưa có sản phẩm nào.")).toBeVisible();
  await waitFor(() =>
    expect(mocks.linked).toHaveBeenCalledWith(
      "farm-1",
      { page: 1, search: "", supplyStatus: "supplying" },
      expect.any(AbortSignal),
    ),
  );
  const tabs = within(screen.getByRole("tablist", { name: "Chi tiết trang trại" }));
  expect(tabs.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Sản phẩm cung cấp",
    "Thông tin",
  ]);
  expect(tabs.getByRole("tab", { name: "Sản phẩm cung cấp" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(mocks.tracker).not.toHaveBeenCalled();
  fireEvent.click(tabs.getByRole("tab", { name: "Thông tin" }));
  const count = await screen.findByLabelText("Số người đăng ký 6 tháng");
  await waitFor(() => expect(count).toHaveValue("24"));
  expect(mocks.get).toHaveBeenCalledTimes(1);
  expect(mocks.tracker).toHaveBeenCalledExactlyOnceWith("farm-1", expect.any(AbortSignal));
});

it("moves Farm detail tabs with arrow, Home and End keys", async () => {
  view(<FarmDetail farmId="farm-1" />);
  const products = await screen.findByRole("tab", { name: "Sản phẩm cung cấp" });
  const information = screen.getByRole("tab", { name: "Thông tin" });
  expect(products).toHaveAttribute("tabindex", "0");
  fireEvent.keyDown(products, { key: "ArrowRight" });
  expect(information).toHaveFocus();
  expect(information).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(information, { key: "Home" });
  expect(products).toHaveFocus();
  fireEvent.keyDown(products, { key: "End" });
  expect(information).toHaveFocus();
});

it("shows zero Growth Tracker signups without treating an existing profile as missing", async () => {
  mocks.tracker.mockResolvedValue({ ...trackerProfile, signup_count: 0 });
  view(<FarmDetail farmId="farm-1" />);
  fireEvent.click(await screen.findByRole("tab", { name: "Thông tin" }));
  const count = await screen.findByLabelText("Số người đăng ký 6 tháng");
  await waitFor(() => expect(count).toBeEnabled());
  expect(count).toHaveValue("0");
  expect(screen.getByRole("checkbox", { name: "Hiển thị trên Growth Tracker" })).toBeChecked();
  expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
  expect(mocks.enableTracker).not.toHaveBeenCalled();
});

const liveBatch: FarmStockBatch = {
  sale_mode: "unit",
  unit_size: linkedProduct.unit_size,
  unit_label_vi: linkedProduct.unit_label_vi,
  unit_label_en: linkedProduct.unit_label_en,
  id: "batch-1",
  farm_product_id: linkedProduct.id,
  start_date: "2026-10-26",
  end_date: "2026-11-01",
  quantity_units: 10,
  net_sold_quantity: 0,
  remaining_quantity: 10,
  available_quantity: 10,
  status: "active",
  version: 1,
  source_version: supplying.version,
  supply_generation: 1,
  is_historical: false,
  created_at: "2026-10-26T00:00:00Z",
  updated_at: "2026-10-26T00:00:00Z",
};
// The stock screen always passes its period; this one covers the fixture batches.
const batchPeriod = { start: "2026-10-01", end: "2026-11-30" };
const batchMenuName = /^(Thao tác khác cho lô|More actions for batch) /u;

async function openBatchAction(action: string) {
  fireEvent.click(await screen.findByRole("button", { name: batchMenuName }));
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
}

function expectBatchActionsLocked() {
  for (const button of screen.queryAllByRole("button", { name: batchMenuName })) {
    expect(button).toBeDisabled();
  }
}

function expectBatchActionsUnlocked() {
  for (const button of screen.queryAllByRole("button", { name: batchMenuName })) {
    expect(button).toBeEnabled();
  }
}

function prepareInventory() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-31T03:00:00Z"));
  mocks.batches.mockResolvedValue({
    data: [liveBatch],
    meta: { page: 1, page_size: 20, total: 1 },
  });
}

it("selects a date from the Foundation calendar and closes an open calendar during an update", async () => {
  prepareInventory();
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  const pending = deferred<FarmStockBatch>();
  mocks.updateBatch.mockReturnValue(pending.promise);
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />, "en");

  await openBatchAction("Edit supply batch");
  const dialog = within(screen.getByRole("dialog", { name: "Edit supply batch" }));
  expect(dialog.getByText("Selling unit")).toBeVisible();
  const quantity = dialog.getByRole<HTMLInputElement>("textbox", {
    name: "Number of selling units",
  });
  expect(quantity).toHaveAccessibleDescription(
    "For example, enter 3 for a total of 1.5 kg when the selling unit is 500 g.",
  );
  const start = dialog.getByRole("textbox", { name: "Start date" });
  const end = dialog.getByRole("textbox", { name: "End date" });
  expect(start).toBeDisabled();
  expect(dialog.getByRole("button", { name: "Open start date picker" })).toBeDisabled();
  const calendar = dialog.getByRole("button", { name: "Open end date picker" });
  calendar.focus();
  fireEvent.click(calendar);
  const day = await screen.findByRole("button", { name: "4 November 2026" });
  fireEvent.keyDown(day, { key: "Escape" });
  expect(screen.getByRole("dialog", { name: "Edit supply batch" })).toBeVisible();
  expect(calendar).toHaveAttribute("aria-expanded", "false");
  expect(calendar).toHaveFocus();

  const savedQuantity = quantity.value;
  fireEvent.change(quantity, { target: { value: "1e3" } });
  expect(quantity).toHaveValue(savedQuantity);
  expect(quantity).toBeInvalid();
  quantity.select();
  fireEvent.paste(quantity, { clipboardData: { getData: () => savedQuantity } });
  expect(quantity).not.toBeInvalid();

  fireEvent.click(calendar);
  fireEvent.click(await screen.findByRole("button", { name: "4 November 2026" }));
  expect(end).toHaveValue("04/11/2026");
  expect(calendar).toHaveAttribute("aria-expanded", "false");

  fireEvent.click(calendar);
  const anotherDay = await screen.findByRole("button", { name: "5 November 2026" });
  fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(calendar).toBeDisabled());
  expect(end).toBeDisabled();
  expect(calendar).toHaveAttribute("aria-expanded", "false");
  expect(anotherDay).not.toBeInTheDocument();
  fireEvent.click(anotherDay);
  expect(end).toHaveValue("04/11/2026");
  expect(mocks.updateBatch).toHaveBeenCalledExactlyOnceWith(
    "farm-1",
    "product-1",
    "batch-1",
    {
      start_date: "2026-10-26",
      end_date: "2026-11-04",
      quantity_units: 10,
      sale_mode: "unit",
      version: 1,
    },
    expect.objectContaining({ id: "link-1", version: 2 }),
  );
  await act(async () => pending.resolve(liveBatch));
});

it("keeps the selling start of an upcoming batch that already has a recorded loss", async () => {
  prepareInventory();
  mocks.batches.mockResolvedValue({
    data: [
      {
        ...liveBatch,
        start_date: "2026-11-02",
        end_date: "2026-11-08",
        status: "upcoming",
        written_off_quantity: 2,
      },
    ],
    meta: { page: 1, page_size: 20, total: 1 },
  });
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />, "en");

  await openBatchAction("Edit supply batch");
  const dialog = within(screen.getByRole("dialog", { name: "Edit supply batch" }));
  expect(dialog.getByRole("button", { name: "Open start date picker" })).toBeDisabled();
  expect(dialog.getByRole("button", { name: "Open end date picker" })).toBeEnabled();
});

it("limits both the calendar and manual dates to the saved window for a stopped product", async () => {
  prepareInventory();
  mocks.source.mockResolvedValue({ ...supplying, product_status: "discontinued" });
  mocks.batches.mockResolvedValue({
    data: [{ ...liveBatch, start_date: "2026-11-02", end_date: "2026-11-08", status: "upcoming" }],
    meta: { page: 1, page_size: 20, total: 1 },
  });
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />, "en");

  await openBatchAction("Edit supply batch");
  const dialog = within(screen.getByRole("dialog", { name: "Edit supply batch" }));
  const start = dialog.getByRole("textbox", { name: "Start date" });
  const startPicker = dialog.getByRole("button", { name: "Open start date picker" });
  fireEvent.click(startPicker);
  expect(await screen.findByRole("button", { name: "1 November 2026" })).toBeDisabled();
  fireEvent.click(startPicker);
  const endPicker = dialog.getByRole("button", { name: "Open end date picker" });
  fireEvent.click(endPicker);
  expect(await screen.findByRole("button", { name: "9 November 2026" })).toBeDisabled();
  fireEvent.click(endPicker);

  fireEvent.change(start, { target: { value: "01/11/2026" } });
  const save = dialog.getByRole("button", { name: "Save changes" });
  expect(save).toBeDisabled();
  expect(start).toHaveValue("01/11/2026");
  expect(mocks.updateBatch).not.toHaveBeenCalled();
});

it("enforces existing batch boundaries for stopped inventory and reports a reservation conflict", async () => {
  prepareInventory();
  mocks.source.mockResolvedValue({ ...supplying, product_status: "discontinued" });
  mocks.updateBatch.mockRejectedValue(Object.assign(new Error("stock_reserved"), { status: 409 }));
  mocks.cancelBatch.mockRejectedValue(Object.assign(new Error("stock_reserved"), { status: 409 }));
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);

  await openBatchAction("Sửa đợt cung cấp");
  const edit = within(screen.getByRole("dialog", { name: "Sửa đợt cung cấp" }));
  const quantity = edit.getByLabelText("Số lượng đơn vị bán");
  const end = edit.getByLabelText("Ngày kết thúc");
  const save = edit.getByRole("button", { name: "Lưu thay đổi" });
  fireEvent.change(quantity, { target: { value: "11" } });
  expect(save).toBeDisabled();
  fireEvent.change(quantity, { target: { value: "8" } });
  fireEvent.change(end, { target: { value: "02/11/2026" } });
  expect(save).toBeDisabled();
  expect(mocks.updateBatch).not.toHaveBeenCalled();

  fireEvent.change(end, { target: { value: "01/11/2026" } });
  fireEvent.click(save);
  expect(await edit.findByText(/Tồn kho đã được giữ/)).toBeVisible();
  expect(mocks.updateBatch).toHaveBeenCalledWith(
    "farm-1",
    "product-1",
    "batch-1",
    {
      start_date: "2026-10-26",
      end_date: "2026-11-01",
      quantity_units: 8,
      sale_mode: "unit",
      version: 1,
    },
    expect.objectContaining({ id: "link-1", version: 2 }),
  );
  expect(quantity).toHaveValue("8");
  fireEvent.click(edit.getByRole("button", { name: "Hủy" }));

  await openBatchAction("Hủy đợt cung cấp");
  const cancel = within(screen.getByRole("dialog", { name: "Hủy đợt cung cấp" }));
  fireEvent.click(cancel.getByRole("button", { name: "Hủy đợt cung cấp" }));
  expect(await cancel.findByText(/Tồn kho đã được giữ/)).toBeVisible();
  expect(mocks.cancelBatch).toHaveBeenCalledOnce();
});

it("deletes only an untouched batch and explains why a used one stays", async () => {
  prepareInventory();
  mocks.batches.mockResolvedValue({
    data: [{ ...liveBatch, deletable: true }],
    meta: { page: 1, page_size: 20, total: 1 },
  });
  mocks.deleteBatch
    .mockRejectedValueOnce(fail("stock_batch_in_use", 409))
    .mockResolvedValueOnce(undefined);
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);

  await openBatchAction("Xóa đợt cung cấp");
  const dialog = within(screen.getByRole("dialog", { name: "Xóa đợt cung cấp" }));
  expect(dialog.getByText(/26\/10\/2026 đến 01\/11\/2026.*không thể hoàn tác/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Xóa đợt cung cấp" }));
  expect(await dialog.findByText(/đã được dùng nên không thể xóa/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Xóa đợt cung cấp" }));
  expect(await screen.findByText("Đã xóa đợt cung cấp.")).toBeVisible();
  expect(mocks.deleteBatch).toHaveBeenCalledWith("farm-1", "product-1", "batch-1", 1);
  expect(mocks.deleteBatch).toHaveBeenCalledTimes(2);
});

it("hides Delete for a batch Core does not report as untouched", async () => {
  prepareInventory();
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
  fireEvent.click(await screen.findByRole("button", { name: batchMenuName }));
  expect(await screen.findByRole("menuitem", { name: "Hủy đợt cung cấp" })).toBeVisible();
  expect(screen.queryByRole("menuitem", { name: "Xóa đợt cung cấp" })).not.toBeInTheDocument();
});

it.each([
  ["updateBatch", "Sửa đợt cung cấp", "Sửa đợt cung cấp", "Lưu thay đổi"],
  ["cancelBatch", "Hủy đợt cung cấp", "Hủy đợt cung cấp", "Hủy đợt cung cấp"],
] as const)(
  "guards against duplicate %s calls while the response is pending",
  async (action, open, dialogName, submit) => {
    prepareInventory();
    mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
    const pending = deferred<FarmStockBatch>();
    mocks[action].mockReturnValue(pending.promise);
    view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
    await screen.findByText("Đang bán", { selector: ".mantine-Badge-label" });
    await openBatchAction(open);
    const dialog = within(screen.getByRole("dialog", { name: dialogName }));
    const button = dialog.getByRole("button", { name: submit });
    act(() => {
      button.click();
      button.click();
    });
    await waitFor(() => expect(mocks[action]).toHaveBeenCalledOnce());
    await act(async () => pending.resolve(liveBatch));
  },
);

it("aborts stale source reads and does not load batches until the new source is verified", async () => {
  const old = deferred<FarmProductDetail>();
  mocks.source.mockReturnValueOnce(old.promise).mockResolvedValueOnce({
    ...supplying,
    farm_id: "farm-2",
    name_vi: "Rau ở Farm mới",
  });
  const rendered = view(
    <StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />,
  );
  await waitFor(() => expect(mocks.source).toHaveBeenCalledOnce());
  expect(mocks.batches).not.toHaveBeenCalled();
  rendered.rerender(
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider>
          <StockFarmBatches farmId="farm-2" productId="product-1" period={batchPeriod} />
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>,
  );
  await waitFor(() => expect(mocks.batches).toHaveBeenCalledOnce());
  await act(async () => old.resolve(supplying));
  expect((mocks.source.mock.calls[0][2] as AbortSignal).aborted).toBe(true);
  expect(screen.queryByText("Rau muống")).not.toBeInTheDocument();
  expect(mocks.batches).toHaveBeenCalledExactlyOnceWith(
    "farm-2",
    "product-1",
    { scope: "all", period: batchPeriod, page: 1 },
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
});

it("shows the linked-product thumbnail and links the product to its stock at this Farm", async () => {
  const image: MediaAsset = {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    url: "http://localhost:3000/media/products/greens.webp",
    width: 240,
    height: 160,
    variants: [],
  };
  setRoute("/farms/farm-1?search=Hue&page=2&supply_search=rau&supply_page=2");
  mocks.linked.mockImplementation((_id, { page, category_id }) =>
    Promise.resolve(
      linkedResult([{ ...linkedProduct, primary_image: image }], page, category_id ? 1 : 21),
    ),
  );
  view(<FarmProducts farm={farm} />);
  const link = await screen.findByRole("link", { name: "Rau muống" });
  expect(within(link.closest("tr")!).getByRole("presentation")).toHaveAttribute("src", image.url);
  expect(mocks.categories).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  await waitFor(() => expect(control).toBeEnabled());
  selectOption(control, greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  expect(await screen.findByText("1 kết quả")).toBeVisible();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  expect(mocks.linked).toHaveBeenLastCalledWith(
    farm.id,
    { page: 1, search: "rau", supplyStatus: "supplying", category_id: greensCategoryId },
    expect.any(AbortSignal),
  );
  expect(screen.getByRole("link", { name: "Rau muống" })).toHaveAttribute(
    "href",
    "/stock/products/product-1?tab=batches&farm=farm-1",
  );
  expect(screen.getByRole("button", { name: "Xóa tìm kiếm" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  await waitFor(() =>
    expect(mocks.linked).toHaveBeenLastCalledWith(
      farm.id,
      { page: 1, search: "rau", supplyStatus: "supplying" },
      expect.any(AbortSignal),
    ),
  );
  expect(screen.getByRole("searchbox")).toHaveValue("rau");
  expect(mocks.productDetail).not.toHaveBeenCalled();
});

it("can clear an obsolete linked-product category while keeping the search", async () => {
  setRoute(`/farms/farm-1?supply_search=rau&supply_category=${greensCategoryId}`);
  mocks.categories.mockResolvedValue([]);
  mocks.linked.mockResolvedValue(linkedResult([]));
  view(<FarmProducts farm={farm} />);
  const button = await screen.findByRole("button", { name: "Bộ lọc (1)" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  expect(await screen.findByText("Danh mục đã chọn không còn trong danh sách.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  await waitFor(() =>
    expect(mocks.linked).toHaveBeenLastCalledWith(
      farm.id,
      { page: 1, search: "rau", supplyStatus: "supplying" },
      expect.any(AbortSignal),
    ),
  );
});

it("retires a category popup when the Products tab becomes inactive", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  function TabScope() {
    const [active, setActive] = useState(true);
    return (
      <>
        <button onClick={() => setActive(false)}>Hide products</button>
        <button onClick={() => setActive(true)}>Show products</button>
        <FarmProducts farm={farm} isTabActive={active} />
      </>
    );
  }
  view(<TabScope />);
  await screen.findByRole("link", { name: "Rau muống" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  await waitFor(() => expect(control).toBeEnabled());
  selectOption(control, greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Hide products" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show products" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Bộ lọc" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  expect(screen.getByRole("combobox", { name: "Danh mục" })).toHaveValue("Tất cả");
  expect(mocks.linked.mock.calls.every(([, query]) => !query.category_id)).toBe(true);
});

it("clears only the category draft without paging or losing selected products", async () => {
  setRoute("/farms/farm-1?supply_page=2");
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct], 2, 21));
  view(<FarmProducts farm={farm} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: /Rau muống/ }));
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  await waitFor(() => expect(control).toBeEnabled());
  selectOption(control, greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  expect(control).toHaveValue("Tất cả");
  expect(screen.getByRole("checkbox", { name: /Rau muống/ })).toBeChecked();
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" })).toBeEnabled();
  expect(mocks.linked).toHaveBeenCalledTimes(1);
});

it("clears the removal selection when the linked-product category changes", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  view(<FarmProducts farm={farm} />);
  const checkbox = await screen.findByRole("checkbox", { name: /Rau muống/ });
  fireEvent.click(checkbox);
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  await waitFor(() => expect(control).toBeEnabled());
  selectOption(control, greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  await waitFor(() => expect(screen.getByRole("checkbox", { name: /Rau muống/ })).toBeEnabled());
  expect(screen.getByRole("checkbox", { name: /Rau muống/ })).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm" })).toBeDisabled();
  expect(mocks.bulkRemove).not.toHaveBeenCalled();
});

it("shares an in-flight category read between the Farm list and Add picker", async () => {
  const categories = deferred<StoreCategory[]>();
  mocks.categories.mockReturnValueOnce(categories.promise);
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  view(<FarmDetail farmId={farm.id} />);
  await screen.findByRole("link", { name: "Rau muống" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  await waitFor(() => expect(mocks.categories).toHaveBeenCalledOnce());
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  await waitFor(() => expect(control).not.toBeInTheDocument());
  await openAdd();
  await act(async () => categories.resolve(pickerCategories));
  expect(await openProductCategoryFilter()).toBeEnabled();
  expect(mocks.categories).toHaveBeenCalledOnce();
});

it("reuses completed category data when opening and reopening the Add picker", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  view(<FarmProducts farm={farm} />);
  await screen.findByRole("link", { name: "Rau muống" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  await waitFor(() => expect(control).toBeEnabled());
  expect(mocks.categories).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  await waitFor(() => expect(control).not.toBeInTheDocument());

  const dialog = await openAdd();
  const pickerControl = await openProductCategoryFilter();
  fireEvent.click(pickerControl);
  expect(await screen.findByRole("option", { name: "Nông sản → Rau lá" })).toBeVisible();
  expect(mocks.categories).toHaveBeenCalledOnce();
  fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Thêm sản phẩm" })).not.toBeInTheDocument(),
  );
  await openAdd();
  expect(await openProductCategoryFilter()).toBeEnabled();
  expect(mocks.categories).toHaveBeenCalledOnce();
});

it("keeps linked products visible while retrying a category read failure", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  mocks.categories.mockRejectedValueOnce(new Error("network_error"));
  view(<FarmProducts farm={farm} />);
  await screen.findByRole("link", { name: "Rau muống" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Danh mục:");
  expect(screen.getByRole("link", { name: "Rau muống" })).toBeVisible();
  const control = screen.getByRole("combobox", { name: "Danh mục" });
  expect(control).toBeDisabled();
  fireEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));
  await waitFor(() => expect(control).toBeEnabled());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("withdraws the Farm product list if the category request loses access", async () => {
  const categories = deferred<StoreCategory[]>();
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  mocks.categories.mockReturnValueOnce(categories.promise);
  view(<FarmDetail farmId={farm.id} />);
  await screen.findByRole("link", { name: "Rau muống" });
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
  await waitFor(() => expect(mocks.categories).toHaveBeenCalledOnce());
  await act(async () => categories.reject(fail("forbidden", 403)));
  await waitFor(() =>
    expect(screen.queryByRole("link", { name: "Rau muống" })).not.toBeInTheDocument(),
  );
  expect(screen.queryByRole("button", { name: "Thêm sản phẩm" })).not.toBeInTheDocument();
  expect(mocks.bulkRemove).not.toHaveBeenCalled();
});

it("searches linked Farm products on the server without fetching each Product detail", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  view(<FarmProducts farm={farm} />);
  expect(await screen.findByRole("link", { name: "Rau muống" })).toBeVisible();
  const searchbox = screen.getByRole("searchbox");
  fireEvent.change(searchbox, { target: { value: "rau" } });
  fireEvent.click(screen.getByRole("button", { name: "Xóa tìm kiếm" }));
  expect(searchbox).toHaveValue("");
  expect(mocks.linked).toHaveBeenCalledOnce();
  expect(mocks.push).not.toHaveBeenCalled();
  fireEvent.change(searchbox, { target: { value: "rau" } });
  fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm" }));
  await waitFor(() =>
    expect(mocks.linked).toHaveBeenCalledWith(
      "farm-1",
      { page: 1, search: "rau", supplyStatus: "supplying" },
      expect.any(AbortSignal),
    ),
  );
});

it("pages linked Farm products without loading every Product detail", async () => {
  const second = { ...linkedProduct, id: "link-2", product_id: "product-2", sku: "RAU-02" };
  const next = deferred<ReturnType<typeof linkedResult<FarmProduct>>>();
  mocks.linked.mockResolvedValueOnce(linkedResult([linkedProduct], 1, 21));
  mocks.linked.mockReturnValueOnce(next.promise);
  view(<FarmProducts farm={farm} />);
  expect(await screen.findByText("RAU-01")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Sau" }));
  expect(screen.queryByText("RAU-01")).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toBeInTheDocument();
  await act(async () => next.resolve(linkedResult([second], 2, 21)));
  expect(await screen.findByText("RAU-02")).toBeVisible();
  expect(mocks.linked).toHaveBeenCalledWith(
    "farm-1",
    { page: 2, search: "", supplyStatus: "supplying" },
    expect.any(AbortSignal),
  );
});

it("keeps a verified Farm product page on refresh timeout and locks Add until retry succeeds", async () => {
  const first = linkedResult([linkedProduct], 1, 21);
  const failed = deferred<typeof first>();
  const retry = deferred<typeof first>();
  mocks.linked
    .mockResolvedValueOnce(first)
    .mockReturnValueOnce(failed.promise)
    .mockReturnValueOnce(retry.promise);
  view(<FarmProducts farm={farm} />, "en");
  const link = await screen.findByRole("link", { name: "Water spinach" });
  expect(screen.getByText("21 results")).toBeVisible();
  const add = screen.getByRole("button", { name: "Add products" });
  const next = screen.getByRole("button", { name: "Next" });
  const refresh = screen.getByRole("button", { name: "Refresh supply list" });
  expect(add).toBeEnabled();
  fireEvent.click(refresh);
  await waitFor(() => expect(next).toBeDisabled());
  expect(link).toBeVisible();
  expect(refresh).toHaveAttribute("aria-busy", "true");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  await act(async () => failed.reject(fail("request_timeout", 408)));
  const alert = await screen.findByRole("alert");
  expect(link).toBeVisible();
  expect(screen.getByText("21 results")).toBeVisible();
  expect(add).toBeDisabled();
  fireEvent.click(add);
  expect(mocks.available).not.toHaveBeenCalled();
  fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
  expect(link).toBeVisible();
  expect(add).toBeDisabled();
  await waitFor(() => expect(refresh).toHaveAttribute("aria-busy", "true"));
  await act(async () =>
    retry.resolve(linkedResult([{ ...linkedProduct, name_en: "Verified product" }], 1, 22)),
  );
  expect(await screen.findByRole("link", { name: "Verified product" })).toBeVisible();
  expect(screen.getByText("22 results")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(add).toBeEnabled();
});

it.each(["directory", "products"] as const)(
  "shows a scoped initial error and ignores a retired Farm %s response",
  async (kind) => {
    const products = kind === "products";
    const read = products ? mocks.linked : mocks.list;
    const row = products ? linkedProduct : farm;
    const initial = deferred<ReturnType<typeof linkedResult<FarmProduct | Farm>>>();
    const stale = deferred<ReturnType<typeof linkedResult<FarmProduct | Farm>>>();
    read
      .mockReturnValueOnce(initial.promise)
      .mockResolvedValueOnce(linkedResult([row], 1, 21))
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(linkedResult([{ ...row, name_en: "Current session" }]));
    const shell = (session: string) => (
      <AdminQueryProvider key={session}>
        {products ? <FarmProducts farm={farm} /> : <FarmList />}
      </AdminQueryProvider>
    );
    const page = view(shell("retiring"), "en");
    const loadingTable = screen.getByRole("table", { hidden: true });
    const viewport = loadingTable.closest<HTMLElement>("[aria-hidden=true]");
    expect(viewport).not.toHaveAttribute("tabindex");
    expect(loadingTable.querySelectorAll("thead th")).toHaveLength(products ? 5 : 3);
    expect(loadingTable.querySelectorAll("tbody tr")).toHaveLength(3);
    expect(loadingTable.querySelector("button, a, input, select, [tabindex]")).toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    await act(async () => initial.reject(new Error("network_error")));
    const error = await screen.findByRole("alert");
    expect(screen.queryByRole("table", { hidden: true })).not.toBeInTheDocument();
    expect(screen.queryByText("21 results")).not.toBeInTheDocument();
    fireEvent.click(within(error).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: row.name_en })).toBeVisible();
    const loadedViewport = screen.getByRole("table").closest<HTMLElement>("[role=region]");
    expect(loadedViewport?.style.getPropertyValue("--table-min-width")).toBe(
      viewport?.style.getPropertyValue("--table-min-width"),
    );
    fireEvent.click(
      screen.getByRole("button", { name: products ? "Refresh supply list" : "Refresh list" }),
    );
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    const signal = read.mock.calls[2]?.at(-1) as AbortSignal;
    page.change(shell("current"));
    expect(await screen.findByRole("link", { name: "Current session" })).toBeVisible();
    expect(signal.aborted).toBe(true);
    await act(async () =>
      stale.resolve(linkedResult([{ ...row, name_en: "Retired session response" }])),
    );
    expect(screen.queryByRole("link", { name: row.name_en })).not.toBeInTheDocument();
    expect(screen.queryByText("Retired session response")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Current session" })).toBeVisible();
  },
);

it("withdraws Farm product data and actions after access is denied", async () => {
  const onAccessLost = vi.fn();
  const denial = fail("forbidden", 403);
  mocks.linked
    .mockResolvedValueOnce(linkedResult([linkedProduct], 1, 21))
    .mockRejectedValueOnce(denial);
  view(<FarmProducts farm={farm} onAccessLost={onAccessLost} />, "en");
  expect(await screen.findByRole("link", { name: linkedProduct.name_en })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Refresh supply list" }));
  await waitFor(() => expect(onAccessLost).toHaveBeenCalledWith(denial));
  expect(screen.queryByRole("link", { name: linkedProduct.name_en })).not.toBeInTheDocument();
  expect(screen.queryByText("21 results")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add products" })).not.toBeInTheDocument();
});

it("shows mixed historical batch quantities with their own packaging and no actions", async () => {
  const former = { ...liveBatch, is_historical: true, available_quantity: 0, supply_generation: 1 };
  mocks.batches.mockResolvedValue(
    linkedResult([
      { ...former, id: "old-unit", unit_size: "0.250", unit_label_vi: "kg", unit_label_en: "kg" },
      {
        ...former,
        id: "old-weight",
        sale_mode: "weight",
        unit_size: "1.000",
        unit_label_vi: "kg",
        unit_label_en: "kg",
        quantity_units: 1500,
        remaining_quantity: 1200,
        net_sold_quantity: 300,
      },
      { ...liveBatch, supply_generation: 2 },
    ]),
  );
  view(
    <FarmStockBatches
      source={{ ...linkedProduct, supply_generation: 2 }}
      filter={{ scope: "all", period: batchPeriod, page: 1 }}
      locked={false}
      onEdit={vi.fn()}
      onCancel={vi.fn()}
      onFilterChange={vi.fn()}
    />,
    "en",
  );
  const first = (await screen.findByText("0.25 kg")).closest("tr")!;
  expect(within(first).getAllByText("10")).toHaveLength(2);
  expect(within(first).queryByRole("button")).not.toBeInTheDocument();
  const second = screen.getByText("1.5 kg").closest("tr")!;
  expect(within(second).getByText("1.2 kg")).toBeVisible();
  expect(within(second).getByText(/0.3 kg/)).toBeVisible();
  expect(within(second).queryByRole("button")).not.toBeInTheDocument();
  const current = screen.getByText("500 pack").closest("tr")!;
  expect(within(current).getByRole("button", { name: batchMenuName })).toBeEnabled();
});

it("keeps stock batches read-only after a transient refresh error until revalidation succeeds", async () => {
  const filter = { scope: "current", page: 1 } as const;
  const query = farmBatchQuery(linkedProduct, filter);
  const onEdit = vi.fn();
  const onCancel = vi.fn();
  const first = linkedResult([liveBatch], 1, 21);
  const retry = deferred<typeof first>();
  mocks.batches
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockReturnValueOnce(retry.promise);
  let client!: QueryClient;
  view(
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <FarmStockBatches
        source={linkedProduct}
        filter={filter}
        locked={false}
        onEdit={onEdit}
        onCancel={onCancel}
        onFilterChange={vi.fn()}
      />
    </>,
    "en",
  );
  const more = await screen.findByRole("button", { name: batchMenuName });
  expect(more).toBeEnabled();
  await act(async () => client.invalidateQueries({ queryKey: query.queryKey }));

  const alert = await screen.findByRole("alert");
  expect(screen.getByRole("table", { name: "Batches" })).toBeVisible();
  expect(screen.getByText("21 results")).toBeVisible();
  expect(more).toBeDisabled();
  fireEvent.click(more);
  expect(screen.queryByRole("menuitem")).not.toBeInTheDocument();
  expect(onEdit).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();
  fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
  expect(more).toBeDisabled();
  await act(async () => retry.resolve(first));
  await waitFor(() => expect(more).toBeEnabled());
});

it("reviews a newer Farm version after conflict and cleans the photo when the draft is undone", async () => {
  const latest = { ...farm, name_vi: "Nông trại từ máy chủ", version: 3 };
  const updated = { ...latest, description_vi: "Rau mới", version: 4 };
  mocks.get
    .mockResolvedValueOnce(farm)
    .mockResolvedValueOnce(farm)
    .mockResolvedValueOnce(latest)
    .mockResolvedValueOnce(latest)
    .mockResolvedValue(updated);
  mocks.upload.mockResolvedValue(farmPhoto("temp-1"));
  mocks.deleteImage.mockResolvedValue(undefined);
  mocks.save
    .mockRejectedValueOnce(Object.assign(new Error("version_conflict"), { status: 409 }))
    .mockResolvedValueOnce(updated);
  viewFarmInformation();
  fireEvent.change(await screen.findByDisplayValue("Nông trại Xanh"), {
    target: { value: "Bản nháp" },
  });
  chooseFarmPhotos(photoFile("temp-1"));
  const photo = await screen.findByRole("button", { name: "Chọn ảnh số 1" });
  await saveFarmInformation();
  const check = await screen.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" });
  expect(screen.getByDisplayValue("Bản nháp")).toBeVisible();
  expect(photo).toBeVisible();
  expect(screen.getByRole("button", { name: "Lưu thay đổi" })).toBeDisabled();
  expect(mocks.get).toHaveBeenCalledTimes(2);
  expect(mocks.deleteImage).not.toHaveBeenCalled();

  await act(async () => fireEvent.click(check));
  expect(screen.getByDisplayValue("Bản nháp")).toBeVisible();
  expect(mocks.deleteImage).not.toHaveBeenCalled();
  const useLatest = await screen.findByRole("button", { name: "Dùng phiên bản mới nhất" });
  await act(async () => fireEvent.click(useLatest));
  const undo = screen.getByRole("button", { name: "Hoàn tác" });
  await waitFor(() => expect(undo).toBeEnabled());
  fireEvent.click(undo);
  expect(mocks.deleteImage).toHaveBeenCalledExactlyOnceWith("temp-1", { keepalive: true });
  expect(await screen.findByDisplayValue("Nông trại từ máy chủ")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Mô tả"), { target: { value: "Rau mới" } });
  await saveFarmInformation();
  expect(mocks.save).toHaveBeenLastCalledWith("farm-1", {
    version: 3,
    description_vi: "Rau mới",
  });
});

it("cleans an image upload that finishes after the Farm editor closes", async () => {
  let finish!: (value: MediaAsset) => void;
  mocks.upload.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  mocks.deleteImage.mockResolvedValue(undefined);
  const rendered = view(<FarmEditor />);
  const file = photoFile("farm");
  chooseFarmPhotos(file, photoFile("queued"));
  expect(mocks.upload).toHaveBeenCalledWith(file);
  rendered.close();
  finish(farmPhoto("orphan-1"));
  await waitFor(() =>
    expect(mocks.deleteImage).toHaveBeenCalledWith("orphan-1", { keepalive: true }),
  );
  expect(mocks.upload).toHaveBeenCalledTimes(1);
});

function DetailWithBreadcrumb() {
  const items = useAdminBreadcrumbs([]);
  return (
    <>
      <nav aria-label="Farm breadcrumb">
        {items.map(({ label, href }) =>
          href ? (
            <a key={href} href={href}>
              {label}
            </a>
          ) : (
            <span key={label}>{label}</span>
          ),
        )}
      </nav>
      <FarmDetail farmId="farm-1" />
    </>
  );
}

function FarmBreadcrumbScope() {
  const current = useSyncExternalStore(subscribeRoute, readSearch);
  return (
    <AdminBreadcrumbProvider pathname="/farms/farm-1" search={current.toString()}>
      <DetailWithBreadcrumb />
    </AdminBreadcrumbProvider>
  );
}

it("retries the failed Farm list read and shows a filtered empty result", async () => {
  search = new URLSearchParams("search=unknown&is_active=false");
  mocks.list.mockRejectedValueOnce(new Error("network_error")).mockResolvedValueOnce({
    data: [],
    meta: { page: 1, page_size: 20, total: 0 },
  });
  view(<FarmList />);
  fireEvent.click(
    within(await screen.findByRole("alert")).getByRole("button", { name: "Thử lại" }),
  );
  expect(await screen.findByText("Không tìm thấy trang trại phù hợp.")).toBeVisible();
  expect(mocks.list).toHaveBeenLastCalledWith(
    {
      search: "unknown",
      page: 1,
      is_active: false,
    },
    expect.any(AbortSignal),
  );
  expect(mocks.tracker).not.toHaveBeenCalled();
});

it("opens Information from the old Tracker query and keeps the draft and browsing context across tabs", async () => {
  mocks.tracker.mockResolvedValue(trackerProfile);
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct], 3, 41));
  search = new URLSearchParams(
    "search=xanh&is_active=true&page=2&supply_search=rau&supply_status=all&supply_page=3&view=tracker&tab=tracker",
  );
  view(<FarmBreadcrumbScope />);
  const breadcrumb = within(screen.getByRole("navigation", { name: "Farm breadcrumb" }));
  expect(breadcrumb.getByText("Chi tiết trang trại")).toBeVisible();
  const count = await screen.findByLabelText("Số người đăng ký 6 tháng");
  expect(breadcrumb.getByText("Nông trại Xanh")).toBeVisible();
  expect(breadcrumb.getByRole("link", { name: "Danh sách trang trại" })).toHaveAttribute(
    "href",
    "/farms?search=xanh&is_active=true&page=2",
  );
  expect(screen.getByRole("tab", { name: "Thông tin" })).toHaveAttribute("aria-selected", "true");
  expect(mocks.linked).not.toHaveBeenCalled();
  await waitFor(() => expect(count).toHaveValue("24"));
  fireEvent.change(count, { target: { value: "25" } });
  fireEvent.click(screen.getByRole("tab", { name: "Sản phẩm cung cấp" }));
  await waitFor(() =>
    expect(mocks.linked).toHaveBeenCalledExactlyOnceWith(
      "farm-1",
      { page: 3, search: "rau", supplyStatus: "supplying" },
      expect.any(AbortSignal),
    ),
  );
  fireEvent.click(screen.getByRole("tab", { name: "Thông tin" }));
  expect(await screen.findByLabelText("Số người đăng ký 6 tháng")).toHaveValue("25");
  expect(screen.getByDisplayValue("Rau sạch")).toBeVisible();
  expect(mocks.push.mock.calls).toEqual([
    [
      "/farms/farm-1?search=xanh&is_active=true&page=2&supply_search=rau&supply_status=all&supply_page=3",
      { scroll: false },
    ],
    [
      "/farms/farm-1?search=xanh&is_active=true&page=2&supply_search=rau&supply_status=all&supply_page=3&tab=information",
      { scroll: false },
    ],
  ]);
  expect(mocks.get).toHaveBeenCalledTimes(1);
  expect(mocks.tracker).toHaveBeenCalledTimes(1);
});

it("corrects a late out-of-range supply page only when the Products tab is active", async () => {
  setRoute("/farms/farm-1?search=green&supply_status=all&supply_page=3");
  const reduced = linkedResult([linkedProduct]);
  const pending = deferred<typeof reduced>();
  mocks.linked.mockReturnValueOnce(pending.promise).mockResolvedValue(reduced);
  view(<FarmDetail farmId={farm.id} />);
  await waitFor(() =>
    expect(mocks.linked).toHaveBeenCalledExactlyOnceWith(
      farm.id,
      { page: 3, search: "", supplyStatus: "supplying" },
      expect.any(AbortSignal),
    ),
  );
  const information = screen.getByRole("tab", { name: "Thông tin" });
  fireEvent.click(information);
  fireEvent.change(await screen.findByDisplayValue(farm.name_vi), {
    target: { value: "Bản nháp" },
  });

  await act(async () => pending.resolve(reduced));
  // The inactive panel stays mounted. Waiting for the SKU proves the delayed query settled.
  await screen.findByText(linkedProduct.sku);
  expect(information).toHaveAttribute("aria-selected", "true");
  expect(screen.getByDisplayValue("Bản nháp")).toBeVisible();
  expect(mocks.replace).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("tab", { name: "Sản phẩm cung cấp" }));
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
      "/farms/farm-1?search=green&supply_status=all",
      { scroll: false },
    ),
  );
  fireEvent.click(information);
  expect(screen.getByDisplayValue("Bản nháp")).toBeVisible();
});

it("retires the Farm name and its breadcrumb when Tracker loses access", async () => {
  mocks.tracker.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));
  view(<FarmBreadcrumbScope />);
  const breadcrumb = within(screen.getByRole("navigation", { name: "Farm breadcrumb" }));
  await breadcrumb.findByText("Nông trại Xanh");
  fireEvent.click(screen.getByRole("tab", { name: "Thông tin" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(breadcrumb.queryByText("Nông trại Xanh")).not.toBeInTheDocument();
  expect(breadcrumb.getByText("Chi tiết trang trại")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Lưu thay đổi" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Tùy chọn khác" })).not.toBeInTheDocument();
});

it("reads fresh Delete blockers on 409 and confirms deactivation as a separate action", async () => {
  const blocked = {
    ...farm,
    capabilities: { delete: { allowed: false, reasons: [orderDeleteReason] } },
  };
  mocks.get.mockResolvedValueOnce(farm).mockResolvedValueOnce(blocked);
  mocks.tracker
    .mockResolvedValueOnce(trackerProfile)
    .mockResolvedValueOnce({ ...trackerProfile, version: 3 });
  mocks.removeFarm.mockRejectedValue(Object.assign(new Error("farm_in_use"), { status: 409 }));
  mocks.save.mockResolvedValue({ ...blocked, is_active: false, version: 3 });
  setRoute("/farms/farm-1?tab=information&search=Hue&supply_status=all");
  view(<FarmDetail farmId="farm-1" />);
  fireEvent.change(await screen.findByDisplayValue(farm.name_vi), {
    target: { value: "Bản nháp" },
  });
  const modal = await openFarmAction();
  const deletion = within(modal);
  act(() => {
    const confirm = deletion.getByRole("button", { name: "Xóa" });
    confirm.click();
    confirm.click();
  });
  expect(await deletion.findByRole("link", { name: "NFV-000123" })).toHaveAttribute(
    "href",
    `/store-orders/${orderDeleteReason.id}`,
  );
  expect(screen.getByRole("dialog", { name: "Xóa trang trại" })).toBe(modal);
  expect(deletion.getAllByRole("button")).toEqual([deletion.getByRole("button", { name: "Đóng" })]);
  expect(mocks.get).toHaveBeenCalledTimes(2);
  fireEvent.click(deletion.getByRole("button", { name: "Đóng" }));
  expect(screen.getByDisplayValue("Bản nháp")).toBeVisible();
  expect(screen.getByRole("tab", { name: "Thông tin" })).toHaveAttribute("aria-selected", "true");
  const deactivation = within(await openFarmAction("Ngừng hoạt động"));
  expect(mocks.save).not.toHaveBeenCalled();
  await act(async () =>
    fireEvent.click(deactivation.getByRole("button", { name: "Ngừng hoạt động" })),
  );
  expect(await screen.findByText("Ngừng hoạt động")).toBeVisible();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith("farm-1", { version: 2, is_active: false });
  expect(mocks.removeFarm).toHaveBeenCalledTimes(1);
  expect(mocks.disableTracker).not.toHaveBeenCalled();
  expect(mocks.replace).not.toHaveBeenCalled();
  expect(mocks.refresh).not.toHaveBeenCalled();
  fireEvent.click(await farmMenu());
  expect(await screen.findByRole("menuitem", { name: "Bật hoạt động" })).toBeEnabled();
  expect(screen.getByDisplayValue("Bản nháp")).toBeVisible();
});

it("discloses only representative source, order, and archived supply links, with products opening their stock", async () => {
  const archive = {
    ...supplyingDeleteReason,
    code: "legacy_supply" as const,
    name_vi: "Rau archive",
  };
  mocks.get.mockResolvedValue({
    ...farm,
    capabilities: {
      delete: { allowed: false, reasons: [supplyingDeleteReason, orderDeleteReason, archive] },
    },
  });
  setRoute("/farms/farm-1?search=Hue&page=2&supply_status=all");
  view(<FarmDetail farmId={farm.id} />);
  const trigger = await farmMenu();
  expect(
    screen.queryByText("Không thể xóa trang trại vì còn dữ liệu liên quan."),
  ).not.toBeInTheDocument();
  const dialog = within(await openFarmAction());
  expect(dialog.getByText("Không thể xóa trang trại vì còn dữ liệu liên quan.")).toBeVisible();
  for (const name of ["Rau muống", "Rau archive"]) {
    expect(dialog.getByRole("link", { name })).toHaveAttribute(
      "href",
      `/stock/products/${supplyingDeleteReason.id}?tab=batches&farm=${farm.id}`,
    );
  }
  expect(dialog.getByRole("link", { name: "NFV-000123" })).toBeVisible();
  expect(within(dialog.getByRole("list")).getAllByRole("listitem")).toHaveLength(3);
  expect(dialog.queryByText(/Growth Tracker/)).not.toBeInTheDocument();
  const close = dialog.getByRole("button", { name: "Đóng" });
  expect(dialog.getAllByRole("button")).toEqual([close]);
  fireEvent.click(close);
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(mocks.get).toHaveBeenCalledTimes(1);
  expect(mocks.removeFarm).not.toHaveBeenCalled();
  expect(mocks.source).not.toHaveBeenCalled();
});

it("lists stock history and held stock as reasons a Farm cannot be deleted", async () => {
  const history = { ...supplyingDeleteReason, code: "stock_history" as const };
  mocks.get.mockResolvedValue({
    ...farm,
    capabilities: { delete: { allowed: false, reasons: [history] } },
  });
  const first = view(<FarmDetail farmId={farm.id} />);
  let dialog = within(await openFarmAction());
  expect(dialog.getByText(/Lịch sử nhập – bán/)).toBeVisible();
  expect(dialog.getByRole("link", { name: "Rau muống" })).toBeVisible();
  first.unmount();

  mocks.get.mockResolvedValue({
    ...farm,
    capabilities: { delete: { allowed: false, reasons: [{ code: "stock_reserved" }] } },
  });
  view(<FarmDetail farmId={farm.id} />);
  dialog = within(await openFarmAction());
  expect(dialog.getByText("Hàng đang giữ cho đơn hoặc CSA")).toBeVisible();
  expect(dialog.queryByRole("link")).not.toBeInTheDocument();
});

it.each([undefined, { delete: { allowed: true, reasons: [orderDeleteReason] } }])(
  "verifies absent or malformed capabilities before allowing Delete (%j)",
  async (capabilities) => {
    mocks.get.mockResolvedValueOnce({ ...farm, capabilities }).mockResolvedValueOnce(farm);
    view(<FarmDetail farmId={farm.id} />);
    const dialog = within(await openFarmAction());
    expect(dialog.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Đóng" })).toBeEnabled();
    expect(mocks.get).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog.getByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
    expect(await dialog.findByRole("button", { name: "Xóa" })).toBeEnabled();
    expect(mocks.get).toHaveBeenCalledTimes(2);
    expect(mocks.removeFarm).not.toHaveBeenCalled();
  },
);

it("keeps confirmation unavailable after a protected conflict when an immediate GET still reports the old capability", async () => {
  mocks.removeFarm.mockRejectedValue(fail("farm_delete_protected", 409));
  view(<FarmDetail farmId={farm.id} />);
  const dialog = within(await openFarmAction());
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  expect(dialog.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Kiểm tra dữ liệu mới nhất" })),
  );
  expect(mocks.get).toHaveBeenCalledTimes(3);
  expect(dialog.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  // The deletion names the supply the confirmation showed.
  expect(mocks.removeFarm).toHaveBeenCalledExactlyOnceWith(farm.id, "c".repeat(64));
  expect(mocks.replace).not.toHaveBeenCalled();
});

it("requires a new explicit Delete after the request times out away from the Farm route", async () => {
  const pending = deferred<void>();
  mocks.removeFarm.mockReturnValueOnce(pending.promise);
  const page = view(<FarmDetail farmId={farm.id} />);
  fireEvent.click(within(await openFarmAction()).getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledTimes(1));
  page.change(<p>Other route</p>);
  page.change(<FarmDetail farmId={farm.id} />);
  expect(await farmMenu()).toBeDisabled();
  page.change(<p>Other route</p>);
  await act(async () => pending.reject(fail("request_timeout", 408)));
  page.change(<FarmDetail farmId={farm.id} />);
  expect(await farmMenu()).toBeDisabled();
  fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  fireEvent.click(await screen.findByRole("button", { name: "Xem lại thao tác xóa" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Xóa trang trại" }));
  expect(dialog.getByText(/lần xóa trước chưa được xác nhận/)).toBeVisible();
  expect(mocks.removeFarm).toHaveBeenCalledTimes(1);
  mocks.removeFarm.mockResolvedValueOnce(undefined);
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledTimes(2));
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith("/farms");
});

it("keeps the earlier timeout unresolved when a new Delete is definitely rejected", async () => {
  mocks.removeFarm
    .mockRejectedValueOnce(fail("request_timeout", 408))
    .mockRejectedValueOnce(fail("farm_in_use", 409, { reasons: [orderDeleteReason] }));
  mocks.get
    .mockResolvedValueOnce(farm)
    .mockResolvedValueOnce(farm)
    .mockResolvedValueOnce({
      ...farm,
      capabilities: { delete: { allowed: false, reasons: [orderDeleteReason] } },
    });
  view(<FarmDetail farmId={farm.id} />);
  const dialog = within(await openFarmAction());
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Xóa" }));
  expect(await dialog.findByRole("link", { name: orderDeleteReason.label })).toBeVisible();
  expect(dialog.getByText(/lần xóa trước chưa được xác nhận/)).toBeVisible();
  expect(dialog.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  expect(await farmMenu()).toBeDisabled();
  expect(mocks.removeFarm).toHaveBeenCalledTimes(2);
  expect(mocks.replace).not.toHaveBeenCalled();
});

it("accepts current allowed capability after a definite source-change rejection", async () => {
  mocks.removeFarm.mockRejectedValueOnce(fail("farm_product_changed", 409));
  view(<FarmDetail farmId={farm.id} />);
  const modal = await openFarmAction();
  const dialog = within(modal);
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  expect(await dialog.findByRole("button", { name: "Xóa" })).toBeEnabled();
  expect(screen.getByRole("dialog", { name: "Xóa trang trại" })).toBe(modal);
  expect(mocks.removeFarm).toHaveBeenCalledTimes(1);
});

it("rechecks a same-version supply blocker after a late Farm toggle before enabling Delete", async () => {
  const pending = deferred<Farm>();
  const verification = deferred<Farm>();
  let client!: QueryClient;
  const toggled = { ...farm, version: farm.version + 1, is_active: false };
  const blocked = {
    ...toggled,
    capabilities: { delete: { allowed: false, reasons: [orderDeleteReason] } },
  };
  mocks.save.mockReturnValueOnce(pending.promise);
  mocks.get
    .mockResolvedValueOnce(farm)
    .mockResolvedValueOnce(blocked)
    .mockReturnValueOnce(verification.promise);
  view(
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <FarmDetail farmId={farm.id} />
    </>,
  );
  const dialog = within(await openFarmAction("Ngừng hoạt động"));
  fireEvent.click(dialog.getByRole("button", { name: "Ngừng hoạt động" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
  await act(async () => client.invalidateQueries({ queryKey: farmDetailKey(farm.id) }));
  await act(async () => pending.resolve(toggled));
  const deletion = within(await openFarmAction());
  expect(deletion.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  expect(mocks.get).toHaveBeenCalledTimes(3);
  await act(async () => verification.resolve(blocked));
  expect(await deletion.findByRole("link", { name: orderDeleteReason.label })).toBeVisible();
  expect(deletion.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  expect(mocks.removeFarm).not.toHaveBeenCalled();
});

it("shows validated previous rejection reasons when current Farm verification fails", async () => {
  mocks.get
    .mockResolvedValueOnce(farm)
    .mockRejectedValueOnce(new Error("network_error"))
    .mockResolvedValueOnce(farm);
  mocks.removeFarm.mockRejectedValue(fail("farm_in_use", 409, { reasons: [orderDeleteReason] }));
  view(<FarmDetail farmId={farm.id} />);
  const dialog = within(await openFarmAction());
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  expect(await dialog.findByRole("link", { name: orderDeleteReason.label })).toBeVisible();
  expect(dialog.getByText("Lý do của lần xóa vừa bị từ chối")).toBeVisible();
  expect(dialog.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  expect(await dialog.findByRole("button", { name: "Xóa" })).toBeEnabled();
  expect(dialog.queryByRole("link", { name: orderDeleteReason.label })).not.toBeInTheDocument();
  expect(mocks.removeFarm).toHaveBeenCalledTimes(1);
});

it("asks again when stock changed after the confirmation opened, though the Farm version did not", async () => {
  let client!: QueryClient;
  mocks.removeFarm.mockResolvedValue(undefined);
  viewFarmInformation(
    <CaptureQueryClient
      capture={(value) => {
        client = value;
      }}
    />,
  );
  const dialog = within(await openFarmAction());
  // A batch was received meanwhile: same Farm version, new supply revision.
  const restocked = "d".repeat(64);
  act(() => {
    client.setQueryData(farmDetailKey(farm.id), {
      ...farm,
      capabilities: { delete: { allowed: true, reasons: [], revision: restocked } },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  });
  expect(mocks.removeFarm).not.toHaveBeenCalled();
  expect(await dialog.findByText(/Hãy xem lại và xác nhận/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledExactlyOnceWith(farm.id, restocked));
});

it("uses the same confirmation dialog and requires a second click after the displayed Farm changes", async () => {
  let client!: QueryClient;
  mocks.removeFarm.mockResolvedValue(undefined);
  viewFarmInformation(
    <CaptureQueryClient
      capture={(value) => {
        client = value;
      }}
    />,
  );
  const modal = await openFarmAction();
  const dialog = within(modal);
  act(() => {
    client.setQueryData(farmDetailKey(farm.id), { ...farm, version: 3, name_vi: "Tên mới" });
    fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  });
  expect(mocks.removeFarm).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Xóa trang trại" })).toBe(modal);
  expect(await dialog.findByText(/Hãy xem lại và xác nhận/)).toBeVisible();
  expect(dialog.getByText(/Xóa Tên mới/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledTimes(1));
});

it("settles once when a canonical Farm 404 wins the race with a pending Delete", async () => {
  const pending = deferred<void>();
  let client!: QueryClient;
  mocks.removeFarm.mockReturnValueOnce(pending.promise);
  mocks.get.mockResolvedValueOnce(farm).mockRejectedValueOnce(fail("not_found", 404));
  view(
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <FarmDetail farmId={farm.id} />
    </>,
  );
  fireEvent.click(within(await openFarmAction()).getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledTimes(1));
  await act(async () => client.invalidateQueries({ queryKey: farmDetailKey(farm.id) }));
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith("/farms"));
  await act(async () => pending.resolve(undefined));
  expect(mocks.replace).toHaveBeenCalledTimes(1);
  expect(client.getQueryData(farmDetailKey(farm.id))).toBeNull();
  expect(mocks.get).toHaveBeenCalledTimes(2);
});

it("does not restore a deleted Farm when a prior canonical GET completes with a stale snapshot", async () => {
  const pendingDelete = deferred<void>();
  const pendingRead = deferred<Farm>();
  let client!: QueryClient;
  mocks.removeFarm.mockReturnValueOnce(pendingDelete.promise);
  mocks.get.mockResolvedValueOnce(farm).mockReturnValueOnce(pendingRead.promise);
  view(
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <FarmDetail farmId={farm.id} />
    </>,
  );
  fireEvent.click(within(await openFarmAction()).getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledTimes(1));
  act(() => {
    void client.invalidateQueries({ queryKey: farmDetailKey(farm.id) });
  });
  await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  await act(async () => pendingDelete.resolve(undefined));
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith("/farms"));
  await act(async () => pendingRead.resolve(farm));
  expect(client.getQueryData(farmDetailKey(farm.id))).toBeNull();
  expect(screen.queryByRole("heading", { name: farm.name_vi })).not.toBeInTheDocument();
  expect(mocks.replace).toHaveBeenCalledTimes(1);
});

it("retires only the deleted Farm when its 204 arrives after navigating to another Farm", async () => {
  const pending = deferred<void>();
  let client!: QueryClient;
  const other = { ...farm, id: "farm-2", name_vi: "Trang trại khác" };
  mocks.removeFarm.mockReturnValueOnce(pending.promise);
  mocks.get.mockResolvedValueOnce(farm).mockResolvedValueOnce(other);
  const shell = (id: string) => (
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <FarmDetail farmId={id} />
    </>
  );
  const page = view(shell(farm.id));
  fireEvent.click(within(await openFarmAction()).getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledTimes(1));
  page.change(shell(other.id));
  expect(await screen.findByRole("heading", { name: other.name_vi })).toBeVisible();
  expect(await farmMenu()).toBeEnabled();
  await act(async () => pending.resolve(undefined));
  expect(client.getQueryData(farmDetailKey(farm.id))).toBeNull();
  expect(client.getQueryData(farmDetailKey(other.id))).toEqual(other);
  expect(mocks.replace).not.toHaveBeenCalled();
});

it("does not apply a late Delete from a retired session to the next session for the same Farm", async () => {
  const pending = deferred<void>();
  mocks.removeFarm.mockReturnValueOnce(pending.promise);
  const shell = (session: string) => (
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider key={session}>
          <FarmDetail farmId={farm.id} />
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>
  );
  const page = render(shell("old-session"));
  fireEvent.click(within(await openFarmAction()).getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledTimes(1));
  page.rerender(shell("new-session"));
  expect(await farmMenu()).toBeEnabled();
  await act(async () => pending.resolve(undefined));
  expect(await farmMenu()).toBeEnabled();
  expect(mocks.replace).not.toHaveBeenCalled();
});

it("keeps a newer same-version Farm capability when the Delete recovery GET returns late", async () => {
  const pending = deferred<Farm>();
  mocks.get
    .mockResolvedValueOnce(farm)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({
      ...farm,
      capabilities: { delete: { allowed: false, reasons: [orderDeleteReason] } },
    });
  mocks.removeFarm.mockRejectedValue(fail("farm_product_changed", 409));
  let client: QueryClient | undefined;
  view(
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <FarmDetail farmId={farm.id} />
    </>,
  );
  const dialog = within(await openFarmAction());
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  await act(async () => client!.invalidateQueries({ queryKey: farmDetailKey(farm.id) }));
  await act(async () =>
    pending.resolve({
      ...farm,
      capabilities: { delete: { allowed: false, reasons: [supplyingDeleteReason] } },
    }),
  );
  expect(await screen.findByRole("link", { name: "NFV-000123" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Rau muống" })).not.toBeInTheDocument();
  expect(dialog.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  expect(mocks.get).toHaveBeenCalledTimes(3);
  expect(mocks.removeFarm).toHaveBeenCalledTimes(1);
});

it("checks capability again before confirming a previously allowed Delete", async () => {
  let client: QueryClient | undefined;
  view(
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <FarmDetail farmId={farm.id} />
    </>,
  );
  const modal = await openFarmAction();
  const dialog = within(modal);
  const confirm = dialog.getByRole("button", { name: "Xóa" });
  await act(async () => {
    client!.setQueryData(farmDetailKey(farm.id), {
      ...farm,
      capabilities: { delete: { allowed: false, reasons: [orderDeleteReason] } },
    });
    // React has not yet re-rendered the disabled confirmation.
    confirm.click();
  });
  expect(mocks.removeFarm).not.toHaveBeenCalled();
  expect(await dialog.findByRole("link", { name: "NFV-000123" })).toBeVisible();
  expect(screen.getByRole("dialog", { name: "Xóa trang trại" })).toBe(modal);
  expect(dialog.getAllByRole("button")).toEqual([dialog.getByRole("button", { name: "Đóng" })]);
});

it("uses only GET to recover a timed-out Delete until a missing Farm confirms the result", async () => {
  const changedDashboard = observeDashboardChanges();
  setRoute("/farms/farm-1?search=Hue&is_active=true&page=2");
  mocks.removeFarm.mockRejectedValue(fail("request_timeout", 408));
  mocks.get
    .mockResolvedValueOnce(farm)
    .mockResolvedValueOnce({ ...farm, version: farm.version + 1 })
    .mockRejectedValueOnce(fail("request_timeout", 404))
    .mockRejectedValueOnce(fail("request_failed", 404))
    .mockRejectedValueOnce(
      Object.assign(new Error("request_failed"), {
        status: 404,
        payload: { detail: "No Farm matches the given query." },
      }),
    );
  view(<FarmDetail farmId={farm.id} />);
  const dialog = within(await openFarmAction());
  fireEvent.click(dialog.getByRole("button", { name: "Xóa" }));
  const verify = () => screen.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" });
  expect(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" })).toBeVisible();
  expect(dialog.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("button", { name: "Đóng" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(await verify());
  const reopen = await screen.findByRole("button", { name: "Xem lại thao tác xóa" });
  expect(await farmMenu()).toBeDisabled();
  fireEvent.click(reopen);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const check = await verify();
    await act(async () => fireEvent.click(check));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument(),
    );
    expect(await farmMenu()).toBeDisabled();
    expect(mocks.replace).not.toHaveBeenCalled();
  }
  const check = await verify();
  await act(async () => fireEvent.click(check));
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
      "/farms?search=Hue&is_active=true&page=2",
    ),
  );
  expect(screen.queryByRole("button", { name: "Tùy chọn khác" })).not.toBeInTheDocument();
  expect(mocks.get).toHaveBeenCalledTimes(5);
  expect(mocks.removeFarm).toHaveBeenCalledTimes(1);
  expect(changedDashboard).toHaveBeenCalledTimes(1);
});

it("retires the Farm and supply cache after a confirmed Delete and restores list filters", async () => {
  setRoute("/farms/farm-1?search=Hue&is_active=true&page=2");
  mocks.removeFarm.mockResolvedValue(undefined);
  let client: QueryClient | undefined;
  view(
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <FarmDetail farmId={farm.id} />
    </>,
  );
  const dialog = within(await openFarmAction());
  const sourceKey = [...farmSupplyKey(farm.id), "source", linkedProduct.id];
  client!.setQueryData(sourceKey, linkedProduct);
  client!.setQueryData(farmListKey, [farm]);
  const confirm = dialog.getByRole("button", { name: "Xóa" });
  await act(async () => {
    confirm.click();
    confirm.click();
  });
  expect(mocks.removeFarm).toHaveBeenCalledExactlyOnceWith(farm.id, "c".repeat(64));
  expect(client!.getQueryData(farmDetailKey(farm.id))).toBeNull();
  expect(client!.getQueryData(sourceKey)).toBeUndefined();
  expect(client!.getQueryState(farmListKey)?.isInvalidated).toBe(true);
  await waitFor(() =>
    expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(
      "/farms?search=Hue&is_active=true&page=2",
    ),
  );
  expect(mocks.get).toHaveBeenCalledTimes(1);
});

it("opens a product's stock at this Farm without fetching capabilities or batches for rows", async () => {
  setRoute("/farms/farm-1?search=Hue&supply_search=rau&supply_status=all");
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  view(<FarmDetail farmId="farm-1" />);
  const link = await screen.findByRole("link", { name: "Rau muống" });
  expect(link).toHaveAttribute("href", "/stock/products/product-1?tab=batches&farm=farm-1");
  expect(mocks.linked).toHaveBeenCalledTimes(1);
  expect(mocks.batches).not.toHaveBeenCalled();
  expect(mocks.tracker).not.toHaveBeenCalled();
});

function fail(code: string, status: number, context?: unknown) {
  return Object.assign(new Error(code), { status, payload: { errors: [{ code, context }] } });
}

async function openAdd() {
  const add = await screen.findByRole("button", { name: "Thêm sản phẩm" });
  await waitFor(() => expect(add).toBeEnabled());
  add.focus();
  fireEvent.click(add);
  const dialog = within(await screen.findByRole("dialog", { name: "Thêm sản phẩm" }));
  await dialog.findByRole("checkbox", { name: /Rau muống/ });
  return dialog;
}

async function openProductCategoryFilter() {
  const dialog = within(screen.getByRole("dialog", { name: "Thêm sản phẩm" }));
  fireEvent.click(dialog.getByRole("button", { name: /^Bộ lọc/ }));
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  await waitFor(() => expect(control).toBeEnabled());
  return control;
}

it("keeps Farm picker summary and actions in the shared footer outside the scrolling body", async () => {
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  const action = dialog.getByRole("button", { name: "Thêm sản phẩm" });
  const footer = action.closest("footer");
  expect(footer).not.toBeNull();
  expect(footer).toContainElement(dialog.getByText("Đã chọn 0 sản phẩm"));
  expect(screen.getByRole("dialog").querySelector(".mantine-Modal-body")).not.toContainElement(
    action,
  );
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  expect(footer).toContainElement(dialog.getByRole("button", { name: "Đã chọn 1 sản phẩm" }));
});

it("shows product thumbnails in the Farm catalog and selection review without fetching Product details", async () => {
  const primaryImage: MediaAsset = {
    id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
    url: "http://localhost:3000/media/products/spinach.webp",
    width: 600,
    height: 400,
    variants: [
      { url: "http://localhost:3000/media/products/spinach-small.webp", width: 120, height: 80 },
    ],
  };
  mocks.available.mockResolvedValue({
    data: [{ ...unlinkedProduct, primary_image: primaryImage }, removedPickerProduct],
    meta: { page: 1, page_size: 30, total: 2 },
  });
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  expect(
    within(dialog.getByRole("row", { name: /Rau muống/ })).getByRole("presentation"),
  ).toHaveAttribute("src", "http://localhost:3000/media/products/spinach-small.webp");
  expect(
    within(dialog.getByRole("row", { name: /Cải ngọt/ })).queryByRole("presentation"),
  ).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("checkbox", { name: /trang hiện tại/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 2 sản phẩm" }));
  expect(dialog.getByRole("presentation")).toHaveAttribute(
    "src",
    "http://localhost:3000/media/products/spinach-small.webp",
  );
  expect(dialog.getByRole("checkbox", { name: /Cải ngọt/ })).toBeChecked();
  expect(mocks.productDetail).not.toHaveBeenCalled();
});

it("dismisses the category draft with Escape before closing the Add Products dialog", async () => {
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  selectOption(await openProductCategoryFilter(), greensCategoryId);
  fireEvent.keyDown(screen.getByRole("button", { name: "Áp dụng" }), { key: "Escape" });
  expect(screen.getByRole("dialog", { name: "Thêm sản phẩm" })).toBeVisible();
  expect(dialog.getByRole("checkbox", { name: /Rau muống/ })).toBeChecked();
  expect(screen.queryByRole("button", { name: "Áp dụng" })).not.toBeInTheDocument();
  expect(await openProductCategoryFilter()).toHaveValue("Tất cả");
  expect(mocks.available).toHaveBeenCalledTimes(1);
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 1 sản phẩm" }));
  expect(screen.queryByRole("button", { name: "Áp dụng" })).not.toBeInTheDocument();
  fireEvent.keyDown(dialog.getByRole("button", { name: "Quay lại danh sách sản phẩm" }), {
    key: "Escape",
  });
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Thêm sản phẩm" })).not.toBeInTheDocument(),
  );
});

it("keeps chosen products and removed revisions when the category hides them", async () => {
  mocks.available.mockImplementation((_id, { category_id }) =>
    Promise.resolve({
      data: category_id ? [removedPickerProduct] : [unlinkedProduct, removedPickerProduct],
      meta: { page: 1, page_size: 30, total: category_id ? 1 : 2 },
    }),
  );
  mocks.add.mockResolvedValue({ farm_id: farm.id, created_count: 2, idempotent_replay: false });
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  selectOption(await openProductCategoryFilter(), greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  await dialog.findByRole("checkbox", { name: /Cải ngọt/ });
  expect(dialog.queryByRole("checkbox", { name: /Rau muống/ })).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Cải ngọt/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 2 sản phẩm" }));
  expect(dialog.getByRole("checkbox", { name: /Rau muống/ })).toBeChecked();
  expect(dialog.getByRole("checkbox", { name: /Rau muống/ })).not.toHaveAttribute("aria-invalid");
  expect(dialog.getByRole("checkbox", { name: /Cải ngọt/ })).toBeChecked();
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeEnabled();
  fireEvent.click(dialog.getByRole("button", { name: "Quay lại danh sách sản phẩm" }));
  expect(await openProductCategoryFilter()).toHaveValue("Nông sản → Rau lá");
  fireEvent.click(dialog.getByRole("button", { name: /^Bộ lọc/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Thêm sản phẩm" }));
  await waitFor(() =>
    expect(mocks.add).toHaveBeenCalledExactlyOnceWith(farm.id, {
      idempotency_key: expect.any(String),
      items: [
        { product_id: unlinkedProduct.id, expected_source: null },
        {
          product_id: removedPickerProduct.id,
          expected_source: { id: "source-2", version: 4 },
        },
      ],
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("clears only picker search while preserving the category and selected products", async () => {
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  selectOption(await openProductCategoryFilter(), greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  const input = dialog.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "rau" } });
  fireEvent.submit(input.closest("form")!);
  await waitFor(() =>
    expect(mocks.available).toHaveBeenLastCalledWith(
      farm.id,
      { page: 1, search: "rau", category_id: greensCategoryId },
      expect.any(AbortSignal),
    ),
  );
  fireEvent.change(input, { target: { value: "draft" } });
  expect(dialog.getByText("Tìm kiếm đang áp dụng: rau")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Xóa tìm kiếm" }));
  await waitFor(() =>
    expect(mocks.available).toHaveBeenLastCalledWith(
      farm.id,
      { page: 1, search: "", category_id: greensCategoryId },
      expect.any(AbortSignal),
    ),
  );
  expect(input).toHaveValue("");
  expect(input).toHaveFocus();
  expect(dialog.getByRole("button", { name: "Đã chọn 1 sản phẩm" })).toBeVisible();
});

it("resets category changes to page one and clears only the category while preserving search", async () => {
  mocks.available.mockImplementation((_id, { page, category_id }) =>
    Promise.resolve({
      data: category_id || page === 2 ? [removedPickerProduct] : [unlinkedProduct],
      meta: { page, page_size: 30, total: category_id ? 1 : 31 },
    }),
  );
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  const searchInput = dialog.getByRole("searchbox");
  fireEvent.change(searchInput, { target: { value: "rau" } });
  fireEvent.submit(searchInput.closest("form")!);
  await waitFor(() => expect(dialog.getByRole("button", { name: "Sau" })).toBeEnabled());
  fireEvent.click(dialog.getByRole("button", { name: "Sau" }));
  await dialog.findByRole("checkbox", { name: /Cải ngọt/ });
  selectOption(await openProductCategoryFilter(), greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  await waitFor(() =>
    expect(mocks.available).toHaveBeenLastCalledWith(
      farm.id,
      { page: 1, search: "rau", category_id: greensCategoryId },
      expect.any(AbortSignal),
    ),
  );
  expect(await dialog.findByText("1 kết quả")).toBeVisible();
  expect(dialog.queryByRole("navigation")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Bộ lọc (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
  await waitFor(() =>
    expect(mocks.available).toHaveBeenLastCalledWith(
      farm.id,
      { page: 1, search: "rau", category_id: undefined },
      expect.any(AbortSignal),
    ),
  );
  expect(searchInput).toHaveValue("rau");
  expect(screen.getByRole("combobox", { name: "Danh mục" })).toHaveValue("Tất cả");
});

it("ignores a late response from a superseded Farm category", async () => {
  const stale = deferred<ReturnType<typeof linkedResult<LinkableFarmProduct>>>();
  mocks.available.mockImplementation((_id, { category_id }) => {
    if (category_id === greensCategoryId) return stale.promise;
    const rows = category_id === fruitCategoryId ? [removedPickerProduct] : [unlinkedProduct];
    return Promise.resolve({ data: rows, meta: { page: 1, page_size: 30, total: 1 } });
  });
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  const control = await openProductCategoryFilter();
  selectOption(control, greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  const nextControl = await openProductCategoryFilter();
  selectOption(nextControl, fruitCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  await dialog.findByRole("checkbox", { name: /Cải ngọt/ });
  await act(async () =>
    stale.resolve({
      data: [unlinkedProduct],
      meta: { page: 1, page_size: 30, total: 1 },
    }),
  );
  expect(await openProductCategoryFilter()).toHaveValue("Nông sản → Trái cây");
  expect(dialog.queryByRole("checkbox", { name: /Rau muống/ })).not.toBeInTheDocument();
  expect(dialog.getByRole("checkbox", { name: /Cải ngọt/ })).toBeEnabled();
});

it("disables the category selector during its initial load without blocking product selection", async () => {
  const pending = deferred<StoreCategory[]>();
  mocks.categories.mockReturnValueOnce(pending.promise);
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("button", { name: "Bộ lọc" }));
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  expect(control).toBeDisabled();
  expect(dialog.getByRole("checkbox", { name: /Rau muống/ })).toBeEnabled();
  await act(async () => pending.resolve(pickerCategories));
  await waitFor(() => expect(control).toBeEnabled());
  selectOption(control, categoryRoot.id);
  expect(control).toHaveValue("Nông sản");
});

it("retries a transient category failure while keeping the verified Farm catalog", async () => {
  mocks.categories.mockRejectedValueOnce(new Error("network_error"));
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  const alert = await dialog.findByRole("alert");
  expect(alert).toHaveTextContent("Danh mục:");
  expect(dialog.getByRole("checkbox", { name: /Rau muống/ })).toBeEnabled();
  fireEvent.click(dialog.getByRole("button", { name: "Bộ lọc" }));
  const control = await screen.findByRole("combobox", { name: "Danh mục" });
  expect(control).toBeDisabled();
  fireEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));
  await waitFor(() => expect(control).toBeEnabled());
  expect(dialog.queryByRole("alert")).not.toBeInTheDocument();
  expect(mocks.categories).toHaveBeenCalledTimes(2);
});

it("withdraws the picker after its category request loses website-admin access", async () => {
  const pending = deferred<StoreCategory[]>();
  mocks.categories.mockReturnValueOnce(pending.promise);
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  await act(async () => pending.reject(fail("forbidden", 403)));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Thêm sản phẩm" })).not.toBeInTheDocument(),
  );
  expect(screen.queryByText("Rau muống")).not.toBeInTheDocument();
  expect(mocks.add).not.toHaveBeenCalled();
});

it("shows a filtered empty state when a category has no available products", async () => {
  mocks.available.mockImplementation((_id, { category_id }) =>
    Promise.resolve({
      data: category_id ? [] : [unlinkedProduct],
      meta: { page: 1, page_size: 30, total: category_id ? 0 : 1 },
    }),
  );
  view(<FarmDetail farmId={farm.id} />);
  const dialog = await openAdd();
  selectOption(await openProductCategoryFilter(), greensCategoryId);
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
  expect(await dialog.findByText("Không có sản phẩm phù hợp.")).toBeVisible();
  expect(dialog.queryByText("Không có sản phẩm để thêm.")).not.toBeInTheDocument();
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeDisabled();
});

it("updates category paths when the Admin language changes", async () => {
  view(
    <>
      <LanguageSwitcher />
      <FarmDetail farmId={farm.id} />
    </>,
  );
  await openAdd();
  const control = await openProductCategoryFilter();
  selectOption(control, greensCategoryId);
  expect(control).toHaveValue("Nông sản → Rau lá");
  fireEvent.click(screen.getByRole("radio", { name: "EN" }));
  expect(screen.getByRole("combobox", { name: "Category" })).toHaveValue("Produce → Greens");
});

it("selects multiple products across search and pagination and submits only one bulk linking intent", async () => {
  prepareInventory();
  const third = { ...unlinkedProduct, id: "product-3", sku: "RAU-03", name_vi: "Cải bẹ" };
  mocks.available.mockImplementation((_id, { page, search }) =>
    Promise.resolve({
      data: search ? [third] : page === 2 ? [removedPickerProduct] : [unlinkedProduct, third],
      meta: { page, page_size: 30, total: search ? 1 : 31 },
    }),
  );
  mocks.get
    .mockResolvedValueOnce({ ...farm, capabilities: { can_add_supply: false } })
    .mockResolvedValueOnce({
      ...farm,
      capabilities: {
        delete: { allowed: false, reasons: [supplyingDeleteReason] },
        can_add_supply: true,
      },
    });
  const result = deferred<{ farm_id: string; created_count: number; idempotent_replay: boolean }>();
  mocks.add.mockReturnValue(result.promise);
  view(<FarmDetail farmId={farm.id} />);
  expect(mocks.available).not.toHaveBeenCalled();
  const dialog = await openAdd();
  expect(dialog.getAllByText("500 g")).toHaveLength(2);
  expect(dialog.queryByRole("spinbutton")).not.toBeInTheDocument();
  expect(
    dialog.queryByText(/Ngày bắt đầu|Ngày kết thúc|Số lượng đơn vị bán/),
  ).not.toBeInTheDocument();
  const first = dialog.getByRole("checkbox", { name: /Rau muống/ });
  const all = dialog.getByRole("checkbox", { name: /trang hiện tại/ });
  first.focus();
  expect(first).toHaveFocus();
  fireEvent.click(first);
  expect(all).toBePartiallyChecked();
  fireEvent.click(all);
  expect(all).toBeChecked();
  fireEvent.click(all);
  expect(first).not.toBeChecked();
  fireEvent.click(first);

  fireEvent.click(dialog.getByRole("button", { name: "Sau" }));
  fireEvent.click(await dialog.findByRole("checkbox", { name: /trang hiện tại/ }));
  await waitFor(() => expect(dialog.getByRole("checkbox", { name: /Cải ngọt/ })).toBeChecked());
  expect(dialog.getAllByRole("table")).toHaveLength(1);
  expect(dialog.getAllByText("Cải ngọt")).toHaveLength(1);
  expect(dialog.getByText("RAU-02 · Đã từng cung cấp")).toBeVisible();
  const search = dialog.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "Cải - #" } });
  expect(mocks.available).toHaveBeenCalledTimes(2);
  fireEvent.submit(search.closest("form")!);
  expect(await dialog.findByRole("checkbox", { name: /Cải bẹ/ })).not.toBeChecked();
  expect(mocks.available).toHaveBeenLastCalledWith(
    farm.id,
    { page: 1, search: "Cải - #", category_id: undefined },
    expect.any(AbortSignal),
  );
  expect(dialog.getByText("Đã chọn 2 sản phẩm")).toBeVisible();
  expect(dialog.queryByText("Cải ngọt")).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 2 sản phẩm" }));
  expect(dialog.getAllByRole("table")).toHaveLength(1);
  expect(dialog.getByRole("checkbox", { name: /Cải ngọt/ })).toBeChecked();
  fireEvent.click(dialog.getByRole("button", { name: "Quay lại danh sách sản phẩm" }));
  expect(dialog.getByRole("searchbox")).toHaveValue("Cải - #");
  expect(dialog.getByRole("checkbox", { name: /Cải bẹ/ })).not.toBeChecked();
  const save = dialog.getByRole("button", { name: "Thêm sản phẩm" });
  act(() => {
    save.click();
    save.click();
  });
  await waitFor(() =>
    expect(mocks.add).toHaveBeenCalledExactlyOnceWith(farm.id, {
      idempotency_key: expect.any(String),
      items: [
        { product_id: "product-1", expected_source: null },
        { product_id: "product-2", expected_source: { id: "source-2", version: 4 } },
      ],
    }),
  );
  expect(save).toBeDisabled();
  await act(async () =>
    result.resolve({ farm_id: farm.id, created_count: 2, idempotent_replay: false }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.replace).not.toHaveBeenCalled();
  await waitFor(() => expect(mocks.linked).toHaveBeenCalledTimes(2));
  expect(mocks.categories).toHaveBeenCalledOnce();
  expect(mocks.source).not.toHaveBeenCalled();
  expect(mocks.batches).not.toHaveBeenCalled();
});

it("retains a stale removed revision for review until the administrator reselects it", async () => {
  const refreshedProduct = {
    ...removedPickerProduct,
    removed_source: { ...removedPickerProduct.removed_source, version: 5 },
  };
  const meta = { page: 1, page_size: 30, total: 2 };
  mocks.available
    .mockResolvedValueOnce({ data: [unlinkedProduct, removedPickerProduct], meta })
    .mockResolvedValue({ data: [unlinkedProduct, refreshedProduct], meta });
  mocks.add.mockResolvedValue({});
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Cải ngọt/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Làm mới" }));
  const issue = await dialog.findByText(/Phiên bản nguồn cung đã thay đổi/);
  expect(dialog.getByRole("checkbox", { name: /Cải ngọt/ })).toHaveAccessibleDescription(
    issue.textContent,
  );
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 1 sản phẩm" }));
  fireEvent.click(dialog.getByRole("checkbox", { name: /Cải ngọt/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Quay lại danh sách sản phẩm" }));
  fireEvent.click(dialog.getByRole("checkbox", { name: /Cải ngọt/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Thêm sản phẩm" }));
  await waitFor(() =>
    expect(mocks.add).toHaveBeenCalledExactlyOnceWith(farm.id, {
      idempotency_key: expect.any(String),
      items: [{ product_id: "product-2", expected_source: { id: "source-2", version: 5 } }],
    }),
  );
});

it("restores focus to the add-products trigger while its linked list refreshes", async () => {
  const refresh = deferred<ReturnType<typeof linkedResult>>();
  mocks.linked.mockResolvedValueOnce(linkedResult([])).mockReturnValueOnce(refresh.promise);
  mocks.add.mockResolvedValue({});
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  const submit = dialog.getByRole("button", { name: "Thêm sản phẩm" });
  submit.focus();
  fireEvent.click(submit);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mocks.linked).toHaveBeenCalledTimes(2);
  const trigger = screen.getByRole("button", { name: "Thêm sản phẩm" });
  await waitFor(() => expect(trigger).toHaveFocus());
  await act(async () => refresh.resolve(linkedResult([])));
});

it("enforces the 50-product request limit across catalog pages and exposes the English controls", async () => {
  const available = Array.from({ length: 51 }, (_, index) => ({
    ...unlinkedProduct,
    id: `available-${index}`,
    name_en:
      index === 0 ? "Water spinach " + "long-variety-".repeat(16) : `Catalog product ${index + 1}`,
    sku: `SK-${String(index + 1).padStart(3, "0")}`,
  }));
  mocks.available.mockImplementation((_id, { page }) =>
    Promise.resolve({
      data: available.slice((page - 1) * 30, page * 30),
      meta: { page, page_size: 30, total: available.length },
    }),
  );
  view(<FarmProducts farm={farm} />, "en");
  const trigger = await screen.findByRole("button", { name: "Add products" });
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.click(trigger);
  const dialog = within(await screen.findByRole("dialog", { name: "Add products" }));
  const first = await dialog.findByRole("checkbox", { name: /SK-001/ });
  expect(first).toHaveAttribute("type", "checkbox");
  expect(dialog.getByText(available[0].name_en)).toBeVisible();
  fireEvent.click(dialog.getByRole("checkbox", { name: "Select all products on this page" }));
  expect(dialog.getByText("30 products selected")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Next" }));
  await dialog.findByRole("checkbox", { name: /SK-031/ });
  expect(dialog.getByRole("checkbox", { name: "Select all products on this page" })).toBeDisabled();
  expect(dialog.getByText("You can add up to 50 products at a time.")).toBeVisible();
  const rows = dialog.getAllByRole("checkbox", { name: /Catalog product/ });
  for (const row of rows.slice(0, 20)) fireEvent.click(row);
  expect(dialog.getByText("50 products selected")).toBeVisible();
  expect(rows[20]).toBeDisabled();
  expect(dialog.getByRole("button", { name: "Add products" })).toBeEnabled();
});

it("retains a selected product in review when a complete catalog refresh shows it became unavailable", async () => {
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  mocks.available.mockResolvedValueOnce({ data: [], meta: { page: 1, page_size: 30, total: 0 } });
  fireEvent.click(dialog.getByRole("button", { name: "Làm mới" }));
  expect(await dialog.findByText("Không có sản phẩm để thêm.")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 1 sản phẩm" }));
  expect(dialog.getByText(/Sản phẩm không còn khả dụng/)).toBeVisible();
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeDisabled();
  expect(mocks.add).not.toHaveBeenCalled();
});

it("keeps selected products eligible when a filtered refresh stops matching their name or code", async () => {
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  const search = dialog.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "RAU-01" } });
  fireEvent.submit(search.closest("form")!);
  const selected = await dialog.findByRole("checkbox", { name: /Rau muống/ });
  fireEvent.click(selected);
  mocks.available.mockResolvedValueOnce({ data: [], meta: { page: 1, page_size: 30, total: 0 } });
  fireEvent.click(dialog.getByRole("button", { name: "Làm mới" }));
  expect(await dialog.findByText("Không có sản phẩm phù hợp.")).toBeVisible();
  expect(dialog.getByText("Đã chọn 1 sản phẩm")).toBeVisible();
  expect(dialog.queryByText(/Sản phẩm không còn khả dụng/)).not.toBeInTheDocument();
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeEnabled();
});

it("marks the exact stale item from a scoped product 404 and keeps other selections for review", async () => {
  const other = { ...unlinkedProduct, id: "product-2", name_vi: "Cải xanh", sku: "RAU-02" };
  mocks.available.mockResolvedValue({
    data: [unlinkedProduct, other],
    meta: { page: 1, page_size: 30, total: 2 },
  });
  mocks.add.mockRejectedValueOnce(fail("not_found", 404, { product_id: other.id, item_index: 1 }));
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /trang hiện tại/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Thêm sản phẩm" }));
  expect(await dialog.findByText(/Sản phẩm không còn khả dụng/)).toBeVisible();
  expect(dialog.getByText("Đã chọn 2 sản phẩm")).toBeVisible();
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeDisabled();
  expect(dialog.getByRole("checkbox", { name: /Rau muống/ })).not.toHaveAttribute("aria-invalid");
  expect(dialog.getByRole("checkbox", { name: /Cải xanh/ })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 2 sản phẩm" }));
  fireEvent.click(dialog.getByRole("checkbox", { name: /Bỏ chọn Cải xanh/ }));
  await waitFor(() => expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeEnabled());
  expect(dialog.getByText("Đã chọn 1 sản phẩm")).toBeVisible();
  expect(mocks.add).toHaveBeenCalledOnce();
});

it("associates a source version conflict with the submitted item outside the current catalog result", async () => {
  mocks.available.mockImplementation((_farm, { search }) => ({
    data: search ? [unlinkedProduct] : [unlinkedProduct, removedPickerProduct],
    meta: { page: 1, page_size: 30, total: search ? 1 : 2 },
  }));
  mocks.add.mockRejectedValueOnce(fail("farm_product_version_conflict", 409, { item_index: 1 }));
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /trang hiện tại/ }));
  const search = dialog.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "RAU-01" } });
  fireEvent.submit(search.closest("form")!);
  const confirm = dialog.getByRole("button", { name: "Thêm sản phẩm" });
  await waitFor(() => expect(confirm).toBeEnabled());
  fireEvent.click(confirm);
  expect(await dialog.findByRole("alert")).toHaveTextContent(/Mở danh sách sản phẩm đã chọn/);
  expect(dialog.queryByText("Cải ngọt")).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 2 sản phẩm" }));
  expect(dialog.getByRole("checkbox", { name: /Cải ngọt/ })).toHaveAccessibleDescription(
    /Phiên bản nguồn cung đã thay đổi/,
  );
  expect(dialog.getByRole("checkbox", { name: /Rau muống/ })).not.toHaveAttribute("aria-invalid");
  expect(confirm).toBeDisabled();
  expect(mocks.add).toHaveBeenCalledOnce();
});

it("retains the immutable linking intent after a missing receipt and retries it explicitly", async () => {
  prepareInventory();
  mocks.available.mockResolvedValue({
    data: [unlinkedProduct, removedPickerProduct],
    meta: { page: 1, page_size: 30, total: 2 },
  });
  mocks.add.mockRejectedValueOnce(fail("request_timeout", 408)).mockResolvedValueOnce({});
  mocks.recoverAdd.mockRejectedValue(fail("create_receipt_not_found", 404));
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /trang hiện tại/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Thêm sản phẩm" }));
  const checkReceipt = await dialog.findByRole("button", { name: "Kiểm tra biên nhận" });
  expect(dialog.getByText("Đã chọn 2 sản phẩm")).toBeVisible();
  expect(dialog.queryByRole("searchbox")).not.toBeInTheDocument();
  expect(dialog.queryByRole("checkbox")).not.toBeInTheDocument();
  fireEvent.click(checkReceipt);
  expect(await dialog.findByText(/Chưa tìm thấy biên nhận/)).toBeVisible();
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeDisabled();
  expect(mocks.recoverAdd).toHaveBeenCalledExactlyOnceWith(farm.id, mocks.add.mock.calls[0][1]);
  expect(mocks.add).toHaveBeenCalledTimes(1);
  expect(mocks.source).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Gửi lại giao dịch này" }));
  await waitFor(() => expect(mocks.add).toHaveBeenCalledTimes(2));
  expect(mocks.add.mock.calls[1][1]).toBe(mocks.add.mock.calls[0][1]);
  const { items } = mocks.add.mock.calls[1][1];
  expect(items).toEqual([
    { product_id: unlinkedProduct.id, expected_source: null },
    { product_id: removedPickerProduct.id, expected_source: { id: "source-2", version: 4 } },
  ]);
  expect(Object.isFrozen(items)).toBe(true);
  expect(Object.isFrozen(items[1])).toBe(true);
  expect(Object.isFrozen(items[1].expected_source)).toBe(true);
});

it("recovers and exactly retries a legacy cached linking intent after the admin route remounts", async () => {
  let client!: QueryClient;
  const rendered = view(
    <CaptureQueryClient
      capture={(value) => {
        client = value;
      }}
    />,
  );
  const payload = Object.freeze({
    idempotency_key: "55555555-5555-4555-8555-555555555555",
    product_ids: Object.freeze([product.id]),
  });
  const failure = { kind: "unknown", cause: fail("request_timeout", 408), itemCodes: {} };
  await client
    .getMutationCache()
    .build(client, {
      mutationKey: farmProductLinkWriteKey(farm.id),
      mutationFn: async () => ({ failure }),
    })
    .execute({
      kind: "submit",
      intent: { kind: "link", payload, products: Object.freeze([Object.freeze(product)]) },
      revision: farmAccess(client).revision,
    });
  mocks.recoverAdd.mockRejectedValueOnce(fail("create_receipt_not_found", 404));
  mocks.add.mockResolvedValueOnce({});
  rendered.change(<FarmProducts farm={farm} />);
  const dialog = within(await screen.findByRole("dialog", { name: "Thêm sản phẩm" }));
  expect(dialog.getByText("Đã chọn 1 sản phẩm")).toBeVisible();
  expect(dialog.queryByRole("checkbox")).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("button", { name: "Kiểm tra biên nhận" }));
  expect(await dialog.findByText(/Chưa tìm thấy biên nhận/)).toBeVisible();
  expect(mocks.recoverAdd.mock.calls[0][1]).toBe(payload);
  expect(mocks.available).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Gửi lại giao dịch này" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mocks.add).toHaveBeenCalledExactlyOnceWith(farm.id, payload);
  expect(mocks.add.mock.calls[0][1]).toBe(payload);
});

it("keeps conflicting selected products visible and requires the administrator to review", async () => {
  prepareInventory();
  mocks.add.mockRejectedValue(fail("farm_product_removed", 409, { product_id: "product-1" }));
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Thêm sản phẩm" }));
  expect(await dialog.findByText(/Nguồn cung của sản phẩm đã thay đổi/)).toBeVisible();
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("button", { name: "Đã chọn 1 sản phẩm" }));
  fireEvent.click(dialog.getByRole("checkbox", { name: /Bỏ chọn Rau muống/ }));
  expect(dialog.getByText("Đã chọn 0 sản phẩm")).toBeVisible();
  expect(mocks.add).toHaveBeenCalledOnce();
});

it("blocks submission after a failed picker refresh and restores trigger focus on cancel", async () => {
  prepareInventory();
  view(<FarmProducts farm={farm} />);
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  mocks.available.mockRejectedValueOnce(fail("network_error", 503));
  fireEvent.click(dialog.getByRole("button", { name: "Làm mới" }));
  expect(await dialog.findByRole("alert")).toBeVisible();
  expect(dialog.getByText("Đã chọn 1 sản phẩm")).toBeVisible();
  expect(dialog.getByRole("button", { name: "Thêm sản phẩm" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Thêm sản phẩm" })).toHaveFocus());
});

it("keeps unresolved linking across route remount and locks farm deletion until the receipt verifies", async () => {
  prepareInventory();
  const pending = deferred<FarmProduct>();
  mocks.add.mockReturnValue(pending.promise);
  mocks.recoverAdd.mockResolvedValue({});
  const scope = (opened: boolean) => (
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider>
          {opened ? <FarmDetail farmId={farm.id} /> : <p>Other route</p>}
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>
  );
  const rendered = render(scope(true));
  const dialog = await openAdd();
  fireEvent.click(dialog.getByRole("checkbox", { name: /Rau muống/ }));
  fireEvent.click(dialog.getByRole("button", { name: "Thêm sản phẩm" }));
  await waitFor(() => expect(mocks.add).toHaveBeenCalledTimes(1));
  rendered.rerender(scope(false));
  await act(async () => pending.reject(fail("request_timeout", 408)));
  rendered.rerender(scope(true));
  const restored = within(await screen.findByRole("dialog", { name: "Thêm sản phẩm" }));
  expect(restored.getByText("Đã chọn 1 sản phẩm")).toBeVisible();
  const deletion = within(await openFarmAction());
  expect(deletion.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  fireEvent.click(deletion.getByRole("button", { name: "Đóng" }));
  expect(mocks.removeFarm).not.toHaveBeenCalled();
  fireEvent.click(await restored.findByRole("button", { name: "Kiểm tra biên nhận" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mocks.recoverAdd).toHaveBeenCalledExactlyOnceWith(farm.id, mocks.add.mock.calls[0][1]);
  expect(mocks.source).not.toHaveBeenCalled();
  expect(mocks.add).toHaveBeenCalledTimes(1);
});

it.each(["removed", "all"])(
  "ignores obsolete %s filters in the list and links products to their stock",
  async (status) => {
    setRoute(`/farms/farm-1?search=Hue&page=2&supply_status=${status}`);
    mocks.linked.mockImplementation((_farm, { supplyStatus, page }) =>
      Promise.resolve(
        linkedResult(supplyStatus === "removed" ? [removedSupply] : [supplying], page),
      ),
    );
    view(<FarmProducts farm={farm} />);
    expect(await screen.findByRole("link", { name: "Rau muống" })).toHaveAttribute(
      "href",
      "/stock/products/product-1?tab=batches&farm=farm-1",
    );
    expect(screen.getByRole("button", { name: "Bộ lọc" })).toBeVisible();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(mocks.linked).toHaveBeenCalledExactlyOnceWith(
      farm.id,
      { page: 1, search: "", supplyStatus: "supplying" },
      expect.any(AbortSignal),
    );
    expect(mocks.source).not.toHaveBeenCalled();
    expect(mocks.batches).not.toHaveBeenCalled();
  },
);

it("selects only the current page and shows stock links, sellable stock and lifecycle status", async () => {
  const second = {
    ...linkedProduct,
    id: "link-2",
    product_id: "product-2",
    sku: "RAU-02",
    name_vi: "Cải ngọt",
    product_status: "discontinued" as const,
    available_quantity: 0,
    sellable_quantity: 0,
  };
  const next = {
    ...linkedProduct,
    id: "link-3",
    product_id: "product-3",
    sku: "RAU-03",
    name_vi: "Cải bẹ",
  };
  mocks.linked.mockImplementation(async (_id, { page }) =>
    linkedResult(page === 1 ? [linkedProduct, second] : [next], page, 21),
  );
  view(<FarmProducts farm={farm} />);
  const headers = await screen.findAllByRole("columnheader");
  expect(headers.map((header) => header.textContent)).toEqual([
    "",
    "Sản phẩm",
    "Đơn vị bán",
    "Có thể bán",
    "Tùy chọn khác",
  ]);
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm" })).toBeDisabled();
  const all = within(headers[0]).getByRole("checkbox", {
    name: "Chọn tất cả sản phẩm trên trang hiện tại",
  });
  const first = screen.getByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" });
  expect(all).not.toBeChecked();
  fireEvent.click(first);
  expect(all).toBePartiallyChecked();
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" })).toBeEnabled();
  fireEvent.click(all);
  expect(all).toBeChecked();
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm (2)" })).toBeEnabled();
  const row = within(screen.getByRole("row", { name: /Cải ngọt/ }));
  expect(row.getByRole("cell", { name: "0" })).toBeVisible();
  expect(row.getByText("Ngừng bán")).toBeVisible();
  expect(row.getByRole("link")).toHaveAttribute(
    "href",
    "/stock/products/product-2?tab=batches&farm=farm-1",
  );
  expect(screen.queryByText("Đã chọn 2 sản phẩm")).not.toBeInTheDocument();
  fireEvent.click(row.getByRole("checkbox"));
  expect(all).toBePartiallyChecked();
  expect(mocks.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Sau" }));
  expect(await screen.findByRole("checkbox", { name: "Chọn Cải bẹ (RAU-03)" })).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Trước" }));
  expect(
    await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }),
  ).not.toBeChecked();
});

it("invalidates a selected source when its version changes during a refresh", async () => {
  mocks.linked.mockResolvedValueOnce(linkedResult([linkedProduct]));
  view(<FarmProducts farm={farm} />, "en");
  const row = await screen.findByRole("checkbox", { name: "Select Water spinach (RAU-01)" });
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "",
    "Product",
    "Selling unit",
    "For sale",
    "More actions",
  ]);
  expect(screen.getByRole("button", { name: "Add products" })).toBeEnabled();
  fireEvent.click(row);
  mocks.linked.mockResolvedValueOnce(linkedResult([{ ...linkedProduct, version: 3 }]));
  fireEvent.click(screen.getByRole("button", { name: "Refresh supply list" }));
  await waitFor(() => expect(row).not.toBeChecked());
  expect(screen.getByRole("button", { name: "Remove products" })).toBeDisabled();
  fireEvent.click(row);
  expect(screen.getByRole("button", { name: "Remove products (1)" })).toBeEnabled();
});

it("resets selection on applied search and on a Farm change even if the same product is present", async () => {
  const otherFarm = { ...farm, id: "farm-2" };
  mocks.linked.mockImplementation(async (farmId) =>
    linkedResult([{ ...linkedProduct, farm_id: farmId }]),
  );
  const rendered = view(<FarmProducts farm={farm} />);
  const checkbox = () => screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" });
  fireEvent.click(await checkbox());
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "RAU-01" } });
  expect(await checkbox()).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm" }));
  expect(await checkbox()).not.toBeChecked();
  fireEvent.click(await checkbox());
  rendered.change(<FarmProducts farm={otherFarm} />);
  expect(await checkbox()).not.toBeChecked();
  rendered.change(<FarmProducts farm={farm} />);
  expect(await checkbox()).not.toBeChecked();
});

async function openRowAction(name: string, action: string) {
  fireEvent.click(await screen.findByRole("button", { name: `Thao tác khác cho ${name}` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
}

it("removes one product from its row menu through the removal review", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  view(<FarmProducts farm={farm} />);
  await openRowAction("Rau muống", "Gỡ sản phẩm");
  const dialog = within(screen.getByRole("dialog", { name: "Gỡ sản phẩm" }));
  expect(dialog.getByText("RAU-01")).toBeVisible();
  expect(dialog.getByText("Đã chọn 1 sản phẩm")).toBeVisible();
  expect(mocks.source).not.toHaveBeenCalled();
});

it("shows sellable stock and deletes a mistaken product from the row menu, or says why it stays", async () => {
  mocks.linked.mockResolvedValue(linkedResult([{ ...linkedProduct, sellable_quantity: 6 }]));
  const history = { ...supplyingDeleteReason, code: "stock_history" as const };
  mocks.source.mockResolvedValueOnce({
    ...supplying,
    capabilities: {
      ...supplying.capabilities,
      can_delete: false,
      blockers: {
        ...supplying.capabilities.blockers,
        delete: { code: "farm_product_in_use", context: { reasons: [history] } },
      },
    },
  });
  view(<FarmProducts farm={farm} />);
  expect(await screen.findByRole("cell", { name: "6" })).toBeVisible();

  await openRowAction("Rau muống", "Xóa sản phẩm khỏi trang trại");
  let dialog = within(screen.getByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }));
  expect(await dialog.findByText(/Hãy gỡ sản phẩm thay vì xóa/)).toBeVisible();
  expect(dialog.getByRole("link", { name: "Rau muống" })).toHaveAttribute(
    "href",
    `/stock/products/${history.id}?tab=batches&farm=farm-1`,
  );
  expect(dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  mocks.source.mockResolvedValue({
    ...supplying,
    capabilities: { ...supplying.capabilities, can_delete: true },
  });
  mocks.deleteSource.mockResolvedValue(undefined);
  await openRowAction("Rau muống", "Xóa sản phẩm khỏi trang trại");
  dialog = within(screen.getByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }));
  const confirm = dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" });
  await waitFor(() => expect(confirm).toBeEnabled());
  expect(dialog.getByText(/Xóa hẳn Rau muống/)).toBeVisible();
  fireEvent.click(confirm);
  expect(await screen.findByText("Đã xóa sản phẩm khỏi trang trại.")).toBeVisible();
  expect(mocks.deleteSource).toHaveBeenCalledExactlyOnceWith(
    "farm-1",
    "product-1",
    expect.objectContaining({ id: "link-1", version: 2 }),
  );
  await waitFor(() => expect(mocks.linked).toHaveBeenCalledTimes(2));
});

it("cancels bulk removal with the original selection and restores focus", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  view(<FarmProducts farm={farm} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }));
  const trigger = screen.getByRole("button", { name: "Gỡ sản phẩm (1)" });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = within(screen.getByRole("dialog", { name: "Gỡ sản phẩm" }));
  expect(dialog.getByText("RAU-01")).toBeVisible();
  expect(dialog.getByText("Rau muống")).toBeVisible();
  expect(dialog.getByText("Đã chọn 1 sản phẩm")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toBeEnabled();
  expect(mocks.linked).toHaveBeenCalledTimes(1);
  expect(mocks.bulkRemove).not.toHaveBeenCalled();
});

it("confirms the selected source versions once and reconciles a now-empty last page", async () => {
  setRoute("/farms/farm-1?supply_search=rau&supply_page=2");
  const first = {
    ...linkedProduct,
    id: "link-2",
    product_id: "product-2",
    version: 5,
    sku: "RAU-02",
    name_vi: "Cải ngọt",
  };
  const pending = deferred<{ removed_count: number }>();
  mocks.bulkRemove.mockReturnValue(pending.promise);
  mocks.linked.mockResolvedValueOnce(linkedResult([first], 2, 21));
  view(<FarmProducts farm={farm} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn Cải ngọt (RAU-02)" }));
  fireEvent.click(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" }));
  const dialog = within(screen.getByRole("dialog", { name: "Gỡ sản phẩm" }));
  const submit = dialog.getByRole("button", { name: "Gỡ sản phẩm" });
  act(() => {
    fireEvent.click(submit);
    fireEvent.click(submit);
  });
  await waitFor(() =>
    expect(mocks.bulkRemove).toHaveBeenCalledExactlyOnceWith(farm.id, {
      idempotency_key: expect.any(String),
      items: [{ product_id: "product-2", expected_link_id: "link-2", expected_version: 5 }],
    }),
  );
  expect(dialog.getByRole("button", { name: "Hủy" })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(screen.getByRole("button", { name: "Thêm sản phẩm", hidden: true })).toBeDisabled();
  mocks.linked
    .mockResolvedValueOnce(linkedResult([], 2, 20))
    .mockResolvedValue(linkedResult([linkedProduct], 1, 20));
  await act(async () => pending.resolve({ removed_count: 1 }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(await screen.findByText("Đã gỡ 1 sản phẩm khỏi trang trại.")).toBeVisible();
  expect(
    await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }),
  ).not.toBeChecked();
  expect(mocks.replace).toHaveBeenCalledExactlyOnceWith("/farms/farm-1?supply_search=rau", {
    scroll: false,
  });
});

it.each(["during", "after"] as const)(
  "shows one removal success toast when remounting %s confirmation",
  async (remount) => {
    const pending = deferred<{ removed_count: number }>();
    const success = "Đã gỡ 1 sản phẩm khỏi trang trại.";
    const page = <FarmProducts farm={farm} />;
    mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
    mocks.bulkRemove.mockReturnValueOnce(pending.promise);
    const rendered = view(page);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }));
    fireEvent.click(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Gỡ sản phẩm" }),
    );
    await waitFor(() => expect(mocks.bulkRemove).toHaveBeenCalledTimes(1));
    rendered.close();

    if (remount === "during") {
      rendered.change(page);
      expect(await screen.findByRole("button", { name: "Đang gỡ sản phẩm…" })).toBeDisabled();
    }
    mocks.linked.mockResolvedValue(linkedResult([]));
    await act(async () => pending.resolve({ removed_count: 1 }));
    if (remount === "after") {
      expect(screen.queryByText(success)).not.toBeInTheDocument();
      rendered.change(page);
    }

    await screen.findByText(success);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    rendered.change(<FarmProducts farm={farm} />);
    expect(screen.getAllByText(success)).toHaveLength(1);
    rendered.close();
    rendered.change(page);
    expect(screen.getAllByText(success)).toHaveLength(1);
    expect(mocks.bulkRemove).toHaveBeenCalledTimes(1);
  },
);

it("keeps a missed removal receipt across remount and explicitly resends the immutable intent", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  mocks.bulkRemove
    .mockRejectedValueOnce(fail("request_timeout", 408))
    .mockResolvedValueOnce({ removed_count: 1 });
  mocks.recoverBulkRemove.mockRejectedValueOnce(fail("create_receipt_not_found", 404));
  const rendered = view(<FarmProducts farm={farm} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }));
  fireEvent.click(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Gỡ sản phẩm" }));
  await screen.findByRole("button", { name: "Kiểm tra biên nhận" });
  rendered.close();
  rendered.change(<FarmProducts farm={farm} />);
  const dialog = within(await screen.findByRole("dialog", { name: "Gỡ sản phẩm" }));
  expect(dialog.getByText("Rau muống")).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Kiểm tra biên nhận" }));
  expect(await dialog.findByText(/Chưa tìm thấy biên nhận/)).toBeVisible();
  expect(mocks.bulkRemove).toHaveBeenCalledTimes(1);
  fireEvent.click(dialog.getByRole("button", { name: "Gửi lại giao dịch này" }));
  expect(await screen.findByText("Đã gỡ 1 sản phẩm khỏi trang trại.")).toBeVisible();
  expect(mocks.bulkRemove).toHaveBeenCalledTimes(2);
  expect(mocks.bulkRemove.mock.calls[1][1]).toBe(mocks.bulkRemove.mock.calls[0][1]);
  expect(mocks.recoverBulkRemove.mock.calls[0][1]).toBe(mocks.bulkRemove.mock.calls[0][1]);
  expect(await screen.findByRole("link", { name: "Rau muống" })).toBeVisible();
});

it("shows the rejected item and validated allocation reference for an atomic rejection", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  mocks.bulkRemove.mockRejectedValueOnce(
    fail("farm_product_has_open_allocations", 409, {
      item_index: 0,
      product_id: "product-1",
      orders: [{ id: "33333333-3333-4333-8333-333333333333", reference_code: "NFV-000123" }],
      has_more: false,
      internal_detail: "raw backend detail",
    }),
  );
  view(<FarmProducts farm={farm} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }));
  fireEvent.click(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Gỡ sản phẩm" }));
  expect(await dialog.findByText("Không có sản phẩm nào bị gỡ.")).toBeVisible();
  expect(dialog.getByText(/Rau muống.*RAU-01/)).toBeVisible();
  expect(dialog.getByText(/phân bổ cho đơn hàng chưa hoàn tất/)).toBeVisible();
  expect(dialog.getByRole("link", { name: "NFV-000123" })).toHaveAttribute(
    "href",
    "/store-orders/33333333-3333-4333-8333-333333333333",
  );
  expect(dialog.queryByText(/raw backend detail/)).not.toBeInTheDocument();
  expect(dialog.queryByRole("button", { name: "Gỡ sản phẩm" })).not.toBeInTheDocument();
  expect(mocks.bulkRemove).toHaveBeenCalledTimes(1);
});

it("requires renewed selection after the server reports a newer source version", async () => {
  mocks.linked.mockResolvedValueOnce(linkedResult([linkedProduct]));
  mocks.bulkRemove.mockRejectedValueOnce(
    fail("farm_product_version_conflict", 409, { item_index: 0, product_id: "product-1" }),
  );
  view(<FarmProducts farm={farm} />);
  const checkbox = await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" });
  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" }));
  const dialog = within(screen.getByRole("dialog"));
  mocks.linked.mockResolvedValue(linkedResult([{ ...linkedProduct, version: 3 }]));
  fireEvent.click(dialog.getByRole("button", { name: "Gỡ sản phẩm" }));
  expect(await dialog.findByText(/Xem dữ liệu mới và chọn lại sản phẩm/)).toBeVisible();
  expect(dialog.queryByRole("button", { name: "Gỡ sản phẩm" })).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole("button", { name: "Đóng và xem lại" }));
  await waitFor(() => expect(checkbox).toBeEnabled());
  expect(checkbox).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm" })).toBeDisabled();
  expect(mocks.linked).toHaveBeenCalledTimes(2);
  expect(mocks.bulkRemove).toHaveBeenCalledTimes(1);
  fireEvent.click(checkbox);
  expect(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" })).toBeEnabled();
});

it("uses server-provided supply shortfall quantities for the matched product", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  mocks.bulkRemove.mockRejectedValueOnce(
    fail("farm_product_supply_shortfall", 409, {
      item_index: 0,
      product_id: "product-1",
      required_units: 17,
      remaining_units: 6,
      shortfall_units: 11,
    }),
  );
  view(<FarmProducts farm={farm} />, "en");
  fireEvent.click(await screen.findByRole("checkbox", { name: "Select Water spinach (RAU-01)" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove products (1)" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Remove products" }));
  expect(await dialog.findByText("No products were removed.")).toBeVisible();
  expect(dialog.getByText(/Water spinach.*RAU-01/)).toBeVisible();
  expect(dialog.getByText(/holding 17 units.*cover 6 units.*Add 11 units/)).toBeVisible();
});

it("shows Core's weight shortfall in localized kilograms when removing products", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  mocks.bulkRemove.mockRejectedValueOnce(
    fail("farm_product_supply_shortfall", 409, {
      item_index: 0,
      product_id: "product-1",
      required_units: 1750,
      remaining_units: 1250,
      shortfall_units: 500,
      sale_mode: "weight",
    }),
  );
  view(<FarmProducts farm={farm} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }));
  fireEvent.click(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Gỡ sản phẩm" }));
  expect(
    await dialog.findByText(/đang giữ 1,75 kg.*đáp ứng 1,25 kg.*Cần thêm 0,5 kg/),
  ).toBeVisible();
});

it("uses the shortfall fallback when Core sends an invalid sale mode", async () => {
  mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
  mocks.bulkRemove.mockRejectedValueOnce(
    fail("farm_product_supply_shortfall", 409, {
      item_index: 0,
      product_id: "product-1",
      required_units: 1750,
      remaining_units: 1250,
      shortfall_units: 500,
      sale_mode: "grams",
    }),
  );
  view(<FarmProducts farm={farm} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }));
  fireEvent.click(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Gỡ sản phẩm" }));
  expect(
    await dialog.findByText("Các trang trại còn lại chưa đủ nguồn cung để gỡ sản phẩm này."),
  ).toBeVisible();
});

it.each(["post", "receipt"])(
  "retires selected Farm product data when the removal %s loses access",
  async (request) => {
    mocks.linked.mockResolvedValue(linkedResult([linkedProduct]));
    mocks.bulkRemove.mockRejectedValueOnce(
      request === "post" ? fail("forbidden", 403) : fail("request_timeout", 408),
    );
    mocks.recoverBulkRemove.mockRejectedValueOnce(fail("session_expired", 401));
    const onAccessLost = vi.fn();
    view(<FarmProducts farm={farm} onAccessLost={onAccessLost} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Chọn Rau muống (RAU-01)" }));
    fireEvent.click(screen.getByRole("button", { name: "Gỡ sản phẩm (1)" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Gỡ sản phẩm" }),
    );
    if (request === "receipt")
      fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra biên nhận" }));
    await waitFor(() => expect(onAccessLost).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByText("Rau muống")).not.toBeInTheDocument();
    expect(screen.queryByText(/Đã gỡ 1 sản phẩm/)).not.toBeInTheDocument();
  },
);

it("lists every supply's batches together and protects old ones", async () => {
  prepareInventory();
  const former = {
    ...liveBatch,
    id: "batch-old",
    is_historical: true,
    status: "cancelled",
    available_quantity: 0,
  } as const;
  const current = { ...liveBatch, id: "batch-new", supply_generation: 2 };
  mocks.source.mockResolvedValue({ ...supplying, supply_generation: 2, version: 4 });
  mocks.batches.mockImplementation((_farm, _product, { scope }) =>
    Promise.resolve(linkedResult(scope === "all" ? [former, current] : [])),
  );
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
  // Core closes an earlier supply's batches, so they read as cancelled.
  expect(await screen.findByText("Đã hủy")).toBeVisible();
  expect(screen.getByText("Đang bán")).toBeVisible();
  // Only the current supply's batch can be changed; there is no batch filter.
  expect(screen.getAllByRole("button", { name: batchMenuName })).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /^Bộ lọc/u })).not.toBeInTheDocument();
  expect(mocks.batches.mock.calls.map((call) => call[2])).toEqual([
    { scope: "all", period: batchPeriod, page: 1 },
  ]);
});

it("settles an uncertain edit that moved the batch out of the shown period by reading it by id", async () => {
  const changedDashboard = observeDashboardChanges();
  prepareInventory();
  // Core saved the edit: the batch now sells in another month, outside this page.
  const moved: FarmStockBatch = {
    ...liveBatch,
    quantity_units: 8,
    remaining_quantity: 8,
    version: 2,
  };
  let changed = false;
  mocks.batches.mockImplementation(() => Promise.resolve(linkedResult(changed ? [] : [liveBatch])));
  mocks.getBatch.mockImplementation(async () => (changed ? moved : liveBatch));
  mocks.updateBatch.mockImplementation(async () => {
    changed = true;
    throw fail("request_timeout", 408);
  });

  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
  await openBatchAction("Sửa đợt cung cấp");
  const dialog = within(screen.getByRole("dialog", { name: "Sửa đợt cung cấp" }));
  fireEvent.change(dialog.getByLabelText("Số lượng đơn vị bán"), { target: { value: "8" } });
  fireEvent.click(dialog.getByRole("button", { name: "Lưu thay đổi" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  expect(await dialog.findByText(/Dữ liệu hiện tại khớp/)).toBeVisible();
  expect(mocks.getBatch).toHaveBeenLastCalledWith(
    farm.id,
    "product-1",
    liveBatch.id,
    expect.anything(),
  );
  fireEvent.click(dialog.getByRole("button", { name: "Đóng và xem lại" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expectBatchActionsUnlocked();
  expect(mocks.updateBatch).toHaveBeenCalledTimes(1);
  expect(changedDashboard).toHaveBeenCalledTimes(1);
});

it("unlocks an uncertain cancel that Core did not apply", async () => {
  prepareInventory();
  // The request never ran: Core still has the batch at the version the dialog sent.
  mocks.getBatch.mockResolvedValue(liveBatch);
  mocks.cancelBatch.mockRejectedValueOnce(fail("request_timeout", 408));

  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
  await openBatchAction("Hủy đợt cung cấp");
  const dialog = within(screen.getByRole("dialog", { name: "Hủy đợt cung cấp" }));
  fireEvent.click(dialog.getByRole("button", { name: "Hủy đợt cung cấp" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  expect(await dialog.findByText(/Thao tác chưa được ghi/)).toBeVisible();
  expect(mocks.cancelBatch).toHaveBeenCalledTimes(1);
});

it("does not unlock a batch that turned historical when its source was removed mid-check", async () => {
  prepareInventory();
  // Read after the source: another Admin removed it in between, so the batch is
  // historical at the same batch version, and its source is newer than the one read.
  mocks.getBatch.mockResolvedValue({
    ...liveBatch,
    is_historical: true,
    source_version: supplying.version + 1,
  });
  mocks.cancelBatch.mockRejectedValueOnce(fail("request_timeout", 408));

  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
  await openBatchAction("Hủy đợt cung cấp");
  const dialog = within(screen.getByRole("dialog", { name: "Hủy đợt cung cấp" }));
  fireEvent.click(dialog.getByRole("button", { name: "Hủy đợt cung cấp" }));
  const reads = mocks.batches.mock.calls.length;
  fireEvent.click(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  expect(await dialog.findByText(/Dữ liệu đã thay đổi/)).toBeVisible();
  expect(dialog.queryByText(/Thao tác chưa được ghi/)).not.toBeInTheDocument();
  // The table reloads instead of keeping the batch on sale.
  await waitFor(() => expect(mocks.batches.mock.calls.length).toBeGreaterThan(reads));
});

it("rereads the source after a mid-check removal so the batch list is not rejected", async () => {
  prepareInventory();
  const historical = { ...liveBatch, is_historical: true, source_version: removedSupply.version };
  let removed = false;
  // Like the real parser: a historical batch fails against a source still supplying.
  mocks.batches.mockImplementation(
    async (
      _farm: string,
      _product: string,
      _filter: unknown,
      { source }: { source: FarmProductDetail },
    ) => {
      if (!removed) return linkedResult([liveBatch]);
      if (source.supply_status !== "removed") throw fail("invalid_response", 502);
      return linkedResult([historical]);
    },
  );
  mocks.cancelBatch.mockImplementationOnce(async () => {
    removed = true;
    mocks.source.mockResolvedValue(removedSupply);
    throw fail("request_timeout", 408);
  });
  // The check reads the source just before the removal lands.
  mocks.source.mockResolvedValueOnce(supplying).mockResolvedValueOnce(supplying);
  mocks.getBatch.mockResolvedValue(historical);

  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
  await openBatchAction("Hủy đợt cung cấp");
  const dialog = within(screen.getByRole("dialog", { name: "Hủy đợt cung cấp" }));
  fireEvent.click(dialog.getByRole("button", { name: "Hủy đợt cung cấp" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  expect(await dialog.findByText(/Dữ liệu đã thay đổi/)).toBeVisible();
  // The table settles on the removed source's batches instead of a load error.
  await waitFor(() =>
    expect(mocks.batches).toHaveBeenLastCalledWith(
      farm.id,
      "product-1",
      expect.anything(),
      expect.objectContaining({ source: expect.objectContaining({ supply_status: "removed" }) }),
    ),
  );
});

it("rereads the source on Retry when the batch list fails against an outdated one", async () => {
  prepareInventory();
  let client!: QueryClient;
  let removed = false;
  mocks.batches.mockImplementation(
    async (
      _farm: string,
      _product: string,
      _filter: unknown,
      { source }: { source: FarmProductDetail },
    ) => {
      if (!removed) return linkedResult([liveBatch]);
      if (source.supply_status !== "removed") throw fail("invalid_response", 502);
      return linkedResult([{ ...liveBatch, is_historical: true, source_version: 3 }]);
    },
  );
  view(
    <>
      <CaptureQueryClient
        capture={(value) => {
          client = value;
        }}
      />
      <StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />
    </>,
  );
  await screen.findByRole("button", { name: batchMenuName });
  // Another Admin removed the source; only the batch list is read again.
  removed = true;
  mocks.source.mockResolvedValue(removedSupply);
  await act(() => client.invalidateQueries({ queryKey: [...farmSupplyKey(farm.id), "batches"] }));
  fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
  await waitFor(() =>
    expect(mocks.batches).toHaveBeenLastCalledWith(
      farm.id,
      "product-1",
      expect.anything(),
      expect.objectContaining({ source: expect.objectContaining({ supply_status: "removed" }) }),
    ),
  );
});

it("retains uncertain batch intent across routes and treats older snapshots as inconclusive until a new generation is verified", async () => {
  prepareInventory();
  const pending = deferred<FarmStockBatch>();
  mocks.cancelBatch.mockReturnValue(pending.promise);
  const route = (opened: boolean) => (
    <AdminI18nProvider initialLocale="vi">
      <ToastProvider>
        <AdminQueryProvider>
          {opened ? (
            <StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />
          ) : (
            <p>Other route</p>
          )}
        </AdminQueryProvider>
      </ToastProvider>
    </AdminI18nProvider>
  );
  const rendered = render(route(true));
  await openBatchAction("Hủy đợt cung cấp");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Hủy đợt cung cấp" }),
  );
  await waitFor(() => expect(mocks.cancelBatch).toHaveBeenCalledTimes(1));
  rendered.rerender(route(false));
  await act(async () => pending.reject(fail("request_timeout", 408)));
  rendered.rerender(route(true));

  await waitFor(() => expect(mocks.batches).toHaveBeenCalledTimes(2));
  mocks.getBatch.mockRejectedValueOnce(fail("network_error", 503));
  fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  expect(await screen.findByText(/Chưa đủ dữ liệu/)).toBeVisible();
  expectBatchActionsLocked();
  // A read older than the version the request sent proves nothing either way.
  mocks.getBatch.mockResolvedValueOnce({ ...liveBatch, version: 0 });
  fireEvent.click(screen.getByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  await waitFor(() => expect(mocks.getBatch).toHaveBeenCalledTimes(2));
  expect(await screen.findByText(/Chưa đủ dữ liệu/)).toBeVisible();
  expectBatchActionsLocked();

  mocks.source.mockResolvedValueOnce({ ...supplying, version: 4, supply_generation: 2 });
  mocks.batches.mockResolvedValue(linkedResult([]));
  fireEvent.click(screen.getByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  expect(await screen.findByText(/Dữ liệu đã thay đổi/)).toBeVisible();
  expectBatchActionsLocked();
  fireEvent.click(screen.getByRole("button", { name: "Đóng và xem lại" }));
  expect(screen.queryByText(/Dữ liệu đã thay đổi/)).not.toBeInTheDocument();
  expect(mocks.cancelBatch).toHaveBeenCalledTimes(1);
});

it("puts link controls first in Information and retains recovery across tabs", async () => {
  mocks.farmerLink
    .mockReset()
    .mockResolvedValueOnce({ farm_id: "farm-1", url: `/farmer#token=${"A".repeat(43)}` })
    .mockRejectedValueOnce(new Error("request_timeout"))
    .mockResolvedValue({ farm_id: "farm-1", url: `/farmer#token=${"A".repeat(43)}` });
  view(<FarmDetail farmId="farm-1" />);
  const products = await screen.findByRole("tab", { name: "Sản phẩm cung cấp" });
  const information = screen.getByRole("tab", { name: "Thông tin" });
  expect(screen.queryByRole("heading", { name: "URL nhập sản phẩm" })).not.toBeInTheDocument();
  fireEvent.click(information);
  const infoPanel = screen.getByRole("tabpanel", { name: "Thông tin" });
  const heading = within(infoPanel).getByRole("heading", { name: "URL nhập sản phẩm" });
  const url = await within(infoPanel).findByRole("textbox", { name: "URL nhập sản phẩm" });
  const save = within(infoPanel).getByRole("button", { name: "Lưu thay đổi" });
  expect(heading.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const linkGroup = within(infoPanel).getByRole("region", { name: "URL nhập sản phẩm" });
  expect(linkGroup.parentElement?.firstElementChild).toBe(linkGroup);
  expect(url.closest("form")).toBeNull();
  fireEvent.click(within(infoPanel).getByRole("button", { name: "Đổi link" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Đổi link" }));
  expect(
    await within(infoPanel).findByRole("button", { name: "Kiểm tra link hiện tại" }),
  ).toBeVisible();
  fireEvent.click(products);
  expect(screen.queryByRole("heading", { name: "URL nhập sản phẩm" })).not.toBeInTheDocument();
  const deleteDialog = within(await openFarmAction());
  expect(deleteDialog.getByText(/kiểm tra URL nhập sản phẩm trong tab Thông tin/u)).toBeVisible();
  expect(deleteDialog.queryByRole("button", { name: "Xóa" })).not.toBeInTheDocument();
  fireEvent.click(deleteDialog.getByRole("button", { name: "Đóng" }));
  fireEvent.click(information);
  expect(await screen.findByRole("button", { name: "Kiểm tra link hiện tại" })).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "URL nhập sản phẩm" })).not.toBeInTheDocument();
  expect(mocks.farmerLink.mock.calls.filter(([, action]) => action === "rotate")).toHaveLength(1);
});

it("records a batch loss with a reason and shows Core's remaining limit", async () => {
  prepareInventory();
  const batch = { ...liveBatch, written_off_quantity: 2, remaining_quantity: 8 };
  mocks.batches.mockResolvedValue({ data: [batch], meta: { page: 1, page_size: 20, total: 1 } });
  mocks.source.mockResolvedValue({ ...supplying, written_off_quantity: 2 });
  mocks.writeOff
    .mockRejectedValueOnce(
      Object.assign(new Error("write_off_exceeds_remaining"), {
        status: 409,
        payload: {
          errors: [{ code: "write_off_exceeds_remaining", context: { remaining_quantity: 5 } }],
        },
      }),
    )
    .mockResolvedValueOnce({ writeOff: {}, batch: { ...batch, version: 2 } });
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);

  fireEvent.click(await screen.findByRole("button", { name: batchMenuName }));
  const items = await screen.findAllByRole("menuitem");
  // One menu holds every batch action, the loss first.
  expect(items.map((item) => item.textContent)).toEqual([
    "Ghi hao hụt",
    "Sửa đợt cung cấp",
    "Hủy đợt cung cấp",
  ]);
  fireEvent.click(items[0]);
  const dialog = within(await screen.findByRole("dialog", { name: /Ghi hao hụt cho lô/ }));
  const submit = dialog.getByRole("button", { name: "Ghi hao hụt" });
  fireEvent.click(submit);
  expect(await dialog.findAllByText("Thông tin này là bắt buộc.")).toHaveLength(2);

  fireEvent.change(dialog.getByLabelText(/Số lượng hao hụt/), { target: { value: "9" } });
  fireEvent.change(dialog.getByLabelText(/Lý do/), { target: { value: "  Dập  " } });
  fireEvent.click(submit);
  expect(await dialog.findByText(/Vượt quá phần còn lại của lô/)).toBeVisible();
  expect(mocks.writeOff).not.toHaveBeenCalled();

  fireEvent.change(dialog.getByLabelText(/Số lượng hao hụt/), { target: { value: "6" } });
  fireEvent.click(submit);
  expect(await dialog.findByText("Vượt quá phần còn lại của lô (5).")).toBeVisible();
  const first = mocks.writeOff.mock.calls[0];
  expect(first.slice(0, 2)).toEqual(["farm-1", "product-1"]);
  expect(first[2]).toMatchObject({ id: "batch-1", version: 1 });
  expect(first[3]).toEqual({
    kind: "damaged",
    quantity: 6,
    reason: "Dập",
    idempotency_key: expect.stringMatching(/^[0-9a-f-]{36}$/),
  });

  fireEvent.change(dialog.getByLabelText(/Số lượng hao hụt/), { target: { value: "5" } });
  fireEvent.click(submit);
  expect(await screen.findByText("Đã ghi hao hụt.")).toBeVisible();
  // A corrected resubmit from the same dialog keeps its key; Core wrote nothing for the rejection.
  expect(mocks.writeOff.mock.calls[1][3]).toEqual({
    ...first[3],
    quantity: 5,
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("hides the loss action until Core reports write-off totals", async () => {
  prepareInventory();
  view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
  fireEvent.click(await screen.findByRole("button", { name: batchMenuName }));
  expect(await screen.findByRole("menuitem", { name: "Sửa đợt cung cấp" })).toBeVisible();
  expect(screen.queryByRole("menuitem", { name: "Ghi hao hụt" })).not.toBeInTheDocument();
});

describe("recovering stock writes", () => {
  const deletable = {
    ...supplying,
    capabilities: { ...supplying.capabilities, can_delete: true },
  };

  function SourceDeletion() {
    const [open, setOpen] = useState(true);
    return open ? (
      <FarmSourceDeleteDialog
        farmId={farm.id}
        productId="product-1"
        name="Rau muống"
        onClose={() => setOpen(false)}
      />
    ) : (
      <button type="button" onClick={() => setOpen(true)}>
        Mở lại
      </button>
    );
  }

  it("asks again before deleting a source that received a batch after the dialog opened", async () => {
    let client!: QueryClient;
    mocks.source.mockResolvedValue(deletable);
    mocks.deleteSource.mockResolvedValue(undefined);
    view(
      <>
        <CaptureQueryClient
          capture={(value) => {
            client = value;
          }}
        />
        <SourceDeletion />
      </>,
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }),
    );
    const confirm = dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" });
    await waitFor(() => expect(confirm).toBeEnabled());
    // A refetch brings a batch received meanwhile: the link version moved on.
    const restocked = { ...deletable, version: deletable.version + 1 };
    act(() => client.setQueryData(farmSourceQuery(farm.id, "product-1").queryKey, restocked));
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    expect(await dialog.findByText(/Nguồn cung đã thay đổi từ lúc mở/)).toBeVisible();
    expect(mocks.deleteSource).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(mocks.deleteSource).toHaveBeenCalledExactlyOnceWith(
        "farm-1",
        "product-1",
        expect.objectContaining({ version: restocked.version }),
      ),
    );
  });

  it("releases a source deletion that timed out when Core still has the source unchanged", async () => {
    mocks.source.mockResolvedValue(deletable);
    mocks.deleteSource.mockRejectedValueOnce(fail("request_timeout", 408));
    view(<SourceDeletion />);
    let dialog = within(
      await screen.findByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }),
    );
    const confirm = dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    fireEvent.click(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
    expect(await dialog.findByText(/Thao tác chưa được ghi/)).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "Đóng và xem lại" }));

    // Reopened, the deletion is no longer held by the earlier attempt.
    fireEvent.click(await screen.findByRole("button", { name: "Mở lại" }));
    dialog = within(await screen.findByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }));
    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" })).toBeEnabled(),
    );
    expect(dialog.queryByText(/Chưa thể xác nhận/)).not.toBeInTheDocument();
  });

  it.each([
    ["deleted", null, "Dữ liệu hiện tại khớp"],
    // Another Admin moved it to new days: it was not deleted, whatever page it is on.
    [
      "moved",
      { start_date: "2026-11-05", end_date: "2026-11-10", version: 2 },
      "Dữ liệu đã thay đổi",
    ],
  ] as const)(
    "settles a timed-out batch deletion by reading the batch itself (%s)",
    async (_case, moved, message) => {
      const changedDashboard = observeDashboardChanges();
      prepareInventory();
      mocks.batches.mockResolvedValue(linkedResult([{ ...liveBatch, deletable: true }]));
      mocks.deleteBatch.mockImplementation(async () => {
        mocks.source.mockResolvedValue({ ...supplying, version: supplying.version + 1 });
        throw fail("request_timeout", 408);
      });
      mocks.getBatch.mockImplementation(async () => {
        if (!moved) throw fail("not_found", 404);
        return { ...liveBatch, ...moved };
      });
      view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
      await openBatchAction("Xóa đợt cung cấp");
      const dialog = within(screen.getByRole("dialog", { name: "Xóa đợt cung cấp" }));
      fireEvent.click(dialog.getByRole("button", { name: "Xóa đợt cung cấp" }));
      fireEvent.click(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
      expect(await dialog.findByText(new RegExp(message))).toBeVisible();
      expect(mocks.getBatch).toHaveBeenCalledWith(
        "farm-1",
        "product-1",
        "batch-1",
        expect.objectContaining({ id: supplying.id }),
      );
      expect(changedDashboard).toHaveBeenCalledTimes(moved ? 0 : 1);
    },
  );

  it("does not report a timed-out batch deletion as done while the source is unchanged", async () => {
    prepareInventory();
    mocks.batches.mockResolvedValue(linkedResult([{ ...liveBatch, deletable: true }]));
    mocks.deleteBatch.mockRejectedValueOnce(fail("request_timeout", 408));
    view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
    await openBatchAction("Xóa đợt cung cấp");
    const dialog = within(screen.getByRole("dialog", { name: "Xóa đợt cung cấp" }));
    fireEvent.click(dialog.getByRole("button", { name: "Xóa đợt cung cấp" }));
    fireEvent.click(await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
    expect(await dialog.findByText(/Thao tác chưa được ghi/)).toBeVisible();
    expect(dialog.queryByText(/Dữ liệu hiện tại khớp/)).not.toBeInTheDocument();
  });

  async function startWriteOff() {
    const dialog = within(await screen.findByRole("dialog", { name: /Ghi hao hụt cho lô/ }));
    fireEvent.change(dialog.getByLabelText(/Số lượng hao hụt/), { target: { value: "2" } });
    fireEvent.change(dialog.getByLabelText(/Lý do/), { target: { value: "Dập" } });
    fireEvent.click(dialog.getByRole("button", { name: "Ghi hao hụt" }));
    return dialog;
  }

  it("confirms a timed-out write-off by resending its own key, not by matching totals", async () => {
    prepareInventory();
    const batch = { ...liveBatch, written_off_quantity: 0 };
    mocks.batches.mockResolvedValue(linkedResult([batch]));
    mocks.writeOff
      .mockRejectedValueOnce(fail("request_timeout", 408))
      .mockResolvedValueOnce({ writeOff: {}, batch: { ...batch, version: 2 } });
    view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
    await openBatchAction("Ghi hao hụt");
    const dialog = await startWriteOff();
    // The button says what it does: it resends, which writes it if the first did not.
    expect(await dialog.findByText(/Gửi lại đúng yêu cầu này/)).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "Gửi lại để xác nhận" }));
    expect(await dialog.findByText(/Dữ liệu hiện tại khớp/)).toBeVisible();
    const [first, second] = mocks.writeOff.mock.calls;
    expect(second[3]).toEqual(first[3]);
    expect(second[3].idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
    expect(second[5]).toEqual({ replay: true });
  });

  it("keeps the write-off draft and reloads the batch after a version conflict", async () => {
    prepareInventory();
    const batch = { ...liveBatch, written_off_quantity: 0 };
    let current = batch;
    mocks.batches.mockImplementation(() => Promise.resolve(linkedResult([current])));
    mocks.getBatch.mockImplementation(async () => current);
    mocks.writeOff
      .mockImplementationOnce(async () => {
        current = { ...batch, version: 2, remaining_quantity: 7, net_sold_quantity: 3 };
        throw fail("version_conflict", 409);
      })
      .mockResolvedValueOnce({ writeOff: {}, batch: { ...batch, version: 3 } });
    view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
    await openBatchAction("Ghi hao hụt");
    const dialog = await startWriteOff();
    expect(await dialog.findByText(/Lô vừa thay đổi và đã được tải lại/)).toBeVisible();
    expect(dialog.getByLabelText(/Số lượng hao hụt/)).toHaveValue("2");
    expect(dialog.getByLabelText(/Lý do/)).toHaveValue("Dập");
    fireEvent.click(dialog.getByRole("button", { name: "Ghi hao hụt" }));
    expect(await screen.findByText("Đã ghi hao hụt.")).toBeVisible();
    expect(mocks.writeOff.mock.calls[1][2]).toMatchObject({ id: "batch-1", version: 2 });
  });

  it("says access was lost instead of loading forever after a write-off is forbidden", async () => {
    prepareInventory();
    mocks.batches.mockResolvedValue(linkedResult([{ ...liveBatch, written_off_quantity: 0 }]));
    mocks.writeOff.mockRejectedValueOnce(fail("forbidden", 403));
    view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
    await openBatchAction("Ghi hao hụt");
    await startWriteOff();
    expect(
      await screen.findByText("Tài khoản không có quyền thực hiện thao tác này."),
    ).toBeVisible();
    expect(screen.queryByText(/Đang tải chi tiết nguồn cung/)).not.toBeInTheDocument();
  });

  it("settles a resent write-off whose batch was deleted meanwhile", async () => {
    prepareInventory();
    mocks.batches.mockResolvedValue(linkedResult([{ ...liveBatch, written_off_quantity: 0 }]));
    mocks.writeOff
      .mockRejectedValueOnce(fail("request_timeout", 408))
      .mockRejectedValueOnce(fail("not_found", 404));
    view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
    await openBatchAction("Ghi hao hụt");
    const dialog = await startWriteOff();
    fireEvent.click(await dialog.findByRole("button", { name: "Gửi lại để xác nhận" }));
    expect(await dialog.findByText(/Dữ liệu đã thay đổi/)).toBeVisible();
    fireEvent.click(dialog.getByRole("button", { name: "Đóng và xem lại" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: batchMenuName })[0]).toBeEnabled(),
    );
    expectBatchActionsUnlocked();
  });

  it("settles a timed-out source deletion closed before its check", async () => {
    const changedDashboard = observeDashboardChanges();
    let client!: QueryClient;
    mocks.source.mockResolvedValue(deletable);
    mocks.deleteSource.mockImplementation(async () => {
      mocks.source.mockRejectedValue(fail("not_found", 404));
      throw fail("request_timeout", 408);
    });
    view(
      <>
        <CaptureQueryClient
          capture={(value) => {
            client = value;
          }}
        />
        <SourceDeletion />
      </>,
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }),
    );
    const confirm = dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" });
    expect(client.getMutationCache().getAll()).toHaveLength(1);
    // Closed without checking; the row is gone once the list reloads.
    fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
    expect(changedDashboard).toHaveBeenCalledTimes(1);
  });

  it("settles a closed source deletion from Core, not from a cancelled read's cache", async () => {
    let client!: QueryClient;
    mocks.source.mockResolvedValue(deletable);
    mocks.deleteSource.mockImplementation(async () => {
      // A read that the closing dialog would cancel; Core no longer has the source.
      mocks.source.mockImplementation(
        (_farm: string, _product: string, signal?: AbortSignal) =>
          new Promise((_resolve, reject) => {
            void signal?.aborted;
            setTimeout(() => reject(fail("not_found", 404)), 20);
          }),
      );
      throw fail("request_timeout", 408);
    });
    view(
      <>
        <CaptureQueryClient
          capture={(value) => {
            client = value;
          }}
        />
        <SourceDeletion />
      </>,
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }),
    );
    const confirm = dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" });
    const invalidate = vi.spyOn(client, "invalidateQueries");
    fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
    // Settled as deleted: the lists that showed the source reload.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: stockReportKey });
  });

  it("settles a closed source deletion from the Farm delete check when the first read failed", async () => {
    let client!: QueryClient;
    mocks.source.mockResolvedValue(deletable);
    mocks.deleteSource.mockImplementation(async () => {
      mocks.source.mockRejectedValue(fail("request_timeout", 408));
      throw fail("request_timeout", 408);
    });
    view(
      <>
        <CaptureQueryClient
          capture={(value) => {
            client = value;
          }}
        />
        <SourceDeletion />
        <FarmDetail farmId={farm.id} />
      </>,
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }),
    );
    const confirm = dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" });
    const reads = mocks.source.mock.calls.length;
    fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
    // The background read timed out too, so the deletion stays unconfirmed.
    await waitFor(() => expect(mocks.source.mock.calls.length).toBeGreaterThan(reads));
    await act(async () => {});
    expect(client.getMutationCache().getAll()).toHaveLength(1);

    // Core deleted it; checking again from the Farm delete dialog settles it.
    mocks.source.mockRejectedValue(fail("not_found", 404));
    const farmDeletion = within(await openFarmAction());
    fireEvent.click(await farmDeletion.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
  });

  it("settles a closed source deletion when Core still has the link with a newer version", async () => {
    let client!: QueryClient;
    mocks.source.mockResolvedValue(deletable);
    mocks.deleteSource.mockImplementation(async () => {
      // Another Admin changed the link meanwhile; it still exists, so this delete did not run.
      mocks.source.mockResolvedValue({ ...deletable, version: deletable.version + 1 });
      throw fail("request_timeout", 408);
    });
    view(
      <>
        <CaptureQueryClient
          capture={(value) => {
            client = value;
          }}
        />
        <SourceDeletion />
      </>,
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "Xóa sản phẩm khỏi trang trại" }),
    );
    const confirm = dialog.getByRole("button", { name: "Xóa sản phẩm khỏi trang trại" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await dialog.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" });
    fireEvent.click(dialog.getByRole("button", { name: "Hủy" }));
    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
  });

  it("shows the reloaded batch in the table after a write-off conflict", async () => {
    prepareInventory();
    const batch = { ...liveBatch, written_off_quantity: 0 };
    let current = batch;
    mocks.batches.mockImplementation(() => Promise.resolve(linkedResult([current])));
    mocks.getBatch.mockImplementation(async () => current);
    mocks.writeOff.mockImplementationOnce(async () => {
      current = { ...batch, version: 2, remaining_quantity: 7, net_sold_quantity: 3 };
      throw fail("version_conflict", 409);
    });
    view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
    await openBatchAction("Ghi hao hụt");
    const dialog = await startWriteOff();
    expect(await dialog.findByText(/Lô vừa thay đổi và đã được tải lại/)).toBeVisible();
    await waitFor(() => expect(mocks.batches.mock.calls.length).toBeGreaterThan(1));
  });

  it("says access was lost when the batch list is forbidden", async () => {
    prepareInventory();
    mocks.batches.mockRejectedValue(fail("forbidden", 403));
    view(<StockFarmBatches farmId={farm.id} productId="product-1" period={batchPeriod} />);
    expect(
      await screen.findByText("Tài khoản không có quyền thực hiện thao tác này."),
    ).toBeVisible();
  });
});

it("signals a verified Farm deactivation after timeout", async () => {
  const changed = observeDashboardChanges();
  mocks.save.mockRejectedValueOnce(fail("request_timeout", 408));
  mocks.get
    .mockResolvedValueOnce(farm)
    .mockResolvedValueOnce({ ...farm, version: farm.version + 1, is_active: false });
  view(<FarmDetail farmId={farm.id} />);
  const dialog = within(await openFarmAction("Ngừng hoạt động"));
  fireEvent.click(dialog.getByRole("button", { name: "Ngừng hoạt động" }));
  fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra dữ liệu mới nhất" }));
  await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
});

it("signals when the Farm entry read confirms a deletion that timed out away", async () => {
  const changed = observeDashboardChanges();
  const pending = deferred<void>();
  mocks.removeFarm.mockReturnValueOnce(pending.promise);
  mocks.get
    .mockResolvedValueOnce({
      ...farm,
      capabilities: { ...farm.capabilities, can_add_supply: true },
    })
    .mockRejectedValueOnce(fail("not_found", 404));
  const page = view(<FarmDetail farmId={farm.id} />);
  fireEvent.click(within(await openFarmAction()).getByRole("button", { name: "Xóa" }));
  await waitFor(() => expect(mocks.removeFarm).toHaveBeenCalledTimes(1));
  page.change(<p>Other route</p>);
  await act(async () => pending.reject(fail("request_timeout", 408)));
  page.change(<FarmDetail farmId={farm.id} />);
  await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith("/farms"));
  expect(changed).toHaveBeenCalledTimes(1);
});
