import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import {
  StockReceiptDialog,
  type StockReceiptDialogProps,
} from "@/components/stock-receipt-dialog";
import { inputWithAction } from "@/components/stock-receipt-action";
import { ToastProvider } from "@/components/toast-provider";
import {
  getFarmProduct,
  linkFarmProducts,
  listAvailableFarmProducts,
  listFarms,
  postFarmBulkSupply,
} from "@/lib/farms-api";
import { stockBatchRangeForPreset } from "@/lib/farm-stock";
import { listStockLedger } from "@/lib/stock-ledger-api";
import {
  stockReceiptCovers,
  stockReceiptQuantityText,
  stockReceiptShortfall,
} from "@/lib/stock-receipt-shortfall";
import { storeOrderFarmAvailability } from "@/lib/store-order-farm-choice";
import type { Farm, LinkableFarmProduct } from "@/lib/types";
import type { FormEvent } from "react";
import {
  chooseFarm,
  farm,
  farmA,
  farmB,
  farmField,
  farmGone,
  farmSearch,
  ledger,
  newFarm,
  productId,
  source,
} from "@/tests/stock-receipt-fixtures";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, refresh: vi.fn() }),
  useSearchParams: () => nav.search,
}));
vi.mock("@/lib/farms-api", async (original) => ({
  ...(await original<typeof import("@/lib/farms-api")>()),
  getFarm: vi.fn(),
  getFarmProduct: vi.fn(),
  linkFarmProducts: vi.fn(),
  listAvailableFarmProducts: vi.fn(),
  listFarms: vi.fn(),
  postFarmBulkSupply: vi.fn(),
}));
vi.mock("@/lib/stock-ledger-api", async (original) => {
  const actual = await original<typeof import("@/lib/stock-ledger-api")>();
  const listStockLedger = vi.fn();
  return {
    ...actual,
    listStockLedger,
    // The real query calls the module's own reader, which a mock cannot replace.
    stockLedgerQuery: (filter: Parameters<typeof actual.stockLedgerQuery>[0]) => ({
      queryKey: ["stock-ledger-test", filter],
      queryFn: () => listStockLedger(filter),
    }),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function open(props: Partial<StockReceiptDialogProps> = {}) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const onOrderSubmit = vi.fn((event: FormEvent) => event.preventDefault());
  render(
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>
        <ToastProvider>
          {/* As on the order screens, the dialog opens from inside the order's own form. */}
          <form onSubmit={onOrderSubmit}>
            <StockReceiptDialog
              product={{ id: productId, name: "Greens", saleMode: "unit" }}
              requested={10}
              available={new Map([[farmA, 1]])}
              onSaved={onSaved}
              onClose={onClose}
              {...props}
            />
          </form>
        </ToastProvider>
      </AdminQueryProvider>
    </AdminI18nProvider>,
  );
  return { onSaved, onClose, onOrderSubmit };
}

const quantity = () => screen.findByRole("textbox", { name: /Additional quantity/ });

function linkableRow(id = productId) {
  return {
    id,
    sku: "CAI",
    name_vi: "Cải",
    name_en: "Greens",
    unit_size: "1",
    unit_label_vi: "bó",
    unit_label_en: "bunch",
    sale_mode: "unit",
    primary_image: null,
    link_state: "unlinked",
    removed_source: null,
  } as LinkableFarmProduct;
}

function availablePage(rows: LinkableFarmProduct[], page: number, total: number) {
  return { data: rows, meta: { page, page_size: 30, total } } as Awaited<
    ReturnType<typeof listAvailableFarmProducts>
  >;
}

/** No Farm supplies the product yet: the select says so and stays shut. */
async function noSupplyingFarm() {
  const field = await farmField();
  expect(field).toHaveAttribute("placeholder", "No Farm supplies this product yet.");
  expect(field).toBeDisabled();
}

async function chooseNewFarm() {
  fireEvent.click(screen.getByRole("button", { name: "Add a supplying Farm" }));
  fireEvent.click(screen.getByRole("combobox", { name: "New supplying Farm" }));
  fireEvent.click(await screen.findByRole("option", { name: "Farm New" }));
}

it("lists only the Farms supplying the product and fills in each one's shortfall", async () => {
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B"), farm(farmGone, "Farm Gone", false)]);
  vi.mocked(getFarmProduct).mockImplementation(async (farmId) => source(farmId));
  open();

  // None on the line: the first Farm is chosen.
  expect(await farmField()).toHaveValue("Farm A · 1 left");
  expect(await quantity()).toHaveValue("9");
  fireEvent.click(await farmField());
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
    "Farm A · 1 left",
    "Farm B · 0 left",
  ]);
  fireEvent.click(screen.getByRole("option", { name: "Farm B · 0 left" }));
  await waitFor(async () => expect(await quantity()).toHaveValue("10"));

  // What the Admin types stays when the Farm changes.
  fireEvent.change(await quantity(), { target: { value: "5" } });
  await chooseFarm("Farm A · 1 left");
  await waitFor(async () => expect(await quantity()).toHaveValue("5"));
});

