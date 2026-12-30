import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { type RefObject } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider, useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderCreate } from "@/components/store-order-create";
import { StoreOrderDuplicate } from "@/components/store-order-duplicate";
import { ToastProvider } from "@/components/toast-provider";
import { adminTodayIso, isoDateToAdminInput } from "@/lib/admin-date";
import type {
  StoreOrderCreateInput,
  StoreOrderInitialStatus,
  StoreOrderQuoteInput,
} from "@/lib/admin-store-order-api";
import { formatStoreMoney } from "@/lib/store-orders";
import { formatXu } from "@/lib/commerce-quantity";
import type { StoreProduct } from "@/lib/types";
import { useAcknowledgeStoreOrderCreation } from "@/lib/use-store-order-creation";
import { deferred } from "./deferred";
import { selectOption } from "./select-option";
import { adminDeliveredStoreOrderFixture, storeOrderFixture } from "./store-orders-fixture";

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/use-administrative-unit-names", () => ({
  useAdministrativeUnitNames: () => ({ provinceName: "Đắk Lắk", wardName: "Ward" }),
}));
vi.mock("@/components/store-order-create-buyer", async (importOriginal) => {
  const { StoreOrderBuyerFields } =
    await importOriginal<typeof import("@/components/store-order-create-buyer")>();
  return {
    useStoreOrderBuyer: (selectedUserId: string | null) => ({
      eligible: selectedUserId === userId,
      address:
        selectedUserId === userId && !savedUserUnread
          ? { ...savedUserAddress, is_supported: true }
          : null,
      unread: Boolean(selectedUserId) && savedUserUnread,
      refetch: refetchSavedAddress,
    }),
    StoreOrderBuyerFields: (props: Parameters<typeof StoreOrderBuyerFields>[0]) =>
      props.buyerType === "guest" ? (
        <StoreOrderBuyerFields {...props} />
      ) : (
        <>
          <p>Message link: {props.publicOrigin}</p>
          <button type="button" onClick={() => props.onUserChange(userId)}>
            Choose Taylor
          </button>
          <button type="button" onClick={() => props.onBuyerTypeChange("guest")}>
            Choose guest
          </button>
        </>
      ),
  };
});
vi.mock("@/components/store-order-product-picker", () => ({
  StoreOrderProductPicker: ({
    opened,
    onAdd,
  }: {
    opened: boolean;
    onAdd: (values: StoreProduct[]) => void;
  }) =>
    opened ? (
      <>
        <button type="button" onClick={() => onAdd([pickedProduct])}>
          Select Tomato
        </button>
        <button type="button" onClick={() => onAdd([discontinuedProduct])}>
          Select Basil
        </button>
      </>
    ) : null,
}));

const userId = "22222222-2222-4222-8222-222222222222";
const orderId = "44444444-4444-4444-8444-444444444444";
const address = {
  recipient_name: "Taylor",
  phone_number: "+84901234567",
  province_code: "66",
  ward_code: "22015",
  address: "12 Nguyen Hue",
};
let savedUserAddress = address;
let savedUserUnread = false;
/** Coins Core says the chosen user has; null when that read fails. */
let coinBalance: number | null = 0;
const accountCreated = () =>
  Response.json({ data: { id: userId, status: "active" } }, { status: 201 });
/** Core's answer to a request for a saved guest's account. */
let accountAnswer = accountCreated;
/** Saved guests the list answers with. */
let savedGuests: (typeof address & { id: string; updated_at: string })[] = [];
const refetchSavedAddress = vi.fn();
const product: StoreProduct = {
  id: "11111111-1111-4111-8111-111111111111",
  category_id: "33333333-3333-4333-8333-333333333333",
  category_slug: "vegetables",
  sku: "TOMATO",
  slug: "tomato",
  unit_size: "1.000",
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
let pickedProduct = product;
const discontinuedProduct: StoreProduct = {
  ...product,
  id: "55555555-5555-4555-8555-555555555555",
  sku: "BASIL",
  slug: "basil",
  retail_price_vnd: "12000",
  status: "discontinued",
  translations: [{ locale: "en", name: "Basil", description: "", short_description: "" }],
};
function catalogProduct(item: StoreProduct, available: number) {
  return {
    ...item,
    sale_mode: "unit",
    price_basis_quantity: 1,
    min_order_quantity: 1,
    available_quantity: available,
    max_order_quantity: available,
  };
}
const confirmation = "c".repeat(64);
const collection = "/api/backend/admin/store-orders";
const quotePath = `${collection}/quote`;
const duplicateReadPath = `${collection}/${orderId}?prefill=1`;
const shippingAreasPath = "/api/backend/public/shipping-areas?locale=";
const shippingQuotePath = "/api/backend/public/shipping-quotes";
const recoverySlot = "nfv-admin-store-order-recovery:v1:test-one";
const supportedShippingAreas = [
  {
    province_code: "66",
    province_name: "Đắk Lắk",
    wards: [{ ward_code: "22015", ward_name: "Ward", shipping_fee_vnd: "30000" }],
  },
  {
    province_code: "01",
    province_name: "Hà Nội",
    wards: [{ ward_code: "00004", ward_name: "Replacement ward", shipping_fee_vnd: "15000" }],
  },
];

// The Farm list the form reads by itself. It is not a quote the tests count, so it never
// reaches `orderFetch`.
const farmOptionsPath = `${collection}/farm-options`;
/** Units of one line the buyer's points can pay; null when the package has no such group. */
let pointUnits: number | null = null;
/** What Core answers for a system user's line when the package covers no group. */
const noPoints = { quota_eligible: false, quota_quantity: 0, quota_units: 0 };
function quotaFields(line: { quantity: number; use_quota?: boolean }) {
  if (line.use_quota === undefined) return {};
  const units = line.use_quota ? Math.min(line.quantity, pointUnits ?? 0) : 0;
  return { quota_eligible: pointUnits !== null, quota_quantity: units, quota_units: units * 2 };
}
afterEach(() => {
  savedUserUnread = false;
  coinBalance = 0;
  accountAnswer = accountCreated;
  savedGuests = [];
  pointUnits = null;
});
function farmOptions(init: RequestInit | undefined) {
  const { lines } = readBody(init) as {
    lines: { product_id: string; quantity: number; use_quota?: boolean }[];
  };
  return Response.json({
    data: {
      lines: lines.map(({ product_id, ...line }) => ({
        ...quotaFields(line),
        product_id,
        farms: [{ farm_id: farmId, farm_name: "Farm A", available_quantity: 10 }],
        suggested_farm_id: farmId,
      })),
    },
  });
}

const coinsPath = `/api/backend/admin/users/${userId}/coins?page=1`;
function coinHistory() {
  if (coinBalance === null) return businessError("server_error", 500);
  return Response.json({
    data: [],
    meta: { page: 1, page_size: 20, total: 0, balance: coinBalance },
  });
}

function stubOrderFetch(
  orderFetch: (path: string, init: RequestInit) => Promise<Response>,
  getAreas = async () => Response.json({ data: supportedShippingAreas }),
) {
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path.startsWith(shippingAreasPath)) return getAreas();
    if (path === coinsPath) return Promise.resolve(coinHistory());
    if (path.includes("admin/store-guest-contacts"))
      return Promise.resolve(
        path.endsWith("/account")
          ? accountAnswer()
          : Response.json({
              data: savedGuests,
              meta: { page: 1, page_size: 20, total: savedGuests.length },
            }),
      );
    if (path === shippingQuotePath) {
      const { ward_code } = readBody(init) as typeof address;
      return Response.json({
        data: {
          supported: true,
          shipping_fee_vnd: ward_code === "00004" ? "15000" : "30000",
        },
      });
    }
    return path === farmOptionsPath ? farmOptions(init) : orderFetch(path, init);
  });
}

function readBody(init: RequestInit | undefined): unknown {
  return JSON.parse(String(init?.body));
}

const farmId = "77777777-7777-4777-8777-777777777777";

function makeQuote(
  input: StoreOrderQuoteInput,
  recipient = input.guest ?? address,
  suggestedPrice = 45000,
  suggestedShippingFee = "30000",
) {
  const delivered = input.initial_status === "delivered";
  const lines = input.lines.map((line) => {
    const unitPrice =
      line.unit_price_vnd !== undefined ? Number(line.unit_price_vnd) : suggestedPrice;
    const basis = line.sale_mode === "weight" ? 1000 : 1;
    return {
      product_id: line.product_id,
      name: "Quoted Tomato",
      sku: "TOMATO-CURRENT",
      unit_size: line.sale_mode === "weight" ? "1.000" : "1.250",
      unit_label: "kg",
      quantity: line.quantity,
      unit_price_vnd: String(unitPrice),
      ...quotaFields(line),
      subtotal_vnd: String(
        Math.round((unitPrice * (line.quantity - (quotaFields(line).quota_quantity ?? 0))) / basis),
      ),
      suggested_unit_price_vnd: String(suggestedPrice),
      farm_id: line.farm_id ?? null,
      farms: delivered ? [] : [{ farm_id: farmId, farm_name: "Farm A", available_quantity: 10 }],
      suggested_farm_id: delivered ? null : farmId,
      ...(line.sale_mode !== undefined && {
        sale_mode: line.sale_mode,
        price_basis_quantity: basis,
      }),
    };
  });
  const subtotal = lines.reduce((sum, line) => sum + Number(line.subtotal_vnd), 0);
  const shipping = Number(input.shipping_fee_vnd ?? suggestedShippingFee);
  // A code takes 10% off the goods, as the Backend's test code does.
  const discount = input.coupon_code ? Math.round(subtotal / 10) : 0;
  return Response.json({
    data: {
      initial_status: input.initial_status,
      placed_at: input.placed_at,
      delivered_at: input.delivered_at ?? null,
      delivery_date: input.delivery_date ?? adminTodayIso(new Date(input.delivered_at!)),
      shipping_address: recipient,
      shipping_address_version: input.buyer_user_id ? "a".repeat(64) : null,
      shipping_discount_reason: null,
      subtotal_vnd: String(subtotal),
      coupon: input.coupon_code
        ? {
            code: input.coupon_code.toUpperCase(),
            discount_type: "percent",
            discount_value: "10.00",
            maximum_discount_amount: null,
          }
        : null,
      discount_amount_vnd: String(discount),
      shipping_fee_vnd: String(shipping),
      suggested_shipping_fee_vnd: suggestedShippingFee,
      total_vnd: String(subtotal - discount + shipping),
      ...(input.use_coins && {
        coins_used: String(Math.min(coinBalance ?? 0, subtotal - discount + shipping)),
      }),
      lines,
      confirmation,
    },
  });
}

function created(input: StoreOrderCreateInput, data?: unknown) {
  return Response.json(
    {
      data,
      meta: {
        action_receipt: {
          action: "create_store_order",
          resource_id: orderId,
          idempotency_key: input.idempotency_key,
        },
      },
    },
    { status: 201 },
  );
}

function businessError(code: string, status: number) {
  return Response.json({ errors: [{ code }] }, { status });
}

function SwitchLocale() {
  const { setLocale } = useAdminI18n();
  return (
    <button type="button" onClick={() => setLocale("vi")}>
      Chuyển ngôn ngữ
    </button>
  );
}

function AcknowledgeDetail({ id }: { id?: string }) {
  useAcknowledgeStoreOrderCreation(id);
  return null;
}

function RefreshShippingAreas() {
  const client = useQueryClient();
  return (
    <button
      type="button"
      onClick={() => void client.invalidateQueries({ queryKey: ["supported-shipping-areas"] })}
    >
      Refresh shipping areas
    </button>
  );
}

function tree(
  show = true,
  session = "one",
  scope?: RefObject<(() => void) | null>,
  loadedOrderId?: string,
  sourceOrderId?: string,
) {
  return (
    <div data-admin-order-recovery={`test-${session}`}>
      <AdminI18nProvider initialLocale="en">
        <ToastProvider>
          <AdminQueryProvider key={session} ref={scope}>
            <SwitchLocale />
            <RefreshShippingAreas />
            <AcknowledgeDetail id={loadedOrderId} />
            {show &&
              (sourceOrderId ? (
                <StoreOrderDuplicate
                  key={sourceOrderId}
                  sourceOrderId={sourceOrderId}
                  publicOrigin="https://nfv.example"
                />
              ) : (
                <StoreOrderCreate />
              ))}
          </AdminQueryProvider>
        </ToastProvider>
      </AdminI18nProvider>
    </div>
  );
}

it("loads a fresh delivery fee as soon as the guest chooses a ward", async () => {
  const quote = deferred<Response>();
  vi.stubGlobal("fetch", (path: string) => {
    if (path.startsWith(shippingAreasPath))
      return Promise.resolve(Response.json({ data: supportedShippingAreas }));
    if (path === shippingQuotePath) return quote.promise;
    throw new Error(`Unexpected request: ${path}`);
  });
  render(tree());
  fireEvent.click(screen.getByRole("button", { name: "Choose guest" }));
  const province = screen.getByRole("combobox", { name: "Province/City" });
  await waitFor(() => expect(province).toBeEnabled());
  selectOption(province, "66");
  selectOption(screen.getByRole("combobox", { name: "Ward/Commune" }), "22015");
  await act(async () =>
    quote.resolve(Response.json({ data: { supported: true, shipping_fee_vnd: "42000" } })),
  );
  const fee = screen.getByRole("textbox", { name: /Delivery fee/i });
  await waitFor(() => expect(fee).toHaveValue("42.000"));
  expect(screen.queryByText(/Suggested delivery fee:/i)).not.toBeInTheDocument();
  fireEvent.change(fee, { target: { value: "10000" } });
  expect(fee).toHaveValue("10.000");
  expect(screen.getByRole("textbox", { name: "Delivery date" })).toHaveValue("");
});