it("starts on the line's Farm, saves the supply and tells whether it now fills the line", async () => {
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B")]);
  vi.mocked(getFarmProduct).mockImplementation(async (farmId) => source(farmId));
  vi.mocked(postFarmBulkSupply).mockResolvedValue(
    undefined as unknown as Awaited<ReturnType<typeof postFarmBulkSupply>>,
  );
  const { onSaved, onClose, onOrderSubmit } = open({ initialFarmId: farmA.toUpperCase() });

  expect(await quantity()).toHaveValue("9");
  expect(await farmField()).toHaveValue("Farm A · 1 left");
  // The receipt screen's fields: its supply period, starting on the current week.
  expect(screen.getByRole("heading", { name: "Supply period" })).toBeInTheDocument();
  expect(screen.getByText("Converted quantity: 9 bunch")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save supply" }));

  await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ farmId: farmA, covers: true }));
  expect(onClose).toHaveBeenCalled();
  // Saving supply is the dialog's own submit, not the order's.
  expect(onOrderSubmit).not.toHaveBeenCalled();
  expect(await screen.findByText("Supply added for 1 product.")).toBeInTheDocument();
  expect(postFarmBulkSupply).toHaveBeenCalledWith(
    farmA,
    expect.objectContaining({
      ...stockBatchRangeForPreset("week"),
      items: [
        expect.objectContaining({
          product_id: productId,
          expected_link_id: `link-${farmA}`,
          expected_version: 4,
          quantity_units: 9,
        }),
      ],
    }),
  );
});

it("saves against the reviewed source after a version conflict, not its old copy", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA));
  vi.mocked(postFarmBulkSupply)
    .mockRejectedValueOnce(
      Object.assign(new Error("farm_product_version_conflict"), {
        status: 409,
        payload: {
          errors: [{ code: "farm_product_version_conflict", context: { product_id: productId } }],
        },
      }),
    )
    .mockResolvedValueOnce(undefined as unknown as Awaited<ReturnType<typeof postFarmBulkSupply>>);
  const { onSaved } = open();

  expect(await quantity()).toHaveValue("9");
  fireEvent.click(screen.getByRole("button", { name: "Save supply" }));
  vi.mocked(getFarmProduct).mockResolvedValue({ ...source(farmA), version: 5 });
  fireEvent.click(await screen.findByRole("button", { name: "Read latest supply" }));
  fireEvent.click(await screen.findByRole("button", { name: "Use reviewed supply" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save supply" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Save supply" }));

  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(postFarmBulkSupply).toHaveBeenLastCalledWith(
    farmA,
    expect.objectContaining({
      items: [expect.objectContaining({ expected_version: 5, quantity_units: 9 })],
    }),
  );
});

it("shows Core's reason when it refuses the batch's fields", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA));
  vi.mocked(postFarmBulkSupply).mockRejectedValue(
    Object.assign(new Error("validation_error"), {
      status: 400,
      payload: { end_date: ["The supply period is too long."] },
    }),
  );
  const { onSaved } = open();

  expect(await quantity()).toHaveValue("9");
  fireEvent.click(screen.getByRole("button", { name: "Save supply" }));
  expect(await screen.findByText("The supply period is too long.")).toBeInTheDocument();
  expect(onSaved).not.toHaveBeenCalled();
});

it("checks the quantity before saving", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA));
  open({ available: undefined });

  fireEvent.change(await quantity(), { target: { value: "0" } });
  expect(await screen.findByRole("button", { name: "Save supply" })).toBeDisabled();
  expect(postFarmBulkSupply).not.toHaveBeenCalled();
});

it("keeps filling in each Farm's shortfall after the period is edited", async () => {
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B")]);
  vi.mocked(getFarmProduct).mockImplementation(async (farmId) => source(farmId));
  open();

  expect(await quantity()).toHaveValue("9");
  fireEvent.change(screen.getByRole("textbox", { name: "End date" }), {
    target: { value: "31/12/2099" },
  });
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "End date" })).toHaveValue("31/12/2099"),
  );
  // The date edit is not a quantity the Admin typed: Farm B lacks 10, not Farm A's 9.
  await chooseFarm("Farm B · 0 left");
  await waitFor(async () => expect(await quantity()).toHaveValue("10"));
});

it("clears a refusal that ended when another Farm is chosen", async () => {
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B")]);
  vi.mocked(getFarmProduct).mockImplementation(async (farmId) => source(farmId));
  vi.mocked(postFarmBulkSupply).mockRejectedValue(
    Object.assign(new Error("validation_error"), {
      status: 400,
      payload: { end_date: ["The supply period is too long."] },
    }),
  );
  open();

  expect(await quantity()).toHaveValue("9");
  fireEvent.click(screen.getByRole("button", { name: "Save supply" }));
  expect(await screen.findByText("The supply period is too long.")).toBeInTheDocument();
  await chooseFarm("Farm B · 0 left");
  await chooseFarm("Farm A · 1 left");
  expect(await quantity()).toHaveValue("9");
  // Back on Farm A, nothing was saved again: its old refusal is not shown as current.
  expect(screen.queryByText("The supply period is too long.")).not.toBeInTheDocument();
});

it("says the chosen Farm no longer supplies the product once it left the list", async () => {
  const { focusManager } = await import("@tanstack/react-query");
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B")]);
  vi.mocked(getFarmProduct).mockImplementation(async (farmId) =>
    farmId === farmB
      ? Promise.reject(Object.assign(new Error("not_found"), { status: 404 }))
      : source(farmId),
  );
  open();

  await chooseFarm("Farm B · 0 left");
  // The list is read again without Farm B, as after it was unlinked elsewhere.
  ledger([farm(farmA, "Farm A")]);
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  expect(
    await screen.findByText(
      "The chosen Farm no longer supplies this product, so stock cannot be received.",
    ),
  ).toBeInTheDocument();
  focusManager.setFocused(undefined);
});

it("keeps an unknown outcome to settle once the Farm stopped taking stock", async () => {
  const { focusManager } = await import("@tanstack/react-query");
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA));
  // Not an answer from Core: the batch may or may not have been saved.
  vi.mocked(postFarmBulkSupply).mockRejectedValue("offline");
  const { onSaved } = open();

  expect(await quantity()).toHaveValue("9");
  fireEvent.click(screen.getByRole("button", { name: "Save supply" }));
  expect(await screen.findByRole("button", { name: "Check receipt" })).toBeInTheDocument();
  // The source is read again and the Farm no longer takes stock of the product.
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA, false));
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  expect(
    await screen.findByText("Farm A no longer supplies this product, so stock cannot be received."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Check receipt" })).toBeInTheDocument();
  expect(onSaved).not.toHaveBeenCalled();
  focusManager.setFocused(undefined);
});

it("keeps the Farm it opened on when the Farms read again list another first", async () => {
  const { focusManager } = await import("@tanstack/react-query");
  ledger([farm(farmA, "Farm A"), farm(farmB, "Farm B")]);
  vi.mocked(getFarmProduct).mockImplementation(async (farmId) => source(farmId));
  open();

  expect(await farmField()).toHaveValue("Farm A · 1 left");
  // Another tab links a Farm that sorts first by name, and Farm A is still listed.
  ledger([farm(farmGone, "Aa Farm"), farm(farmA, "Farm A"), farm(farmB, "Farm B")]);
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await waitFor(() => expect(listStockLedger).toHaveBeenCalledTimes(2));
  await waitFor(async () => expect(await farmField()).toHaveValue("Farm A · 1 left"));
  expect(getFarmProduct).not.toHaveBeenCalledWith(farmGone, productId, expect.any(AbortSignal));
  focusManager.setFocused(undefined);
});

it("says so when the chosen Farm can no longer take stock of the product", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA, false));
  open();

  expect(
    await screen.findByText("Farm A no longer supplies this product, so stock cannot be received."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save supply" })).toBeDisabled();
});