it.each([null, userId])(
  "prefills eligible products and the buyer %s from an order",
  async (buyer) => {
    const oldLine = {
      ...storeOrderFixture().lines[0],
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      product_id: product.id,
      quantity: 5,
      unit_price_vnd: "10000",
      cash_quantity: 5,
      cash_subtotal_vnd: "50000",
      ordered_quantity: 5,
      ordered_cash_quantity: 5,
      ordered_cash_subtotal_vnd: "50000",
    };
    const soldOut = {
      ...product,
      id: "66666666-6666-4666-8666-666666666666",
      sku: "CARROT",
      translations: [{ ...product.translations[0], name: "Carrot" }],
    };
    const leek = {
      ...product,
      id: "77777777-7777-4777-8777-777777777777",
      sku: "LEEK",
      translations: [{ ...product.translations[0], name: "Leek" }],
    };
    const order = adminDeliveredStoreOrderFixture({
      id: orderId,
      buyer_user_id: buyer,
      shipping_address: { ...address, recipient_name: "Original recipient" },
      lines: [
        oldLine,
        { ...oldLine, id: userId, product_id: discontinuedProduct.id, name: "Basil" },
        { ...oldLine, id: farmId, product_id: soldOut.id, name: "Carrot" },
        // Removed while preparing: nothing of it was delivered, so it is not copied.
        {
          ...oldLine,
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          product_id: leek.id,
          name: "Leek",
          quantity: 0,
          cash_quantity: 0,
          cash_subtotal_vnd: "0",
        },
      ],
    });
    vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
      if (path === duplicateReadPath) return Promise.resolve(Response.json({ data: order }));
      if (path.startsWith("/api/backend/admin/store-products?")) {
        return Promise.resolve(
          Response.json({
            data: [catalogProduct(product, 2), catalogProduct(soldOut, 0)],
            meta: { page: 1, page_size: 50, total: 2 },
          }),
        );
      }
      if (path.startsWith(shippingAreasPath))
        return Promise.resolve(Response.json({ data: supportedShippingAreas }));
      if (path === shippingQuotePath && (readBody(init) as typeof address).ward_code === "22015")
        return Promise.resolve(
          Response.json({ data: { supported: true, shipping_fee_vnd: "30000" } }),
        );
      if (buyer && path === quotePath)
        return Promise.resolve(makeQuote(readBody(init) as StoreOrderQuoteInput));
      if (buyer && path === collection) {
        const input = readBody(init) as StoreOrderCreateInput;
        expect(input.buyer_user_id).toBe(buyer);
        return Promise.resolve(created(input, { id: orderId }));
      }
      throw new Error(`Unexpected request: ${path}`);
    });

    render(tree(true, "one", undefined, undefined, orderId));
    expect(await screen.findByRole("textbox", { name: /Quantity · Tomato/ })).toHaveValue("1");
    expect(screen.getByRole("textbox", { name: "Unit price (VND) · Tomato" })).toHaveValue(
      "45.000",
    );
    expect(screen.queryByRole("textbox", { name: /Quantity · (Basil|Carrot|Leek)/ })).toBeNull();
    expect(screen.getByRole("note")).not.toHaveTextContent("Leek");
    expect(screen.getByRole("note")).toHaveTextContent("Basil");
    expect(screen.getByRole("note")).toHaveTextContent("Carrot");
    expect(statusSelect()).toHaveValue("Preparing");
    expect(screen.getByRole("textbox", { name: "Delivery date" })).toHaveValue("");
    if (buyer === null)
      expect(screen.getByRole("textbox", { name: /recipient name/i })).toHaveValue(
        "Original recipient",
      );
    else expect(screen.queryByDisplayValue("Original recipient")).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("30.000"),
    );
    if (buyer) {
      selectOption(statusSelect(), "delivered");
      submitDraft();
      await approveQuote();
      await waitFor(() =>
        expect(router.replace).toHaveBeenCalledWith(
          expect.stringMatching(/^\/store-orders\/(?!new)/),
        ),
      );
    }
  },
);

const statusSelect = () => screen.getByRole("combobox", { name: /Starting status/ });

function selectOrder(status: StoreOrderInitialStatus, buyer: "user" | "guest") {
  if (status !== "preparing") selectOption(statusSelect(), status);
  if (status !== "delivered") {
    fireEvent.change(screen.getByRole("textbox", { name: "Delivery date" }), {
      target: { value: isoDateToAdminInput(adminTodayIso()) },
    });
  }
  fireEvent.click(
    screen.getByRole("button", { name: buyer === "user" ? "Choose Taylor" : "Choose guest" }),
  );
}

function addProduct(name = "Tomato") {
  fireEvent.click(screen.getByRole("button", { name: "Add products" }));
  fireEvent.click(screen.getByRole("button", { name: `Select ${name}` }));
}

async function setupDraft(
  status: StoreOrderInitialStatus = "preparing",
  buyer: "user" | "guest" = "user",
) {
  selectOrder(status, buyer);
  addProduct();
  const byWeight = pickedProduct.sale_mode === "weight";
  fireEvent.change(screen.getByRole("textbox", { name: byWeight ? /Weight \(kg\)/ : /Quantity/ }), {
    target: { value: "2" },
  });
  fireEvent.change(
    screen.getByRole("textbox", { name: byWeight ? /Price per kg/ : /Unit price/ }),
    {
      target: { value: "34000" },
    },
  );
  if (buyer === "user") {
    // The Backend supplies the fee and suggests a Farm for a waiting order.
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("30.000"),
    );
    if (status !== "delivered") {
      await waitFor(() =>
        expect(screen.getByRole("combobox", { name: /Farm · / })).toHaveValue("Farm A · 10 left"),
      );
    }
  } else await fillGuestAddress();
  fireEvent.change(screen.getByRole("textbox", { name: /Delivery fee/i }), {
    target: { value: "7000" },
  });
}

async function fillGuestAddress() {
  fireEvent.change(screen.getByRole("textbox", { name: "Recipient name" }), {
    target: { value: address.recipient_name },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), {
    target: { value: "0901234567" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Detailed address" }), {
    target: { value: address.address },
  });
  const province = screen.getByRole("combobox", { name: "Province/City" });
  await waitFor(() => expect(province).toBeEnabled());
  selectOption(province, address.province_code);
  selectOption(screen.getByRole("combobox", { name: "Ward/Commune" }), address.ward_code);
  // Once the address is complete the Backend proposes the Farm of a waiting order.
  const farm = screen.queryByRole("combobox", { name: /Farm · / });
  if (farm) await waitFor(() => expect(farm).toHaveValue("Farm A · 10 left"));
}

function submitDraft() {
  fireEvent.click(screen.getByRole("button", { name: "Create order" }));
}

function guestPhone() {
  return screen.getByRole<HTMLInputElement>("textbox", { name: "Phone number" });
}

function replaceGuestPhoneByPaste(text: string) {
  const input = guestPhone();
  input.select();
  fireEvent.paste(input, { clipboardData: { getData: () => text } });
}

async function approveQuote() {
  const dialog = await screen.findByRole("dialog", { name: "Review order details" });
  const confirm = within(dialog).getByRole("button", { name: "Confirm order" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
}

it.each(["preparing", "delivered"] as const)(
  "blocks quote and creation for an unsupported %s guest address",
  async (kind) => {
    const orderFetch = vi.fn(async (path: string, init: RequestInit) => {
      if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
      return created(readBody(init) as StoreOrderCreateInput, { id: orderId });
    });
    let areas = supportedShippingAreas;
    const getAreas = vi.fn(async () => Response.json({ data: areas }));
    stubOrderFetch(orderFetch, getAreas);
    render(tree());
    expect(getAreas).not.toHaveBeenCalled();
    await setupDraft(kind, "guest");
    expect(getAreas).toHaveBeenCalledTimes(1);
    const province = screen.getByRole("combobox", { name: "Province/City" });
    const refresh = () =>
      fireEvent.click(screen.getByRole("button", { name: "Refresh shipping areas" }));
    const unsupported = () =>
      screen.getByText("This address is not currently in a supported delivery area.");

    areas = supportedShippingAreas.slice(1);
    refresh();
    await waitFor(() => expect(unsupported()).toBeVisible());
    submitDraft();
    await waitFor(() => expect(province).toHaveFocus());
    expect(orderFetch).not.toHaveBeenCalled();

    areas = supportedShippingAreas;
    refresh();
    await waitFor(() => expect(province).toHaveValue("Đắk Lắk"));
    submitDraft();
    const dialog = await screen.findByRole("dialog", { name: "Review order details" });

    areas = supportedShippingAreas.slice(1);
    refresh();
    await waitFor(() => expect(unsupported()).toBeVisible());
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: "Confirm order" })),
    );
    await waitFor(() => expect(province).toHaveFocus());
    expect(orderFetch.mock.calls.map(([path]) => path)).toEqual([quotePath]);
    expect(screen.queryByRole("dialog", { name: "Review order details" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Detailed address" })).toHaveValue(address.address);
  },
);

it("rechecks a historical guest area without cache invalidation before both quote and confirmation", async () => {
  let areas = supportedShippingAreas;
  const getAreas = vi.fn(async () => Response.json({ data: areas }));
  const orderFetch = vi.fn(async (path: string, init: RequestInit) =>
    path === quotePath
      ? makeQuote(readBody(init) as StoreOrderQuoteInput)
      : created(readBody(init) as StoreOrderCreateInput),
  );
  stubOrderFetch(orderFetch, getAreas);
  render(tree());
  await setupDraft("delivered", "guest");
  expect(getAreas).toHaveBeenCalledTimes(1);

  areas = supportedShippingAreas.slice(1);
  submitDraft();
  const province = screen.getByRole("combobox", { name: "Province/City" });
  await waitFor(() => expect(province).toBeInvalid());
  expect(province).toHaveFocus();
  expect(getAreas).toHaveBeenCalledTimes(2);
  expect(orderFetch).not.toHaveBeenCalled();

  selectOption(province, "01");
  selectOption(screen.getByRole("combobox", { name: "Ward/Commune" }), "00004");
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("15.000"),
  );
  orderFetch.mockImplementationOnce(async (_path, init) =>
    makeQuote(
      readBody(init) as StoreOrderQuoteInput,
      { ...address, province_code: "01", ward_code: "00004" },
      45000,
    ),
  );
  submitDraft();
  const dialog = await screen.findByRole("dialog", { name: "Review order details" });
  expect(getAreas).toHaveBeenCalledTimes(3);
  areas = supportedShippingAreas.slice(0, 1);
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm order" }));
  await waitFor(() => expect(province).toBeInvalid());
  expect(province).toHaveFocus();
  expect(getAreas).toHaveBeenCalledTimes(4);
  expect(orderFetch.mock.calls.map(([path]) => path)).toEqual([quotePath]);
  expect(dialog).not.toBeInTheDocument();
  expect(localStorage.getItem(recoverySlot)).toBeNull();
  expect(screen.getByRole("textbox", { name: "Detailed address" })).toHaveValue(address.address);
  expect(screen.getByRole("textbox", { name: /Unit price/ })).toHaveValue("34.000");
});

it("prefills available products beyond the first catalog-lookup batch", async () => {
  const oldLine = storeOrderFixture().lines[0];
  const lines = Array.from({ length: 51 }, (_, index) => {
    const suffix = String(index).padStart(12, "0");
    return {
      ...oldLine,
      id: `10000000-0000-4000-8000-${suffix}`,
      product_id: `20000000-0000-4000-8000-${suffix}`,
    };
  });
  const order = adminDeliveredStoreOrderFixture({
    id: orderId,
    buyer_user_id: userId,
    lines,
  });
  const lastProduct = { ...product, id: lines[50].product_id };
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === duplicateReadPath) return Response.json({ data: order });
    if (path === shippingQuotePath)
      return Response.json({ data: { supported: true, shipping_fee_vnd: "30000" } });
    const ids = new URL(path, "http://localhost").searchParams.get("product_ids")?.split(",") ?? [];
    if (ids.length > 50) return businessError("validation_error", 400);
    const data = ids.includes(lastProduct.id) ? [catalogProduct(lastProduct, 2)] : [];
    return Response.json({ data, meta: { page: 1, page_size: 50, total: data.length } });
  });
  render(tree(true, "one", undefined, undefined, orderId));
  expect(await screen.findByRole("textbox", { name: "Quantity · Tomato" })).toHaveValue("1");
});