it("says the same when the Farm's link went after the list was read", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockRejectedValue(
    Object.assign(new Error("not_found"), { status: 404 }),
  );
  open();

  expect(
    await screen.findByText("Farm A no longer supplies this product, so stock cannot be received."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save supply" })).toBeDisabled();
});

it("adds a supplying Farm as its own step, then receives the stock there", async () => {
  ledger([farm(farmA, "Farm A")]);
  farmSearch({ id: farmA, name_vi: "Farm A", name_en: "Farm A" } as Farm, newFarm);
  // The SKU search matches names too: the product is on the second page.
  vi.mocked(listAvailableFarmProducts)
    .mockResolvedValueOnce(availablePage([linkableRow(farmGone)], 1, 31))
    .mockResolvedValueOnce(availablePage([linkableRow()], 2, 31));
  vi.mocked(linkFarmProducts).mockResolvedValue({} as Awaited<ReturnType<typeof linkFarmProducts>>);
  vi.mocked(getFarmProduct).mockImplementation(async (farmId) => source(farmId));
  open({ available: new Map() });

  await farmField();
  await chooseNewFarm();
  expect(listFarms).toHaveBeenCalledWith(
    expect.objectContaining({ is_active: true }),
    expect.any(AbortSignal),
  );
  // A Farm already supplying the product is not offered again.
  expect(screen.queryByRole("option", { name: "Farm A" })).not.toBeInTheDocument();
  // Linking is one request of its own; nothing is received yet.
  await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
  expect(listAvailableFarmProducts).toHaveBeenLastCalledWith(
    farmB,
    { search: "CAI", page: 2 },
    expect.any(AbortSignal),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  await waitFor(() =>
    expect(linkFarmProducts).toHaveBeenCalledWith(
      farmB,
      expect.objectContaining({ items: [{ product_id: productId, expected_source: null }] }),
    ),
  );
  expect(await quantity()).toHaveValue("10");
  expect(getFarmProduct).toHaveBeenLastCalledWith(farmB, productId, expect.any(AbortSignal));
  expect(postFarmBulkSupply).not.toHaveBeenCalled();
  expect(screen.queryByRole("combobox", { name: "New supplying Farm" })).not.toBeInTheDocument();
});

it("chooses a Farm that turns out to supply the product already", async () => {
  ledger([]);
  farmSearch(newFarm);
  vi.mocked(listAvailableFarmProducts).mockResolvedValue(availablePage([linkableRow()], 1, 1));
  // Another tab linked it meanwhile.
  vi.mocked(linkFarmProducts).mockRejectedValue(
    Object.assign(new Error("product_already_linked"), {
      status: 409,
      payload: { errors: [{ code: "product_already_linked", context: { product_id: productId } }] },
    }),
  );
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmB));
  open({ available: new Map() });

  await noSupplyingFarm();
  await chooseNewFarm();
  await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
  ledger([farm(farmB, "Farm New")]);
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  await waitFor(async () => expect(await farmField()).toHaveValue("Farm New · 0 left"));
  expect(await quantity()).toHaveValue("10");
  expect(screen.queryByRole("combobox", { name: "New supplying Farm" })).not.toBeInTheDocument();
});

it("says why nothing can be saved once Core refuses this session's Farm access", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA));
  vi.mocked(postFarmBulkSupply).mockRejectedValue(
    Object.assign(new Error("forbidden"), { status: 403 }),
  );
  const { onSaved } = open();

  expect(await quantity()).toHaveValue("9");
  fireEvent.click(screen.getByRole("button", { name: "Save supply" }));

  expect(
    await screen.findByText("This account is not allowed to perform this action."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save supply" })).toBeDisabled();
  expect(onSaved).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
  await waitFor(() =>
    expect(
      screen.queryByText("This account is not allowed to perform this action."),
    ).not.toBeInTheDocument(),
  );
});

it("waits for a key conflict on the link to be acknowledged before adding again", async () => {
  ledger([]);
  farmSearch(newFarm);
  vi.mocked(listAvailableFarmProducts).mockResolvedValue(availablePage([linkableRow()], 1, 1));
  vi.mocked(linkFarmProducts).mockRejectedValue(
    Object.assign(new Error("idempotency_conflict"), { status: 409 }),
  );
  open();

  await noSupplyingFarm();
  await chooseNewFarm();
  await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  const acknowledge = await screen.findByRole("button", { name: "Reviewed, continue" });
  expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  fireEvent.click(acknowledge);
  await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
});

it("reads again whether the product can be added when that read failed", async () => {
  ledger([]);
  farmSearch(newFarm);
  vi.mocked(listAvailableFarmProducts)
    .mockRejectedValueOnce(Object.assign(new Error("bad_request"), { status: 400 }))
    .mockResolvedValue(availablePage([linkableRow()], 1, 1));
  open();

  await noSupplyingFarm();
  await chooseNewFarm();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
});

it("says so when the product cannot be added to the chosen Farm", async () => {
  ledger([]);
  farmSearch(newFarm);
  vi.mocked(listAvailableFarmProducts).mockResolvedValue(availablePage([], 1, 0));
  open();

  await noSupplyingFarm();
  await chooseNewFarm();
  expect(
    await screen.findByText("This product cannot be added to the chosen Farm."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add" })).toBeDisabled();
  expect(linkFarmProducts).not.toHaveBeenCalled();
});

it("keeps the Farm unchosen and says why when Core refuses the link", async () => {
  ledger([]);
  farmSearch(newFarm);
  vi.mocked(listAvailableFarmProducts).mockResolvedValue(availablePage([linkableRow()], 1, 1));
  vi.mocked(linkFarmProducts).mockRejectedValue(
    Object.assign(new Error("Farm is not active."), { status: 422 }),
  );
  open();

  await noSupplyingFarm();
  await chooseNewFarm();
  await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(getFarmProduct).not.toHaveBeenCalled();
  expect(screen.getByRole("combobox", { name: "New supplying Farm" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save supply" })).toBeDisabled();
});

it("closes the Farm search on cancel without linking", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA));
  const { onClose } = open();

  await quantity();
  fireEvent.click(screen.getByRole("button", { name: "Add a supplying Farm" }));
  expect(screen.getByRole("combobox", { name: "New supplying Farm" })).toBeInTheDocument();
  // The search's own Cancel comes before the dialog's.
  fireEvent.click(screen.getAllByRole("button", { name: "Cancel" })[0]);
  expect(screen.queryByRole("combobox", { name: "New supplying Farm" })).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(linkFarmProducts).not.toHaveBeenCalled();
});

it("lists every supplying Farm in the select, however many", async () => {
  ledger(
    ["1", "2", "3", "4", "5"].map((n) =>
      farm(`${n.repeat(8)}-1234-4567-8934-123456789abc`, `Farm ${n}`),
    ),
  );
  open({ available: undefined });

  fireEvent.click(await farmField());
  expect(await screen.findByRole("option", { name: "Farm 5 · 3 left" })).toBeInTheDocument();
  expect(screen.getAllByRole("option")).toHaveLength(5);
});

it("offers a retry when the supplying Farms cannot be read", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(listStockLedger).mockRejectedValueOnce(
    Object.assign(new Error("server_error"), { status: 500 }),
  );
  open();

  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await waitFor(async () => expect(await farmField()).toHaveValue("Farm A · 1 left"));
});

it("closes from the button beside its title, as the order's other dialogs do", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA));
  const { onSaved, onClose } = open();

  await quantity();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
});

it("leaves the order as it was when cancelled", async () => {
  ledger([farm(farmA, "Farm A")]);
  vi.mocked(getFarmProduct).mockResolvedValue(source(farmA));
  const { onSaved, onClose } = open();

  expect(await quantity()).toHaveValue("9");
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
  expect(postFarmBulkSupply).not.toHaveBeenCalled();
});

it("works out the shortfall, its text and whether a receipt covers the line", () => {
  expect(stockReceiptShortfall(10, 1)).toBe(9);
  expect(stockReceiptShortfall(10, 12)).toBe(0);
  expect(stockReceiptShortfall(undefined, 1)).toBe(0);
  expect(stockReceiptQuantityText(1500, "weight", "vi")).toBe("1,5");
  expect(stockReceiptQuantityText(9, "unit", "en")).toBe("9");
  expect(stockReceiptQuantityText(0, "unit", "en")).toBe("");
  const base = { requested: 10, available: 1, today: "2026-12-23" };
  expect(stockReceiptCovers({ ...base, received: 9, startDate: "2026-12-21" })).toBe(true);
  expect(stockReceiptCovers({ ...base, received: 8, startDate: "2026-12-21" })).toBe(false);
  // A batch selling from tomorrow does not fill today's line.
  expect(stockReceiptCovers({ ...base, received: 9, startDate: "2026-12-24" })).toBe(false);
});

it("reads a line's Farms by lower-case id and adds no wrapper without an action", () => {
  expect(storeOrderFarmAvailability(undefined)).toBeUndefined();
  expect(
    storeOrderFarmAvailability({
      product_id: productId,
      farms: [{ farm_id: farmA.toUpperCase(), farm_name: "Farm A", available_quantity: 2 }],
      suggested_farm_id: null,
    }),
  ).toEqual(new Map([[farmA, 2]]));
  expect(inputWithAction(undefined)).toBeUndefined();
  expect(inputWithAction(<button type="button">+</button>)).toBeTypeOf("function");
});