it.each(["quote", "confirmation"] as const)(
  "fails closed when an area refresh fails before %s and preserves the draft",
  async (boundary) => {
    const getAreas = vi.fn(async () => Response.json({ data: supportedShippingAreas }));
    const orderFetch = vi.fn(async (_path: string, init: RequestInit) =>
      makeQuote(readBody(init) as StoreOrderQuoteInput),
    );
    stubOrderFetch(orderFetch, getAreas);
    render(tree());
    await setupDraft("delivered", "guest");
    if (boundary === "confirmation") {
      submitDraft();
      await screen.findByRole("dialog", { name: "Review order details" });
    }
    getAreas.mockResolvedValueOnce(new Response(null, { status: 503 }));
    if (boundary === "confirmation") await approveQuote();
    else submitDraft();
    expect(await screen.findByText("Could not load delivery areas.")).toBeVisible();
    expect(orderFetch.mock.calls.map(([path]) => path)).toEqual(
      boundary === "confirmation" ? [quotePath] : [],
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(localStorage.getItem(recoverySlot)).toBeNull();
    expect(screen.getByRole("textbox", { name: "Detailed address" })).toHaveValue(address.address);
    expect(screen.getByRole("textbox", { name: /Quantity/ })).toHaveValue("2");
    expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("7.000");
  },
);

it("shares an in-flight area read and retires the quote when the draft changes", async () => {
  const pending = deferred<Response>();
  const getAreas = vi.fn(async () => Response.json({ data: supportedShippingAreas }));
  const orderFetch = vi.fn(async (_path: string, init: RequestInit) =>
    makeQuote(readBody(init) as StoreOrderQuoteInput),
  );
  stubOrderFetch(orderFetch, getAreas);
  render(tree());
  await setupDraft("delivered", "guest");
  getAreas.mockReturnValueOnce(pending.promise);
  fireEvent.click(screen.getByRole("button", { name: "Refresh shipping areas" }));
  submitDraft();
  expect(getAreas).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity/ }), { target: { value: "3" } });
  await act(async () => pending.resolve(Response.json({ data: supportedShippingAreas })));
  expect(orderFetch).not.toHaveBeenCalled();
  submitDraft();
  await screen.findByRole("dialog", { name: "Review order details" });
  expect(orderFetch).toHaveBeenCalledOnce();
  expect(readBody(orderFetch.mock.calls[0][1])).toMatchObject({ lines: [{ quantity: 3 }] });
});

it.each(["preparing", "delivered"] as const)(
  "blocks direct submission for a %s guest whose phone is outside the mobile format",
  async (kind) => {
    const getAreas = vi.fn(async () => Response.json({ data: supportedShippingAreas }));
    const orderFetch = vi.fn();
    stubOrderFetch(orderFetch, getAreas);
    render(tree());
    await setupDraft(kind, "guest");
    const input = guestPhone();
    fireEvent.change(input, { target: { value: "0612345678" } });
    fireEvent.submit(input.form!);

    expect(input).toHaveFocus();
    expect(input).toHaveAccessibleDescription("Invalid phone number");
    expect(getAreas).toHaveBeenCalledOnce();
    expect(orderFetch).not.toHaveBeenCalled();
  },
);

it("retires an active guest quote after a valid phone change or a rejected replacement", async () => {
  const orderFetch = vi.fn(async (_path: string, init: RequestInit) =>
    makeQuote(readBody(init) as StoreOrderQuoteInput),
  );
  stubOrderFetch(orderFetch);
  render(tree());
  await setupDraft("delivered", "guest");
  submitDraft();
  const initialReview = await screen.findByRole("dialog", { name: "Review order details" });
  const input = guestPhone();
  fireEvent.change(input, { target: { value: "0987654321" } });
  expect(initialReview).not.toBeInTheDocument();
  submitDraft();
  const changedReview = await screen.findByRole("dialog", { name: "Review order details" });
  expect(readBody(orderFetch.mock.calls[1][1])).toMatchObject({
    guest: { phone_number: "+84987654321" },
  });

  replaceGuestPhoneByPaste("09876 54321 0");
  expect(changedReview).not.toBeInTheDocument();
  expect(input).toHaveValue("0987654321");
  expect(input).toBeInvalid();
  fireEvent.submit(input.form!);
  expect(orderFetch.mock.calls.map(([path]) => path)).toEqual([quotePath, quotePath]);

  replaceGuestPhoneByPaste("(098) 765-4321");
  expect(input).toBeValid();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  submitDraft();
  await screen.findByRole("dialog", { name: "Review order details" });
  expect(orderFetch.mock.calls.map(([path]) => path)).toEqual([quotePath, quotePath, quotePath]);
});

it.each([
  ["quote", "composition"],
  ["confirmation", "composition"],
  ["quote", "rejected paste"],
  ["confirmation", "rejected paste"],
] as const)(
  "retires pending guest area revalidation before %s when the phone edit is %s",
  async (boundary, edit) => {
    const pending = deferred<Response>();
    const getAreas = vi.fn(async () => Response.json({ data: supportedShippingAreas }));
    const orderFetch = vi.fn(async (path: string, init: RequestInit) =>
      path === quotePath
        ? makeQuote(readBody(init) as StoreOrderQuoteInput)
        : created(readBody(init) as StoreOrderCreateInput, { id: orderId }),
    );
    stubOrderFetch(orderFetch, getAreas);
    render(tree());
    await setupDraft("delivered", "guest");
    if (boundary === "confirmation") {
      submitDraft();
      await screen.findByRole("dialog", { name: "Review order details" });
    }
    getAreas.mockReturnValueOnce(pending.promise);
    if (boundary === "confirmation") await approveQuote();
    else submitDraft();
    expect(getAreas).toHaveBeenCalledTimes(boundary === "confirmation" ? 3 : 2);

    const input = guestPhone();
    if (edit === "composition") {
      fireEvent.compositionStart(input);
      fireEvent.submit(input.form!);
      fireEvent.compositionEnd(input);
    } else {
      replaceGuestPhoneByPaste("+84 901 234 567");
      fireEvent.submit(input.form!);
      replaceGuestPhoneByPaste("0901 234 567");
    }
    expect(input).toHaveValue("0901234567");
    await act(async () => pending.resolve(Response.json({ data: supportedShippingAreas })));
    expect(orderFetch.mock.calls.map(([path]) => path)).toEqual(
      boundary === "confirmation" ? [quotePath] : [],
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(localStorage.getItem(recoverySlot)).toBeNull();
  },
);

it("focuses the required phone on submit and preserves a Backend guest phone error", async () => {
  const orderFetch = vi.fn(async () =>
    Response.json({ guest: { phone_number: ["Rejected by the server."] } }, { status: 400 }),
  );
  stubOrderFetch(orderFetch);
  render(tree());
  await setupDraft("preparing", "guest");
  const input = guestPhone();
  fireEvent.change(input, { target: { value: "" } });
  fireEvent.submit(input.form!);
  expect(orderFetch).not.toHaveBeenCalled();
  expect(input).toHaveFocus();
  expect(input).toHaveAccessibleDescription("Enter a phone number");

  replaceGuestPhoneByPaste("0901 234 567");
  submitDraft();
  // Core's refusal is told in the warning, where the focus lands; the phone only turns red.
  const warning = await screen.findByRole("alert");
  expect(warning).toHaveTextContent("Check the value you entered.");
  await waitFor(() => expect(document.activeElement).toContainElement(warning));
  expect(input).toBeInvalid();
  expect(input).not.toHaveAccessibleDescription("Check the value you entered.");
  expect(orderFetch).toHaveBeenCalledOnce();
  fireEvent.change(input, { target: { value: "0987654321" } });
  expect(input).toBeValid();
});

it("revalidates once on repeated confirmation and replays an uncertain guest request unchanged", async () => {
  const pending = deferred<Response>();
  const getAreas = vi.fn(async () => Response.json({ data: supportedShippingAreas }));
  const orderFetch = vi.fn(async (path: string, init: RequestInit) => {
    const input = readBody(init) as StoreOrderCreateInput;
    if (path === quotePath) return makeQuote(input);
    if (orderFetch.mock.calls.length === 2) return businessError("upstream_timeout", 504);
    return businessError("store_shipping_area_unsupported", 400);
  });
  stubOrderFetch(orderFetch, getAreas);
  render(tree());
  await setupDraft("delivered", "guest");
  submitDraft();
  await screen.findByRole("dialog", { name: "Review order details" });
  getAreas.mockReturnValueOnce(pending.promise);
  await approveQuote();
  expect(getAreas).toHaveBeenCalledTimes(3);
  expect(orderFetch).toHaveBeenCalledOnce();
  await act(async () => pending.resolve(Response.json({ data: supportedShippingAreas })));
  fireEvent.click(await screen.findByRole("button", { name: "Send the same request again" }));
  await waitFor(() => expect(orderFetch).toHaveBeenCalledTimes(3));
  await screen.findByRole("button", { name: "Send the same request again" });
  expect(getAreas).toHaveBeenCalledTimes(3);
  expect(orderFetch.mock.calls[2][1].body).toBe(orderFetch.mock.calls[1][1].body);
  expect(localStorage.getItem(recoverySlot)).not.toBeNull();
});

it.each(["quote", "create"] as const)(
  "refreshes shared areas after a definitive %s rejection and allows selecting another area",
  async (boundary) => {
    let areas = supportedShippingAreas;
    const getAreas = vi.fn(async () => Response.json({ data: areas }));
    const orderFetch = vi.fn(async (path: string, init: RequestInit) => {
      if (path === quotePath && boundary === "create")
        return makeQuote(readBody(init) as StoreOrderQuoteInput);
      if (boundary === "quote") areas = supportedShippingAreas.slice(1);
      return businessError("store_shipping_area_unsupported", 400);
    });
    stubOrderFetch(orderFetch, getAreas);
    render(tree());
    await setupDraft("delivered", "guest");
    submitDraft();
    if (boundary === "create") await approveQuote();

    const province = screen.getByRole("combobox", { name: "Province/City" });
    const ward = screen.getByRole("combobox", { name: "Ward/Commune" });
    await waitFor(() => expect(boundary === "quote" ? province : ward).toBeInvalid());
    await waitFor(() => expect(getAreas).toHaveBeenCalledTimes(boundary === "quote" ? 3 : 4));
    expect(screen.getByRole("textbox", { name: "Detailed address" })).toHaveValue(address.address);
    expect(localStorage.getItem(recoverySlot)).toBeNull();
    fireEvent.click(province);
    const replacement = screen.getByRole("option", { name: "Hà Nội" });
    expect(replacement).toBeVisible();
    if (boundary === "quote") expect(screen.queryByRole("option", { name: "Đắk Lắk" })).toBeNull();
    fireEvent.click(replacement);
    selectOption(ward, "00004");
    await waitFor(() =>
      expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("15.000"),
    );
    orderFetch.mockImplementationOnce(async (_path, init) =>
      makeQuote(
        readBody(init) as StoreOrderQuoteInput,
        { ...address, province_code: "01", ward_code: "00004" },
        45000,
      ),
    );
    submitDraft();
    expect(await screen.findByRole("dialog", { name: "Review order details" })).toBeVisible();
  },
);

it("rechecks the same historical guest address after a rejection without discarding the draft", async () => {
  const restoredAreas = { data: supportedShippingAreas.slice(0, 1) };
  const getAreas = vi.fn(async () => Response.json(restoredAreas));
  const orderFetch = vi.fn(async (_path: string, init: RequestInit) =>
    makeQuote(readBody(init) as StoreOrderQuoteInput),
  );
  orderFetch.mockResolvedValueOnce(businessError("store_shipping_area_unsupported", 400));
  stubOrderFetch(orderFetch, getAreas);
  render(tree());
  await setupDraft("delivered", "guest");
  const ward = screen.getByRole("combobox", { name: "Ward/Commune" });
  submitDraft();
  await waitFor(() => expect(ward).toBeInvalid());
  await waitFor(() => expect(getAreas).toHaveBeenCalledTimes(3));
  expect(ward).toHaveValue("Ward");
  expect(orderFetch).toHaveBeenCalledOnce();

  // The post-rejection refresh still lists the ward. A failed explicit check
  // must not trust that cached result or clear the rejection.
  getAreas.mockResolvedValueOnce(new Response(null, { status: 503 }));
  submitDraft();
  expect(await screen.findByText("Could not load delivery areas.")).toBeVisible();
  expect(ward).toBeInvalid();
  expect(orderFetch).toHaveBeenCalledOnce();

  getAreas.mockResolvedValueOnce(Response.json({ data: [] }));
  submitDraft();
  expect(await screen.findByText("There are no supported shipping areas.")).toBeVisible();
  expect(orderFetch).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  const restored = deferred<Response>();
  const requote = deferred<Response>();
  orderFetch.mockReturnValueOnce(requote.promise);
  getAreas.mockReturnValueOnce(restored.promise);
  submitDraft();
  expect(getAreas).toHaveBeenCalledTimes(6);
  expect(orderFetch).toHaveBeenCalledOnce();
  await act(async () => restored.resolve(Response.json(restoredAreas)));
  await waitFor(() => expect(orderFetch).toHaveBeenCalledTimes(2));
  expect(ward).not.toBeInvalid();
  expect(orderFetch.mock.calls.map(([path]) => path)).toEqual([quotePath, quotePath]);
  const input = readBody(orderFetch.mock.calls[1][1]) as StoreOrderQuoteInput;
  expect(input).toEqual(readBody(orderFetch.mock.calls[0][1]));
  await act(async () => requote.resolve(makeQuote(input)));
  expect(await screen.findByRole("dialog", { name: "Review order details" })).toBeVisible();
  expect(localStorage.getItem(recoverySlot)).toBeNull();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T05:00:00Z"));
  pickedProduct = product;
  savedUserAddress = address;
  refetchSavedAddress.mockReset();
  let pending = Promise.resolve<unknown>(undefined);
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request(_name: string, work: () => unknown) {
        const next = pending.then(work);
        pending = next.catch(() => undefined);
        return next;
      },
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  localStorage.clear();
  Reflect.deleteProperty(navigator, "locks");
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("recovers a committed order after full reload with only scoped transaction metadata", async () => {
  let sent: StoreOrderCreateInput | undefined;
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
    if (path === collection) {
      sent = readBody(init) as StoreOrderCreateInput;
      expect(JSON.parse(localStorage.getItem(recoverySlot) ?? "{}")).toEqual({
        key: sent.idempotency_key,
      });
      return businessError("upstream_timeout", 504);
    }
    if (!sent) throw new Error("Create was not sent");
    expect(path).toBe(`${collection}?creation_key=${sent.idempotency_key}`);
    return created(sent);
  });
  stubOrderFetch(fetcher);
  const first = render(tree());
  await setupDraft("delivered", "guest");
  submitDraft();
  await approveQuote();
  await screen.findByRole("button", { name: "Check result" });
  first.unmount();

  const reloaded = render(tree());
  const check = await screen.findByRole("button", { name: "Check result" });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(
    screen.queryByRole("button", { name: "Send the same request again" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: /Quantity/ })).not.toBeInTheDocument();
  fireEvent.click(check);
  expect(await screen.findByRole("link", { name: "Open order details" })).toHaveAttribute(
    "href",
    `/store-orders/${orderId}`,
  );
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(localStorage.getItem(recoverySlot)).toContain(orderId);
  reloaded.rerender(tree(false, "one", undefined, "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"));
  expect(localStorage.getItem(recoverySlot)).toContain(orderId);
  reloaded.rerender(tree(false, "one", undefined, orderId));
  reloaded.rerender(tree());
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Create order" })).toBeEnabled();
    expect(localStorage.getItem(recoverySlot)).toBeNull();
  });
  reloaded.unmount();
  render(tree(true, "two"));
  expect(screen.queryByRole("button", { name: "Check result" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Create order" })).toBeEnabled();
});

it("keeps the reload form blocked after a 404 and closes only the old key", async () => {
  const key = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  localStorage.setItem(recoverySlot, JSON.stringify({ key }));
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === `${collection}?creation_key=${key}`)
      return businessError("create_receipt_not_found", 404);
    expect(path).toBe(`${collection}/close-creation`);
    expect(readBody(init)).toEqual({ idempotency_key: key });
    return Response.json({
      data: { closed: true },
      meta: {
        action_receipt: { action: "create_store_order", idempotency_key: key, resource_id: null },
      },
    });
  });
  vi.stubGlobal("fetch", fetcher);
  render(tree());
  fireEvent.click(await screen.findByRole("button", { name: "Check result" }));
  expect(await screen.findByText(/may still be processing/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Create order" })).toBeDisabled();
  expect(localStorage.getItem(recoverySlot)).toContain(key);
  fireEvent.click(screen.getByRole("button", { name: "Close previous request" }));
  expect(await screen.findByText(/previous request was closed/i)).toBeVisible();
  expect(localStorage.getItem(recoverySlot)).toBeNull();
  expect(screen.getByRole("button", { name: "Create order" })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("refuses to send from an already reviewed tab when another tab reserves a key first", async () => {
  const key = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    expect(path).toBe(quotePath);
    return makeQuote(readBody(init) as StoreOrderQuoteInput);
  });
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  submitDraft();
  await screen.findByRole("dialog", { name: "Review order details" });
  // Delay the other tab's storage event so this tab must check inside the lock.
  localStorage.setItem(recoverySlot, JSON.stringify({ key }));
  await approveQuote();
  expect(await screen.findByRole("button", { name: "Check result" })).toBeVisible();
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual([quotePath, quotePath]);
  expect(localStorage.getItem(recoverySlot)).toBe(JSON.stringify({ key }));
});

it.each(["corrupt", "unavailable"])(
  "blocks create when recovery storage is %s",
  async (failure) => {
    if (failure === "corrupt")
      localStorage.setItem(recoverySlot, '{"key":"wrong","payload":"private"}');
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    if (failure === "unavailable")
      getItem.mockImplementation(() => {
        throw new Error("storage disabled");
      });
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    try {
      render(tree());
      expect(
        await screen.findByText(
          failure === "corrupt" ? /information is invalid/ : /storage is unavailable/,
        ),
      ).toBeVisible();
      expect(screen.getByRole("button", { name: "Create order" })).toBeDisabled();
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      getItem.mockRestore();
    }
  },
);

it("does not send a create when the browser cannot write its recovery key", async () => {
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    expect(path).toBe(quotePath);
    return makeQuote(readBody(init) as StoreOrderQuoteInput);
  });
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  submitDraft();
  await screen.findByRole("dialog", { name: "Review order details" });
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota exceeded");
  });
  try {
    await approveQuote();
    expect(await screen.findByText(/storage is unavailable/)).toBeVisible();
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual([quotePath, quotePath]);
    expect(screen.getByRole("textbox", { name: /Quantity/ })).toHaveValue("2");
  } finally {
    write.mockRestore();
  }
});

it("keeps the key when the current Admin session changes during recovery", async () => {
  const key = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  localStorage.setItem(recoverySlot, JSON.stringify({ key }));
  const fetcher = vi.fn(async () => businessError("session_changed", 409));
  vi.stubGlobal("fetch", fetcher);
  const previous = render(tree());
  fireEvent.click(await screen.findByRole("button", { name: "Check result" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/permission|allowed|access/i);
  expect(localStorage.getItem(recoverySlot)).toContain(key);
  previous.unmount();
  render(tree());
  expect(await screen.findByRole("button", { name: "Check result" })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([
  ["preparing", "user"],
  ["preparing", "guest"],
  ["delivered", "user"],
  ["delivered", "guest"],
] as const)(
  "quotes and creates a %s order for a %s using the same normalized intent",
  async (status, buyer) => {
    const requests: Array<{ path: string; body: unknown }> = [];
    stubOrderFetch(
      vi.fn(async (path: string, init: RequestInit) => {
        const body = readBody(init);
        requests.push({ path, body });
        if (path === quotePath) return makeQuote(body as StoreOrderQuoteInput);
        return created(body as StoreOrderCreateInput, { id: orderId });
      }),
    );
    render(tree());
    expect(screen.getByRole("heading", { name: "Create order" })).toBeInTheDocument();
    expect(statusSelect()).toHaveValue("Preparing");
    submitDraft();
    expect(requests).toEqual([]);
    await setupDraft(status, buyer);
    if (buyer === "guest") replaceGuestPhoneByPaste("(090) 123-4567");
    submitDraft();
    const dialog = await screen.findByRole("dialog", { name: "Review order details" });
    expect(within(dialog).getByText("12 Nguyen Hue, Ward, Đắk Lắk")).toBeVisible();
    expect(within(dialog).getByText("Quoted Tomato")).toBeVisible();
    expect(within(dialog).getByText("TOMATO-CURRENT · 1.25 kg")).toBeVisible();
    expect(requests).toHaveLength(1);
    await approveQuote();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/store-orders/${orderId}`));
    expect(requests.map(({ path }) => path)).toEqual(
      buyer === "user" ? [quotePath, quotePath, collection] : [quotePath, collection],
    );
    if (buyer === "user") expect(requests[1].body).toEqual(requests[0].body);
    const delivered = status === "delivered";
    expect(requests[0].body).toEqual({
      kind: "recorded",
      initial_status: status,
      locale: "en",
      include_line_snapshot: true,
      placed_at: expect.stringMatching(/^2026-12-05T/),
      ...(delivered
        ? { delivered_at: expect.stringMatching(/^2026-12-05T/) }
        : { delivery_date: adminTodayIso() }),
      ...(buyer === "user" ? { buyer_user_id: userId } : { guest: address }),
      shipping_fee_vnd: "7000",
      lines: [
        {
          product_id: product.id,
          quantity: 2,
          unit_price_vnd: "34000",
          ...(delivered ? {} : { farm_id: farmId }),
          // A system user's waiting order always asks Core about CSA points.
          ...(!delivered && buyer === "user" && { use_quota: false }),
        },
      ],
    });
    expect(requests.at(-1)?.body).toEqual({
      ...(requests[0].body as object),
      confirmation,
      idempotency_key: expect.any(String),
    });
  },
);

it.each([
  [null, null],
  ["34000", "7000"],
  ["0", null],
])("quotes and records unit price %s and delivery fee %s", async (unitPrice, fee) => {
  const expectedPrice = unitPrice ?? product.retail_price_vnd;
  const expectedFee = fee ?? "0";
  const formatter = new Intl.NumberFormat("vi-VN");
  const formattedPrice = formatter.format(BigInt(expectedPrice));
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path.startsWith("/api/backend/admin/store-products?")) {
      return Response.json({
        data: [
          {
            ...product,
            sale_mode: "unit",
            min_order_quantity: 1,
            price_basis_quantity: 1,
            retail_price_vnd: "59000",
          },
        ],
        meta: { page: 1, page_size: 50, total: 1 },
      });
    }
    if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
    return created(readBody(init) as StoreOrderCreateInput, { id: orderId });
  });
  stubOrderFetch(fetcher);
  render(tree());
  selectOrder("delivered", "guest");
  await fillGuestAddress();
  const feeInput = () => screen.getByRole("textbox", { name: /Delivery fee \(VND\)/ });
  const priceInput = (name: string) =>
    screen.getByRole("textbox", { name: `Unit price (VND) · ${name}` });
  const expectTotal = (total: string) => {
    const label = within(screen.getByRole("region", { name: "Payment" })).getByText(
      "Total to record",
    );
    expect(label.nextElementSibling).toHaveTextContent(formatStoreMoney(total, "en"));
  };
  await waitFor(() => expect(feeInput()).toHaveValue("30.000"));
  fireEvent.change(feeInput(), { target: { value: expectedFee } });
  addProduct();
  expect(screen.getByRole("textbox", { name: "Quantity · Tomato" })).toHaveValue("1");
  expect(priceInput("Tomato")).toHaveValue("45.000");
  expectTotal(String(45000 + Number(expectedFee)));

  if (unitPrice !== null) {
    fireEvent.change(priceInput("Tomato"), { target: { value: unitPrice } });
    fireEvent.change(screen.getByRole("textbox", { name: "Quantity · Tomato" }), {
      target: { value: "2" },
    });
    expect(priceInput("Tomato")).toHaveValue(formattedPrice);
    // Moving between statuses keeps what was typed.
    selectOption(statusSelect(), "preparing");
    await waitFor(() => expect(statusSelect()).toHaveValue("Preparing"));
    selectOption(statusSelect(), "delivered");
    await waitFor(() => expect(statusSelect()).toHaveValue("Delivered"));
    expect(priceInput("Tomato")).toHaveValue(formattedPrice);
  }
  addProduct("Basil");
  // A discontinued product has no price to start from: the admin types what was charged.
  expect(priceInput("Basil")).toHaveValue("");
  fireEvent.change(priceInput("Basil"), { target: { value: "12000" } });
  expect(priceInput("Tomato")).toHaveValue(formattedPrice);
  expect(screen.getByRole("textbox", { name: "Quantity · Basil" })).toHaveValue("1");
  expect(feeInput()).toHaveValue(formatter.format(BigInt(expectedFee)));
  const tomatoQuantity = unitPrice === null ? 1 : 2;
  expectTotal(String(Number(expectedPrice) * tomatoQuantity + 12000 + Number(expectedFee)));

  submitDraft();
  await screen.findByRole("dialog", { name: "Review order details" });
  await approveQuote();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/store-orders/${orderId}`));
  expect(
    fetcher.mock.calls
      .filter(([path]) => path === quotePath || path === collection)
      .map(([, init]) => readBody(init)),
  ).toEqual(
    Array.from({ length: 2 }, () =>
      expect.objectContaining({
        shipping_fee_vnd: expectedFee,
        lines: [
          { product_id: product.id, unit_price_vnd: expectedPrice, quantity: tomatoQuantity },
          { product_id: discontinuedProduct.id, unit_price_vnd: "12000", quantity: 1 },
        ],
      }),
    ),
  );
  // Until the page moves on, the shared loading state replaces the form and its old receipt.
  expect(screen.queryByRole("button", { name: "Create another order" })).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: /Quantity/ })).not.toBeInTheDocument();
});

it("abandons an in-flight quote when the draft changes and keeps the draft across locale changes", async () => {
  let finish!: (response: Response) => void;
  let submitted: StoreOrderQuoteInput | undefined;
  let signal: AbortSignal | null | undefined;
  const fetcher = vi.fn((path: string, init: RequestInit) => {
    expect(path).toBe(quotePath);
    submitted = readBody(init) as StoreOrderQuoteInput;
    signal = init.signal;
    return new Promise<Response>((resolve) => (finish = resolve));
  });
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  submitDraft();
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity/ }), { target: { value: "3" } });
  expect(signal?.aborted).toBe(true);
  if (submitted) {
    const quote = makeQuote(submitted);
    await act(async () => finish(quote));
  }
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Chuyển ngôn ngữ" }));
  expect(screen.getByRole("textbox", { name: /Số lượng/ })).toHaveValue("3");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("requires a second confirmation after a price conflict", async () => {
  let writes = 0;
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === quotePath) {
      return makeQuote(
        readBody(init) as StoreOrderQuoteInput,
        address,
        writes === 0 ? 45000 : 47000,
      );
    }
    writes++;
    return writes === 1
      ? businessError("store_requote_required", 409)
      : created(readBody(init) as StoreOrderCreateInput);
  });
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  submitDraft();
  await approveQuote();
  expect(await screen.findByText(/Get a new quote and confirm it again/)).toBeVisible();
  expect(writes).toBe(1);
  expect(screen.getByRole("textbox", { name: /Quantity/ })).toHaveValue("2");
  submitDraft();
  await screen.findByRole("dialog", { name: "Review order details" });
  expect(writes).toBe(1);
  await approveQuote();
  await waitFor(() => expect(router.replace).toHaveBeenCalledOnce());
  expect(writes).toBe(2);
});

it.each([499, 502, 504])(
  "retains the exact intent across remount and an early 404 after HTTP %s",
  async (status) => {
    const bodies: string[] = [];
    const fetcher = vi.fn(async (path: string, init: RequestInit) => {
      if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
      if (init.method === "POST") {
        bodies.push(String(init.body));
        return bodies.length === 1
          ? businessError("upstream_unavailable", status)
          : created(readBody(init) as StoreOrderCreateInput);
      }
      expect(path).toMatch(/\?creation_key=/);
      return businessError("create_receipt_not_found", 404);
    });
    stubOrderFetch(fetcher);
    const view = render(tree());
    await setupDraft();
    submitDraft();
    await approveQuote();
    await screen.findByRole("button", { name: "Check result" });
    view.rerender(tree(false));
    view.rerender(tree());
    fireEvent.click(await screen.findByRole("button", { name: "Check result" }));
    expect(await screen.findByText(/may still be processing/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Create order" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Send the same request again" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledOnce());
    expect(bodies).toEqual([bodies[0], bodies[0]]);
  },
);

it("keeps the receipt across route remount and suppresses completion after a session change", async () => {
  let finish!: (response: Response) => void;
  let request: StoreOrderCreateInput | undefined;
  stubOrderFetch(
    vi.fn((path: string, init: RequestInit) => {
      if (path === quotePath)
        return Promise.resolve(makeQuote(readBody(init) as StoreOrderQuoteInput));
      request = readBody(init) as StoreOrderCreateInput;
      return new Promise<Response>((resolve) => (finish = resolve));
    }),
  );
  const view = render(tree());
  await setupDraft();
  submitDraft();
  await approveQuote();
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  view.rerender(tree(false));
  if (request) {
    const response = created(request, { malformed: true });
    await act(async () => finish(response));
  }
  expect(router.replace).not.toHaveBeenCalled();
  view.rerender(tree());
  expect(await screen.findByRole("link", { name: "Open order details" })).toHaveAttribute(
    "href",
    `/store-orders/${orderId}`,
  );
  expect(router.replace).not.toHaveBeenCalled();
  router.replace.mockClear();
  view.rerender(tree(true, "two"));
  expect(screen.queryByRole("link", { name: "Open order details" })).not.toBeInTheDocument();
  await setupDraft();
  submitDraft();
  await approveQuote();
  await waitFor(() =>
    expect(localStorage.getItem("nfv-admin-store-order-recovery:v1:test-two")).not.toBeNull(),
  );
  view.rerender(tree(true, "three"));
  if (request) {
    const response = created(request);
    await act(async () => finish(response));
  }
  expect(router.replace).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Create order" })).toBeEnabled();
});

it.each([false, true])(
  "restores the rejected draft and error across remount when the page is already open: %s",
  async (openBeforeResponse) => {
    let finish!: (response: Response) => void;
    stubOrderFetch(
      vi.fn((path: string, init: RequestInit) => {
        if (path === quotePath)
          return Promise.resolve(makeQuote(readBody(init) as StoreOrderQuoteInput));
        return new Promise<Response>((resolve) => (finish = resolve));
      }),
    );
    const view = render(tree());
    await setupDraft("delivered", "guest");
    submitDraft();
    await approveQuote();
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    view.rerender(tree(false));
    if (openBeforeResponse) view.rerender(tree());
    await act(async () =>
      finish(Response.json({ lines: [{ quantity: ["Too much."] }] }, { status: 400 })),
    );
    if (!openBeforeResponse) view.rerender(tree());
    const quantity = await screen.findByRole("textbox", { name: /Quantity/ });
    const warning = await screen.findByRole("alert");
    await waitFor(() => expect(document.activeElement).toContainElement(warning));
    expect(quantity).toHaveValue("2");
    expect(quantity).toBeEnabled();
    expect(quantity).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: /Unit price/ })).toHaveValue("34.000");
    expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("7.000");
    expect(router.replace).not.toHaveBeenCalled();
  },
);

it("recovers the matching receipt after an unreadable create response", async () => {
  let sent: StoreOrderCreateInput | undefined;
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
    if (init.method === "POST") {
      sent = readBody(init) as StoreOrderCreateInput;
      return Response.json({ data: null, meta: { action_receipt: { action: "create_product" } } });
    }
    expect(sent).toBeDefined();
    if (!sent) throw new Error("Missing creation request");
    expect(path).toBe(`${collection}?creation_key=${sent.idempotency_key}`);
    return created(sent, null);
  });
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  submitDraft();
  await approveQuote();
  fireEvent.click(await screen.findByRole("button", { name: "Check result" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/store-orders/${orderId}`));
  expect(fetcher.mock.calls.map(([path]) => path.split("?")[0])).toEqual([
    quotePath,
    quotePath,
    collection,
    collection,
  ]);
});

it("checks a conflicting key without treating the other order as this intent", async () => {
  let sent: StoreOrderCreateInput | undefined;
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
    if (init.method === "POST") {
      sent = readBody(init) as StoreOrderCreateInput;
      return businessError("store_idempotency_conflict", 409);
    }
    if (!sent) throw new Error("Missing creation request");
    return created(sent, { id: orderId });
  });
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  submitDraft();
  await approveQuote();
  const check = await screen.findByRole("button", { name: "Check result" });
  expect(
    screen.queryByRole("button", { name: "Send the same request again" }),
  ).not.toBeInTheDocument();
  fireEvent.click(check);
  expect(await screen.findByText(/belongs to another order/)).toBeVisible();
  expect(router.replace).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Create another order" }));
  expect(await screen.findByRole("button", { name: "Create order" })).toBeEnabled();
  expect(fetcher.mock.calls.map(([path]) => path.split("?")[0])).toEqual([
    quotePath,
    quotePath,
    collection,
    collection,
  ]);
});

it("keeps the draft and original key after a remounted retry gets a requote conflict", async () => {
  const bodies: string[] = [];
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
    if (init.method === "POST") {
      bodies.push(String(init.body));
      return bodies.length === 1
        ? businessError("upstream_timeout", 504)
        : businessError("store_requote_required", 409);
    }
    return created(JSON.parse(bodies[0]) as StoreOrderCreateInput, { id: orderId });
  });
  stubOrderFetch(fetcher);
  const view = render(tree());
  await setupDraft();
  submitDraft();
  await approveQuote();
  await screen.findByRole("button", { name: "Check result" });
  view.rerender(tree(false));
  view.rerender(tree());
  expect(screen.getByRole("textbox", { name: /Quantity/ })).toHaveValue("2");
  fireEvent.click(await screen.findByRole("button", { name: "Send the same request again" }));
  expect(await screen.findByText(/original result is still unknown/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Create order" })).toBeDisabled();
  expect(bodies).toEqual([bodies[0], bodies[0]]);
  fireEvent.click(screen.getByRole("button", { name: "Check result" }));
  await waitFor(() => expect(router.replace).toHaveBeenCalledOnce());
});

it.each([
  { name: /Quantity/, original: "2", corrected: "3", payload: { quantity: 3 } },
  {
    name: /Unit price/,
    original: "34000",
    corrected: "35000",
    payload: { unit_price_vnd: "35000" },
  },
  { name: /Delivery fee \(VND\)/, original: "7000", corrected: "8000" },
  {
    name: /Weight \(kg\)/,
    original: "2",
    corrected: "0.535",
    weight: true,
    payload: { quantity: 535, sale_mode: "weight" },
  },
  {
    name: /Price per kg/,
    original: "34000",
    corrected: "35000",
    weight: true,
    payload: { unit_price_vnd: "35000", sale_mode: "weight" },
  },
])(
  "blocks quoting after invalid paste until $name is corrected",
  async ({ name, original, corrected, weight, payload }) => {
    if (weight) pickWeightProduct(2000);
    const fetcher = vi.fn(async (_path: string, init: RequestInit) =>
      makeQuote(readBody(init) as StoreOrderQuoteInput),
    );
    stubOrderFetch(fetcher);
    render(tree());
    await setupDraft("delivered", "guest");
    const input = screen.getByRole<HTMLInputElement>("textbox", { name });
    fireEvent.focus(input);
    input.select();
    fireEvent.paste(input, { clipboardData: { getData: () => "34\n000" } });
    expect(input).toHaveValue(original);
    expect(input).toHaveAttribute("aria-invalid", "true");
    fireEvent.blur(input);
    submitDraft();
    expect(input).toHaveFocus();
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue("");
    submitDraft();
    expect(fetcher).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(input, { target: { value: corrected } });
    expect(input).toHaveValue(corrected);
    expect(input).not.toHaveAttribute("aria-invalid", "true");
    submitDraft();
    expect(await screen.findByRole("dialog", { name: "Review order details" })).toBeVisible();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(readBody(fetcher.mock.calls[0][1])).toMatchObject(
      payload ? { lines: [payload] } : { shipping_fee_vnd: "8000" },
    );
  },
);

it("restores focus after closing the confirmation and moves it to recovery when needed", async () => {
  stubOrderFetch(
    vi.fn(async (path: string, init: RequestInit) =>
      path === quotePath
        ? makeQuote(readBody(init) as StoreOrderQuoteInput)
        : businessError("upstream_timeout", 504),
    ),
  );
  render(tree());
  await setupDraft();
  const submitButton = screen.getByRole("button", { name: "Create order" });
  submitButton.focus();
  submitDraft();
  const dialog = await screen.findByRole("dialog", { name: "Review order details" });
  within(dialog).getByRole("button", { name: "Cancel" }).focus();
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(submitButton).toHaveFocus());
  submitDraft();
  await approveQuote();
  const recovery = await screen.findByRole("button", { name: "Check result" });
  expect(document.activeElement).toContainElement(recovery);
});

it("focuses the first invalid control, then tells Core's refusal in the warning and reddens the product row", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ lines: [{ quantity: ["Too much."] }] }, { status: 400 }),
  );
  stubOrderFetch(fetcher);
  render(tree());
  submitDraft();
  expect(screen.getByRole("textbox", { name: "Delivery date" })).toHaveFocus();
  await setupDraft();
  submitDraft();
  const quantity = screen.getByRole("textbox", { name: /Quantity/ });
  const warning = await screen.findByRole("alert");
  await waitFor(() => expect(document.activeElement).toContainElement(warning));
  expect(quantity).toHaveAttribute("aria-invalid", "true");
  expect(quantity).toHaveValue("2");
});

it("keeps Core's refusal in the warning, with its field red, until that field is edited", async () => {
  stubOrderFetch(
    vi.fn(async () => Response.json({ lines: [{ quantity: ["Too much."] }] }, { status: 400 })),
  );
  render(tree());
  await setupDraft();
  submitDraft();
  const quantity = screen.getByRole("textbox", { name: /Quantity/ });
  const words = "Check the quantity.";
  expect((await screen.findByText(words)).closest('[role="alert"]')).not.toBeNull();
  expect(quantity).toBeInvalid();
  // The words stay once, in the warning, not under the field as well.
  expect(screen.getAllByText(words)).toHaveLength(1);
  // Editing something else leaves the refusal standing.
  fireEvent.change(screen.getByRole("textbox", { name: /Unit price/ }), {
    target: { value: "35000" },
  });
  expect(screen.getByText(words)).toBeVisible();
  expect(quantity).toBeInvalid();
  // Editing the field it concerns takes both away.
  fireEvent.change(quantity, { target: { value: "3" } });
  expect(screen.queryByText(words)).not.toBeInTheDocument();
  expect(quantity).toBeValid();
});

it("maps a changed product to its row and keeps the row error until the line is fixed", async () => {
  const fetcher = vi.fn(async (path: string) => {
    expect(path).toBe(quotePath);
    return Response.json(
      { errors: [{ code: "store_product_changed", context: { product_ids: [product.id] } }] },
      { status: 400 },
    );
  });
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft("delivered", "guest");
  submitDraft();
  const message = /cannot be used for the selected status/i;
  expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
  await waitFor(() => expect(document.activeElement).toHaveTextContent(message));
  expect(fetcher).toHaveBeenCalledOnce();
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity/ }), { target: { value: "3" } });
  expect(screen.getAllByText(message).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button", { name: /Remove Tomato/ }));
  expect(screen.queryByText(message)).not.toBeInTheDocument();
});

it("fills in the Backend's Farm and delivery fee, then clears Farms when the order is already delivered", async () => {
  stubOrderFetch(vi.fn(async () => Response.json({}, { status: 500 })));
  render(tree());
  selectOrder("preparing", "user");
  addProduct();
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("30.000"),
  );
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: /Farm · / })).toHaveValue("Farm A · 10 left"),
  );
  expect(statusSelect()).toHaveValue("Preparing");
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity/ }), { target: { value: "4" } });
  selectOption(statusSelect(), "delivered");
  expect(screen.queryByRole("combobox", { name: /Farm · / })).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: /Quantity/ })).toHaveValue("4");
  expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("30.000");
});

it("drops the suggested delivery fee of the previous buyer instead of sending it for the next one", async () => {
  const fetcher = vi.fn();
  stubOrderFetch(fetcher);
  render(tree());
  selectOrder("preparing", "user");
  addProduct();
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("30.000"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Choose guest" }));
  expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("");
  submitDraft();
  expect(fetcher).not.toHaveBeenCalled();
});

it("ignores a delivery fee proposed for an address the Admin has already left", async () => {
  const first = deferred<Response>();
  const second = deferred<Response>();
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    if (path.startsWith(shippingAreasPath))
      return Promise.resolve(Response.json({ data: supportedShippingAreas }));
    if (path !== shippingQuotePath) throw new Error(`Unexpected request: ${path}`);
    const { ward_code } = readBody(init) as typeof address;
    return ward_code === "00004" ? second.promise : first.promise;
  });
  render(tree());
  selectOrder("delivered", "guest");
  await fillGuestAddress();
  // The first proposal is still on its way when the Admin moves to another ward.
  selectOption(screen.getByRole("combobox", { name: "Province/City" }), "01");
  selectOption(screen.getByRole("combobox", { name: "Ward/Commune" }), "00004");
  await act(async () =>
    first.resolve(Response.json({ data: { supported: true, shipping_fee_vnd: "30000" } })),
  );
  const fee = screen.getByRole("textbox", { name: /Delivery fee/i });
  expect(fee).toHaveValue("");
  await act(async () =>
    second.resolve(Response.json({ data: { supported: true, shipping_fee_vnd: "15000" } })),
  );
  await waitFor(() => expect(fee).toHaveValue("15.000"));
});

it.each([false, true])(
  "refreshes the fee and closes a review when the selected user's saved ward changes (manual=%s)",
  async (manual) => {
    stubOrderFetch(async (path, init) => {
      if (path !== quotePath) throw new Error(`Unexpected request: ${path}`);
      return makeQuote(readBody(init) as StoreOrderQuoteInput, savedUserAddress);
    });
    const view = render(tree());
    selectOrder("delivered", "user");
    addProduct();
    const fee = () => screen.getByRole("textbox", { name: /Delivery fee/i });
    await waitFor(() => expect(fee()).toHaveValue("30.000"));
    if (manual) fireEvent.change(fee(), { target: { value: "7000" } });
    submitDraft();
    await screen.findByRole("dialog", { name: "Review order details" });

    savedUserAddress = { ...address, province_code: "01", ward_code: "00004" };
    view.rerender(tree());

    await waitFor(() => expect(fee()).toHaveValue("15.000"));
    expect(screen.queryByRole("dialog", { name: "Review order details" })).not.toBeInTheDocument();
    submitDraft();
    expect(await screen.findByRole("dialog", { name: "Review order details" })).toBeVisible();
  },
);

it.each(["address before review", "address", "fee", "guest fee", "manual fee"])(
  "checks for changes at final confirmation with a changed %s",
  async (kind) => {
    let coreAddress = address;
    let coreFee = "30000";
    const newAddress = {
      ...address,
      province_code: "01",
      ward_code: "00004",
      address: "New street",
    };
    const guest = kind === "guest fee";
    const write = vi.fn((input: StoreOrderCreateInput) => created(input, { id: orderId }));
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (path.startsWith(shippingAreasPath))
        return Response.json({ data: supportedShippingAreas });
      if (path === shippingQuotePath)
        return Response.json({ data: { supported: true, shipping_fee_vnd: coreFee } });
      if (path === quotePath)
        return makeQuote(readBody(init) as StoreOrderQuoteInput, coreAddress, 45000, coreFee);
      if (path === collection) return write(readBody(init) as StoreOrderCreateInput);
      throw new Error(`Unexpected request: ${path}`);
    });
    const view = render(tree());
    refetchSavedAddress.mockImplementation(async () => {
      savedUserAddress = coreAddress;
      view.rerender(tree());
    });
    selectOrder("delivered", guest ? "guest" : "user");
    if (guest) await fillGuestAddress();
    addProduct();
    const fee = () => screen.getByRole("textbox", { name: /Delivery fee/i });
    await waitFor(() => expect(fee()).toHaveValue("30.000"));
    if (kind === "manual fee") fireEvent.change(fee(), { target: { value: "7000" } });
    if (kind === "address before review") {
      coreAddress = newAddress;
      coreFee = "15000";
    }
    submitDraft();
    await screen.findByRole("dialog", { name: "Review order details" });

    if (kind === "address") coreAddress = newAddress;
    coreFee = "15000";
    await approveQuote();

    if (kind === "manual fee") {
      await waitFor(() => expect(write).toHaveBeenCalledOnce());
      expect(write.mock.calls[0][0].shipping_fee_vnd).toBe("7000");
      return;
    }
    const notice = await screen.findByRole("dialog", {
      name: kind.startsWith("address") ? "Delivery address changed" : "Delivery fee changed",
    });
    expect(write).not.toHaveBeenCalled();
    expect(refetchSavedAddress).not.toHaveBeenCalled();
    fireEvent.click(within(notice).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(fee()).toHaveValue("15.000"));
    expect(refetchSavedAddress).toHaveBeenCalledTimes(guest ? 0 : 1);
    submitDraft();
    await approveQuote();
    await waitFor(() => expect(write).toHaveBeenCalledOnce());
    expect(write.mock.calls[0][0].shipping_fee_vnd).toBe("15000");
  },
);

it("sends the internal note", async () => {
  const fetcher = vi.fn(async (_path: string, init: RequestInit) =>
    makeQuote(readBody(init) as StoreOrderQuoteInput),
  );
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  fireEvent.change(screen.getByRole("textbox", { name: "Internal note" }), {
    target: { value: "Phone order" },
  });
  submitDraft();
  await screen.findByRole("dialog", { name: "Review order details" });
  expect(readBody(fetcher.mock.calls[0][1])).toMatchObject({ admin_note: "Phone order" });
});

it("sends the order note and shows it, with who can read it, in the review", async () => {
  const fetcher = vi.fn(async (_path: string, init: RequestInit) =>
    makeQuote(readBody(init) as StoreOrderQuoteInput),
  );
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  expect(screen.getByText("0/120")).toBeVisible();
  fireEvent.change(screen.getByRole("textbox", { name: /Order note/ }), {
    target: { value: "Deliver after 5pm" },
  });
  expect(screen.getByText("17/120")).toBeVisible();
  const internal = screen.getByRole("textbox", { name: "Internal note" });
  expect(screen.getByText("0/500")).toBeVisible();
  fireEvent.change(internal, { target: { value: "Phone order" } });
  expect(screen.getByText("11/500")).toBeVisible();
  expect(internal).toHaveAccessibleDescription("11/500");
  submitDraft();
  const review = await screen.findByRole("dialog", { name: "Review order details" });
  expect(readBody(fetcher.mock.calls[0][1])).toMatchObject({
    customer_note: "Deliver after 5pm",
    admin_note: "Phone order",
  });
  expect(within(review).getByText("Order note").parentElement).toHaveTextContent(
    "Deliver after 5pm",
  );
  expect(within(review).getByText("Internal note").parentElement).toHaveTextContent("Phone order");
});

it("sends the discount code of a system user and shows what it takes off in the review", async () => {
  const fetcher = vi.fn(async (_path: string, init: RequestInit) =>
    makeQuote(readBody(init) as StoreOrderQuoteInput),
  );
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  fireEvent.change(screen.getByRole("textbox", { name: "Discount code" }), {
    target: { value: "sale10" },
  });
  submitDraft();
  const review = await screen.findByRole("dialog", { name: "Review order details" });
  expect(readBody(fetcher.mock.calls[0][1])).toMatchObject({ coupon_code: "SALE10" });
  // 2 × 34,000 of goods: 10% off takes 6,800, and 7,000 of delivery is added back.
  expect(within(review).getByText("Code: SALE10")).toBeVisible();
  expect(review).toHaveTextContent(`−${formatStoreMoney("6800", "en")}`);
  expect(review).toHaveTextContent(formatStoreMoney("68200", "en"));
});

it("offers no discount code for a guest or a delivered order", async () => {
  stubOrderFetch(vi.fn());
  render(tree());
  await setupDraft("preparing", "guest");
  expect(screen.queryByRole("textbox", { name: "Discount code" })).not.toBeInTheDocument();
  cleanup();
  render(tree());
  await setupDraft("delivered");
  expect(screen.queryByRole("textbox", { name: "Discount code" })).not.toBeInTheDocument();
});

it("tells the refusal of a code in the warning and only turns its field red", async () => {
  stubOrderFetch(vi.fn(async () => businessError("coupon_usage_exhausted", 400)));
  render(tree());
  await setupDraft();
  const field = screen.getByRole("textbox", { name: "Discount code" });
  fireEvent.change(field, { target: { value: "SALE10" } });
  submitDraft();
  // One place carries the words: the warning above the form, never a second line by the field.
  const message = await screen.findByText("This voucher has no uses remaining.");
  expect(message.closest('[role="alert"]')).not.toBeNull();
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(screen.queryByRole("dialog", { name: "Review order details" })).not.toBeInTheDocument();
  fireEvent.change(field, { target: { value: "SALE20" } });
  expect(field).not.toHaveAttribute("aria-invalid", "true");
});

it("blocks an order note over 120 characters under its own field", async () => {
  stubOrderFetch(vi.fn());
  render(tree());
  await setupDraft();
  fireEvent.change(screen.getByRole("textbox", { name: /Order note/ }), {
    target: { value: "a".repeat(121) },
  });
  submitDraft();
  expect(await screen.findByText("Order note must be 120 characters or fewer.")).toBeVisible();
  expect(screen.queryByRole("dialog", { name: "Review order details" })).not.toBeInTheDocument();
});

it("restores the draft only when Backend confirms that an unknown request was closed", async () => {
  let sent: StoreOrderCreateInput | undefined;
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
    if (path === collection) {
      sent = readBody(init) as StoreOrderCreateInput;
      return businessError("upstream_timeout", 504);
    }
    expect(path).toBe(`${collection}/close-creation`);
    expect(readBody(init)).toEqual({ idempotency_key: sent?.idempotency_key });
    return Response.json({
      data: { closed: true },
      meta: {
        action_receipt: {
          action: "create_store_order",
          idempotency_key: sent?.idempotency_key,
          resource_id: null,
        },
      },
    });
  });
  stubOrderFetch(fetcher);
  render(tree());
  await setupDraft();
  submitDraft();
  await approveQuote();
  fireEvent.click(await screen.findByRole("button", { name: "Close request and edit" }));
  expect(await screen.findByText(/previous request was closed/i)).toBeVisible();
  const quantity = screen.getByRole("textbox", { name: /Quantity/ });
  expect(quantity).toHaveValue("2");
  expect(quantity).toBeEnabled();
  expect(screen.getByRole("button", { name: "Create order" })).toBeEnabled();
  expect(router.replace).not.toHaveBeenCalled();
});

it.each(["unit", "weight"] as const)(
  "blocks a rejected keyboard edit before quoting %s",
  async (mode) => {
    const weight = mode === "weight";
    if (weight) pickWeightProduct(2000);
    const fetcher = vi.fn(async (_path: string, init: RequestInit) =>
      makeQuote(readBody(init) as StoreOrderQuoteInput),
    );
    stubOrderFetch(fetcher);
    render(tree());
    await setupDraft("delivered");
    const input = screen.getByRole<HTMLInputElement>("textbox", {
      name: weight ? /Weight/ : /Quantity/,
    });
    if (weight) fireEvent.change(input, { target: { value: "0.535" } });
    fireEvent.focus(input);
    if (weight) input.setSelectionRange(input.value.length, input.value.length);
    else input.select();
    expect(fireEvent.keyDown(input, { key: weight ? "9" : "0" })).toBe(false);
    expect(input).toHaveAttribute("aria-invalid", "true");
    submitDraft();
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: weight ? "0.536" : "3" } });
    submitDraft();
    expect(await screen.findByRole("dialog", { name: "Review order details" })).toBeVisible();
    expect(readBody(fetcher.mock.calls[0][1])).toMatchObject({
      lines: [{ quantity: weight ? 536 : 3 }],
    });
  },
);

function pickWeightProduct(available: number) {
  pickedProduct = {
    ...product,
    sale_mode: "weight",
    min_order_quantity: 500,
    price_basis_quantity: 1000,
    available_quantity: available,
    max_order_quantity: available,
  };
}

it.each([
  {
    code: "store_quantity_invalid",
    context: { product_id: product.id, sale_mode: "weight", min_order_quantity: 600 },
  },
  { code: "validation_error", fields: { lines: [{ quantity: ["invalid"] }] } },
])("uses kilogram guidance for weight quote rejection $code", async (error) => {
  pickWeightProduct(2000);
  stubOrderFetch(async () => Response.json({ errors: [error] }, { status: 400 }));
  render(tree());
  await setupDraft("delivered");
  submitDraft();
  const message = await screen.findByText(/Enter a valid weight in kg/);
  const weight = screen.getByRole("textbox", { name: /Weight/ });
  expect(message.closest('[role="alert"]')).not.toBeNull();
  expect(weight).toBeInvalid();
  expect(weight).not.toHaveAccessibleDescription(/Enter a valid weight in kg/);
  expect(screen.queryByText("Check the quantity.")).not.toBeInTheDocument();
});

it("lists Farms as soon as a Product has a quantity, before the buyer and delivery date", async () => {
  const requests: string[] = [];
  stubOrderFetch(async (path) => {
    requests.push(path);
    return Response.json({ data: [] });
  });
  render(tree());
  addProduct();
  expect(screen.getByRole("textbox", { name: "Delivery date" })).toHaveValue("");
  const farm = screen.getByRole("combobox", { name: /Farm · / });
  await waitFor(() => expect(farm).toBeEnabled());
  await waitFor(() => expect(farm).toHaveValue("Farm A · 10 left"));
  expect(requests).not.toContain(quotePath);
});

it.each([5, 11])("checks the selected Farm when the quantity changes to %s", async (quantity) => {
  const otherFarm = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const updatedFarms = deferred<Response>();
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path === farmOptionsPath) {
      const { lines } = readBody(init) as { lines: { product_id: string; quantity: number }[] };
      if (lines[0].quantity === quantity) return updatedFarms.promise;
      return farmOptions(init);
    }
    if (path === shippingQuotePath)
      return Response.json({ data: { supported: true, shipping_fee_vnd: "30000" } });
    if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
    return Response.json({ data: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(tree());
  selectOrder("preparing", "user");
  addProduct();
  const farm = screen.getByRole("combobox", { name: /Farm · / });
  await waitFor(() => expect(farm).toHaveValue("Farm A · 10 left"));
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: /Delivery fee/i })).toHaveValue("30.000"),
  );

  fireEvent.change(screen.getByRole("textbox", { name: /Quantity/ }), {
    target: { value: String(quantity) },
  });
  expect(farm).toBeDisabled();
  submitDraft();
  expect(fetcher.mock.calls.some(([path]) => path === quotePath)).toBe(false);
  await waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([path, init]) =>
          path === farmOptionsPath &&
          (readBody(init) as { lines: { quantity: number }[] }).lines[0].quantity === quantity,
      ),
    ).toBe(true),
  );
  await act(async () => {
    updatedFarms.resolve(
      Response.json({
        data: {
          lines: [
            {
              product_id: product.id,
              farms: [
                { farm_id: farmId, farm_name: "Farm A", available_quantity: 9 },
                { farm_id: otherFarm, farm_name: "Farm B", available_quantity: 20 },
              ],
              suggested_farm_id: otherFarm,
              ...noPoints,
            },
          ],
        },
      }),
    );
  });
  if (quantity === 11) {
    expect(await screen.findByText("Farm A has 9 left. This order needs 11.")).toBeVisible();
    expect(farm).toHaveValue("");
    submitDraft();
    expect(fetcher.mock.calls.some(([path]) => path === quotePath)).toBe(false);
    selectOption(farm, otherFarm);
    expect(farm).toHaveValue("Farm B · 20 left");
  } else {
    await waitFor(() => expect(farm).toHaveValue("Farm A · 9 left"));
  }
  submitDraft();
  expect(await screen.findByRole("dialog", { name: "Review order details" })).toBeVisible();
  const reviewRequest = fetcher.mock.calls.find(([path]) => path === quotePath);
  expect(readBody(reviewRequest?.[1])).toMatchObject({
    lines: [{ quantity, farm_id: quantity === 11 ? otherFarm : farmId }],
  });
});

it("shows a product-specific Farm options error only on the affected row", async () => {
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === farmOptionsPath) {
      return Response.json(
        { errors: [{ code: "store_product_changed", context: { product_ids: [product.id] } }] },
        { status: 400 },
      );
    }
    return Response.json({ data: [] });
  });
  render(tree());
  addProduct();
  pickedProduct = { ...discontinuedProduct, status: "active" };
  addProduct();
  const message = "This product cannot be used for the selected status.";
  const tomato = screen.getByRole("listitem", { name: "Tomato" });
  const basil = screen.getByRole("listitem", { name: "Basil" });
  expect(await within(tomato).findByText(message)).toBeVisible();
  expect(within(basil).queryByText(message)).not.toBeInTheDocument();
});

it("retries a failed Farm options read without changing the draft", async () => {
  let farmReads = 0;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path === farmOptionsPath) {
      return ++farmReads === 1 ? businessError("upstream_unavailable", 503) : farmOptions(init);
    }
    return Response.json({ data: [] });
  });
  render(tree());
  addProduct();
  const quantity = screen.getByRole("textbox", { name: /Quantity/ });
  fireEvent.change(quantity, { target: { value: "3" } });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: /Farm · / })).toHaveValue("Farm A · 10 left"),
  );
  expect(quantity).toHaveValue("3");
  expect(farmReads).toBe(2);
});

it.each(["quote", "confirm", "create"] as const)(
  "refreshes the Farm options when the %s rejects the selected stock source",
  async (rejectionStage) => {
    const otherFarm = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const refreshed = deferred<Response>();
    let farmReads = 0;
    let stockChanged = false;
    const writes: StoreOrderCreateInput[] = [];
    const rejectFarm = (code: string, context: Record<string, unknown>) =>
      Response.json(
        { errors: [{ code, context: { product_id: product.id, ...context } }] },
        { status: 409 },
      );
    function options(availableA: number, availableB: number, suggested: string) {
      return Response.json({
        data: {
          lines: [
            {
              product_id: product.id,
              farms: [
                { farm_id: farmId, farm_name: "Farm A", available_quantity: availableA },
                { farm_id: otherFarm, farm_name: "Farm B", available_quantity: availableB },
              ],
              suggested_farm_id: suggested,
              ...noPoints,
            },
          ],
        },
      });
    }
    vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
      if (path === shippingQuotePath)
        return Response.json({ data: { supported: true, shipping_fee_vnd: "30000" } });
      if (path === farmOptionsPath)
        return ++farmReads === 1 ? options(10, 1, farmId) : refreshed.promise;
      if (path === quotePath) {
        const input = readBody(init) as StoreOrderQuoteInput;
        if (stockChanged && rejectionStage !== "create" && input.lines[0].farm_id === farmId) {
          return rejectionStage === "quote"
            ? rejectFarm("store_stock_changed", { available_quantity: 1 })
            : rejectFarm("store_farm_invalid", { farm_id: farmId });
        }
        return makeQuote(input);
      }
      if (path === collection) {
        const input = readBody(init) as StoreOrderCreateInput;
        writes.push(input);
        if (stockChanged && rejectionStage === "create" && input.lines[0].farm_id === farmId)
          return rejectFarm("store_requote_required", { reason: "stock_changed" });
        return created(input, { id: orderId });
      }
      return Response.json({ data: [] });
    });
    render(tree());
    await setupDraft();
    if (rejectionStage === "quote") {
      stockChanged = true;
      submitDraft();
    } else {
      submitDraft();
      await screen.findByRole("dialog", { name: "Review order details" });
      stockChanged = true;
      await approveQuote();
    }
    await waitFor(() => expect(farmReads).toBe(2));
    expect(screen.getByRole("button", { name: "Create order" })).toBeDisabled();
    await act(async () => refreshed.resolve(options(1, 10, otherFarm)));

    const farm = screen.getByRole("combobox", { name: /Farm · / });
    await waitFor(() => expect(farm).toHaveValue(""));
    selectOption(farm, otherFarm);
    expect(farm).toHaveValue("Farm B · 10 left");
    expect(screen.getByRole("textbox", { name: /Quantity/ })).toHaveValue("2");
    submitDraft();
    await approveQuote();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/store-orders/${orderId}`));
    expect(writes.at(-1)?.lines[0]).toMatchObject({ farm_id: otherFarm, quantity: 2 });
    if (rejectionStage === "create") {
      expect(writes).toHaveLength(2);
      expect(writes[0].idempotency_key).not.toBe(writes[1].idempotency_key);
    }
  },
);

it.each([403, 503])("keeps a rejected Farm out of review after a %i lookup", async (status) => {
  let farmReads = 0;
  const quotes: StoreOrderQuoteInput[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path.startsWith(shippingAreasPath)) return Response.json({ data: supportedShippingAreas });
    if (path === shippingQuotePath)
      return Response.json({ data: { supported: true, shipping_fee_vnd: "30000" } });
    if (path === farmOptionsPath) {
      farmReads += 1;
      if (farmReads === 2)
        return businessError(status === 403 ? "forbidden" : "upstream_unavailable", status);
      return farmOptions(init);
    }
    if (path === quotePath) {
      const input = readBody(init) as StoreOrderQuoteInput;
      quotes.push(input);
      return quotes.length === 1 ? businessError("store_stock_changed", 409) : makeQuote(input);
    }
    return Response.json({ data: [] });
  });
  render(tree());
  await setupDraft("preparing", "guest");
  const submit = screen.getByRole<HTMLButtonElement>("button", { name: "Create order" });
  fireEvent.click(submit);
  if (status === 403) {
    expect(
      await screen.findByText("This account is not allowed to perform this action."),
    ).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Detailed address" })).not.toBeInTheDocument();
    expect(submit).not.toBeInTheDocument();
    expect(quotes).toHaveLength(1);
    return;
  }
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(submit).toBeDisabled();
  fireEvent.submit(submit.form!);
  expect(quotes).toHaveLength(1);
  fireEvent.click(retry);
  await waitFor(() => expect(submit).toBeEnabled());
  expect(screen.getByRole("textbox", { name: "Detailed address" })).toHaveValue(address.address);
  fireEvent.click(submit);
  await screen.findByRole("dialog", { name: "Review order details" });
  expect(quotes).toHaveLength(2);
  expect(quotes[1].lines[0]).toMatchObject({ farm_id: farmId, quantity: 2 });
});

it("refreshes Farm options when the Vietnam selling day changes", async () => {
  vi.setSystemTime(new Date("2026-12-05T16:59:30Z"));
  const fetcher = vi.fn(async (path: string, init: RequestInit) => {
    if (path !== farmOptionsPath) return Response.json({ data: [] });
    if (adminTodayIso() === "2026-12-05") return farmOptions(init);
    return Response.json({
      data: { lines: [{ product_id: product.id, farms: [], suggested_farm_id: null }] },
    });
  });
  vi.stubGlobal("fetch", fetcher);
  render(tree());
  addProduct();
  const farm = screen.getByRole("combobox", { name: /Farm · / });
  await waitFor(() => expect(farm).toHaveValue("Farm A · 10 left"));
  await act(async () => {
    vi.setSystemTime(new Date("2026-12-05T17:00:30Z"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await waitFor(() =>
    expect(fetcher.mock.calls.filter(([path]) => path === farmOptionsPath)).toHaveLength(2),
  );
  await waitFor(() => expect(farm).toHaveValue(""));
  expect(farm).toHaveAttribute("placeholder", "No Farm has stock for this product.");
});

it("pays the covered units of a ticked line in CSA points", async () => {
  pointUnits = 1;
  const bodies: StoreOrderCreateInput[] = [];
  stubOrderFetch(async (path, init) => {
    const body = readBody(init) as StoreOrderCreateInput;
    if (path === quotePath) return makeQuote(body);
    bodies.push(body);
    return created(body);
  });
  render(tree());
  await setupDraft();
  const points = await screen.findByRole("checkbox", { name: "Use CSA points · Tomato" });
  expect(points).not.toBeChecked();

  fireEvent.click(points);
  await screen.findByText(/^1 items use 2 points · /);
  expect(screen.getByRole("checkbox", { name: "Use CSA points · Tomato" })).toBeChecked();
  // One of two units is left to pay: 34,000 and the 7,000 fee.
  expect(screen.getByText(formatStoreMoney("41000", "en"))).toBeInTheDocument();

  submitDraft();
  const dialog = await screen.findByRole("dialog", { name: "Review order details" });
  expect(within(dialog).getByText("1 items use 2 points")).toBeInTheDocument();
  await approveQuote();
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0].lines[0].use_quota).toBe(true);
});

it("offers no CSA points when the buyer's package does not cover the product", async () => {
  stubOrderFetch(vi.fn(async () => Response.json({}, { status: 500 })));
  render(tree());
  await setupDraft();
  expect(screen.queryByRole("checkbox", { name: /Use CSA points/ })).not.toBeInTheDocument();
});

it("unticks CSA points when the recipient changes", async () => {
  pointUnits = 5;
  stubOrderFetch(vi.fn(async () => Response.json({}, { status: 500 })));
  render(tree());
  await setupDraft();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Use CSA points · Tomato" }));

  fireEvent.click(screen.getByRole("button", { name: "Choose guest" }));
  expect(screen.queryByRole("checkbox", { name: /Use CSA points/ })).not.toBeInTheDocument();
});

it("spells out what points pay and what is left in cash", async () => {
  pointUnits = 1;
  stubOrderFetch(vi.fn(async () => Response.json({}, { status: 500 })));
  render(tree());
  await setupDraft();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Use CSA points · Tomato" }));
  const price = formatStoreMoney("34000", "en");
  await screen.findByText(`1 items use 2 points · 1 × ${price} = ${price} to pay`);

  pointUnits = 5;
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity/ }), { target: { value: "3" } });
  await screen.findByText("3 items use 6 points · nothing to pay");
  // The price stays editable: cash returns to it when points no longer cover the line.
  expect(screen.getByRole("textbox", { name: /Unit price/ })).toBeEnabled();
});

it("says a ticked product the package no longer covers cannot use points", async () => {
  pointUnits = 5;
  stubOrderFetch(vi.fn(async () => Response.json({}, { status: 500 })));
  render(tree());
  await setupDraft();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Use CSA points · Tomato" }));
  await screen.findByText("2 items use 4 points · nothing to pay");

  pointUnits = null;
  fireEvent.change(screen.getByRole("textbox", { name: /Quantity/ }), { target: { value: "3" } });
  await screen.findByText(/^Points cannot be used · 3 × /);
  // The tick stays reachable, so the Admin can clear it.
  expect(screen.getByRole("checkbox", { name: "Use CSA points · Tomato" })).toBeChecked();
});

it.each([true, false])(
  "asks Core to save the guest only on creation (ticked: %s)",
  async (ticked) => {
    const orderFetch = vi.fn(async (path: string, init: RequestInit) => {
      if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
      return created(readBody(init) as StoreOrderCreateInput, { id: orderId });
    });
    stubOrderFetch(orderFetch);
    render(tree());
    await setupDraft("preparing", "guest");
    const save = await screen.findByRole("checkbox", { name: "Save to the list" });
    if (ticked) fireEvent.click(save);
    submitDraft();
    await approveQuote();
    await waitFor(() => expect(orderFetch.mock.calls.at(-1)?.[0]).not.toBe(quotePath));
    const bodies = orderFetch.mock.calls.map(([path, init]) => ({
      quote: path === quotePath,
      flag: (readBody(init) as StoreOrderCreateInput).save_guest_contact,
    }));
    expect(bodies.filter((body) => body.quote).every((body) => body.flag === undefined)).toBe(true);
    expect(bodies.at(-1)).toEqual({ quote: false, flag: ticked ? true : undefined });
  },
);

it("keeps the review being loaded when the save box is ticked", async () => {
  const quote = deferred<Response>();
  let input: StoreOrderQuoteInput | undefined;
  const orderFetch = vi.fn(async (_path: string, init: RequestInit) => {
    input = readBody(init) as StoreOrderQuoteInput;
    return quote.promise;
  });
  stubOrderFetch(orderFetch);
  render(tree());
  await setupDraft("preparing", "guest");
  const save = await screen.findByRole("checkbox", { name: "Save to the list" });
  submitDraft();
  await waitFor(() => expect(input).toBeDefined());
  fireEvent.click(save);
  await act(async () => quote.resolve(makeQuote(input!)));
  expect(await screen.findByRole("dialog", { name: "Review order details" })).toBeVisible();
});

describe("giving the guest an account", () => {
  const feeField = () => screen.getByRole("textbox", { name: /Delivery fee/i });

  beforeEach(() => {
    savedGuests = [
      {
        ...address,
        id: "24803641-2dce-4cac-8fc4-91e55f03e95f",
        updated_at: "2026-12-19T00:00:00Z",
      },
    ];
  });

  async function createAccount() {
    fireEvent.click(await screen.findByRole("button", { name: "Create account" }));
    const dialog = await screen.findByRole("dialog", { name: "Create account" });
    const password = within(dialog).getByRole<HTMLInputElement>("textbox", { name: "Password" });
    const { value } = password;
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));
    await screen.findByRole("button", { name: "Choose Taylor" });
    return value;
  }

  it("keeps the lines, the order note and the typed fee, and never stores the password", async () => {
    const orderFetch = vi.fn(async (path: string, init: RequestInit) => {
      const input = readBody(init) as StoreOrderCreateInput;
      // An unknown result keeps the draft in localStorage for recovery.
      return path === quotePath ? makeQuote(input) : Promise.reject(new TypeError("offline"));
    });
    stubOrderFetch(orderFetch);
    render(tree());
    await setupDraft("preparing", "guest");
    fireEvent.change(screen.getByRole("textbox", { name: /Order note/i }), {
      target: { value: "Deliver after 5pm" },
    });
    const password = await createAccount();
    expect(feeField()).toHaveValue("7.000");
    // Stock is read again for the new buyer before the order can be reviewed.
    expect(screen.getByRole("combobox", { name: /Farm · / })).toHaveValue("Farm A · 10 left");
    await waitFor(() => expect(screen.getByRole("button", { name: "Create order" })).toBeEnabled());
    submitDraft();
    await approveQuote();
    await waitFor(() => expect(orderFetch.mock.calls.at(-1)?.[0]).toBe(collection));
    const body = readBody(orderFetch.mock.calls.at(-1)?.[1]) as StoreOrderCreateInput;
    expect(body).toMatchObject({
      buyer_user_id: userId,
      customer_note: "Deliver after 5pm",
      shipping_fee_vnd: "7000",
      lines: [{ product_id: product.id, quantity: 2, unit_price_vnd: "34000", farm_id: farmId }],
    });
    expect(body).not.toHaveProperty("guest");
    await waitFor(() => expect(window.localStorage.getItem(recoverySlot)).not.toBeNull());
    expect(password).toMatch(/^NFV\d{6}$/);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(password);
  });

  it("does not submit the order along with the password", async () => {
    const orderFetch = vi.fn(async (_path: string, init: RequestInit) =>
      makeQuote(readBody(init) as StoreOrderQuoteInput),
    );
    stubOrderFetch(orderFetch);
    accountAnswer = () => businessError("store_guest_contact_changed", 409);
    render(tree());
    await setupDraft("preparing", "guest");
    await waitFor(() => expect(screen.getByRole("button", { name: "Create order" })).toBeEnabled());
    fireEvent.click(await screen.findByRole("button", { name: "Create account" }));
    const dialog = await screen.findByRole("dialog", { name: "Create account" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));
    expect(
      await within(dialog).findByText("This guest's phone number was just changed in the list."),
    ).toBeVisible();
    // Long enough for a submitted order to check its area and ask for a quote.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(orderFetch).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Review order details" })).not.toBeInTheDocument();
  });

  it.each([
    { area: "the same ward", saved: {}, fee: "7.000" },
    { area: "another ward", saved: { province_code: "01", ward_code: "00004" }, fee: "15.000" },
  ])("waits for the account's address, then shows the fee for $area", async ({ saved, fee }) => {
    stubOrderFetch(async (_path, init) => makeQuote(readBody(init) as StoreOrderQuoteInput));
    const view = render(tree());
    await setupDraft("preparing", "guest");
    savedUserUnread = true;
    await createAccount();
    savedUserAddress = { ...address, ...saved };
    savedUserUnread = false;
    view.rerender(tree());
    await waitFor(() => expect(feeField()).toHaveValue(fee));
  });

  it("is offered on a copied guest order, with the website's link for the message", async () => {
    const order = adminDeliveredStoreOrderFixture({
      id: orderId,
      buyer_user_id: null,
      shipping_address: address,
      lines: [{ ...storeOrderFixture().lines[0], product_id: product.id }],
    });
    stubOrderFetch(async (path) =>
      path === duplicateReadPath
        ? Response.json({ data: order })
        : Response.json({
            data: [catalogProduct(product, 2)],
            meta: { page: 1, page_size: 50, total: 1 },
          }),
    );
    render(tree(true, "one", undefined, undefined, orderId));
    await createAccount();
    expect(screen.getByText("Message link: https://nfv.example")).toBeInTheDocument();
  });
});

describe("the buyer's coins", () => {
  // The draft: 2 × 34,000 of goods and 7,000 of delivery.
  const coinsBox = () => screen.queryByRole("checkbox", { name: /Use the customer's xu/ });
  const coinsAmount = (value: string) => `−${formatXu(value, "en")}`;

  it("are offered unticked and lower what is left to collect", async () => {
    coinBalance = 60_000;
    const fetcher = vi.fn(async (_path: string, init: RequestInit) =>
      makeQuote(readBody(init) as StoreOrderQuoteInput),
    );
    stubOrderFetch(fetcher);
    render(tree());
    await setupDraft();
    const box = await screen.findByRole("checkbox", {
      name: "Use the customer's xu (60,000 xu available)",
    });
    expect(box).not.toBeChecked();
    expect(screen.queryByText("Left to collect")).not.toBeInTheDocument();
    fireEvent.click(box);
    expect(screen.getByText(coinsAmount("60000"))).toBeVisible();
    expect(screen.getByText("Left to collect").parentElement).toHaveTextContent(
      formatStoreMoney("15000", "en"),
    );
    // Core counts again: the balance may have changed since the form read it.
    coinBalance = 40_000;
    submitDraft();
    const review = await screen.findByRole("dialog", { name: "Review order details" });
    expect(readBody(fetcher.mock.calls[0][1])).toMatchObject({ use_coins: true });
    expect(review).toHaveTextContent(coinsAmount("40000"));
    expect(within(review).getByText("Left to collect").parentElement).toHaveTextContent(
      formatStoreMoney("35000", "en"),
    );
  });

  it("complete a delivered order when they cover it", async () => {
    coinBalance = 500_000;
    stubOrderFetch(
      vi.fn(async (_path: string, init: RequestInit) =>
        makeQuote(readBody(init) as StoreOrderQuoteInput),
      ),
    );
    render(tree());
    await setupDraft("delivered");
    fireEvent.click(await screen.findByRole("checkbox", { name: /Use the customer's xu/ }));
    submitDraft();
    const review = await screen.findByRole("dialog", { name: "Review order details" });
    expect(within(review).getByText("Expected status").parentElement).toHaveTextContent(
      "Completed",
    );
    expect(within(review).getByText("Payment status").parentElement).toHaveTextContent("Paid");
  });

  it("are not offered without any, or to a guest", async () => {
    stubOrderFetch(vi.fn());
    render(tree());
    await setupDraft();
    expect(coinsBox()).not.toBeInTheDocument();
    cleanup();
    coinBalance = 60_000;
    render(tree());
    await setupDraft("preparing", "guest");
    expect(coinsBox()).not.toBeInTheDocument();
  });

  it("can be read again after a failure, which never blocks the order", async () => {
    coinBalance = null;
    const fetcher = vi.fn(async (_path: string, init: RequestInit) =>
      makeQuote(readBody(init) as StoreOrderQuoteInput),
    );
    stubOrderFetch(fetcher);
    render(tree());
    await setupDraft();
    const alert = (await screen.findByText("Could not load the customer's xu balance.")).closest(
      '[role="alert"]',
    ) as HTMLElement;
    expect(coinsBox()).not.toBeInTheDocument();
    submitDraft();
    await screen.findByRole("dialog", { name: "Review order details" });
    expect(readBody(fetcher.mock.calls[0][1])).not.toHaveProperty("use_coins");
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }),
    );
    coinBalance = 60_000;
    fireEvent.click(within(alert).getByRole("button"));
    expect(await screen.findByRole("checkbox", { name: /Use the customer's xu/ })).toBeVisible();
  });

  it("are read and reviewed again when the balance changed before the order was saved", async () => {
    coinBalance = 60_000;
    let writes = 0;
    stubOrderFetch(
      vi.fn(async (path: string, init: RequestInit) => {
        if (path === quotePath) return makeQuote(readBody(init) as StoreOrderQuoteInput);
        writes++;
        coinBalance = 20_000;
        return businessError("store_requote_required", 409);
      }),
    );
    render(tree());
    await setupDraft();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Use the customer's xu/ }));
    submitDraft();
    await approveQuote();
    expect(await screen.findByText(/Get a new quote and confirm it again/)).toBeVisible();
    expect(await screen.findByRole("checkbox", { name: /20,000 xu available/ })).toBeChecked();
    expect(screen.getByText(coinsAmount("20000"))).toBeVisible();
    expect(writes).toBe(1);
  });
});
