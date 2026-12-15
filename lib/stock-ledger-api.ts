import { queryOptions } from "@tanstack/react-query";

import { requirePaginatedList } from "@/lib/api-response";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse, isApiObject } from "@/lib/client-error";
import { isCommerceSaleMode, type CommerceSaleMode } from "@/lib/commerce-quantity";
import { stockWriteOffKinds, type ListSort, type PaginationMeta } from "@/lib/types";

export const stockHistoryTypes = ["receipt", "sale", "return", ...stockWriteOffKinds] as const;
export type StockHistoryType = (typeof stockHistoryTypes)[number];
export const DEFAULT_STOCK_LEDGER_SORT = "waste_desc";
export const stockLedgerSorts = [
  DEFAULT_STOCK_LEDGER_SORT,
  "waste_asc",
  "name_asc",
  "name_desc",
] as const satisfies readonly ListSort[];
export type StockLedgerSort = (typeof stockLedgerSorts)[number];
export type StockLedgerGroup = "product" | "farm";

export type StockProductLabel = {
  id: string;
  sku: string;
  name_vi: string;
  name_en: string;
  sale_mode: CommerceSaleMode;
  /** The current pack size; absent from an older Core. */
  unit_size?: string;
  unit_label_vi: string;
  unit_label_en: string;
};
export type StockFarmLabel = { id: string; name_vi: string; name_en: string };

export type StockHistoryEntry = {
  id: string;
  type: StockHistoryType;
  occurred_at: string;
  /** Signed base units: receipts and returns add, everything else removes. */
  quantity: number;
  product: StockProductLabel;
  farm: StockFarmLabel;
  batch: {
    id: string;
    start_date: string;
    end_date: string;
    sale_mode: CommerceSaleMode;
    unit_label_vi: string;
    unit_label_en: string;
  };
  /** `deleted`: an Admin deleted the order; it can no longer be opened. */
  order: { id: string; reference_code: string; deleted: boolean } | null;
  reason: string;
  /** Why a sale or return happened when not by the plain order flow. */
  cause: StockHistoryCause | null;
  actor: { id: string; name: string } | null;
};

export const stockHistoryCauses = ["order_deleted"] as const;
export type StockHistoryCause = (typeof stockHistoryCauses)[number];

const stockLedgerNumbers = [
  "opening",
  "received",
  "sold",
  "returned",
  ...stockWriteOffKinds,
  "closing",
] as const;
export type StockLedgerNumbers = Record<(typeof stockLedgerNumbers)[number], number>;

/** The unit stored on a batch when it was received. */
export type StockUnit = {
  sale_mode: CommerceSaleMode;
  unit_size: string;
  unit_label_vi: string;
  unit_label_en: string;
};

/**
 * Sizes compare by value, so `0.5` and `0.500` are one unit. JSON keeps labels apart
 * whatever they contain; joined with a separator, `bó|nhỏ` + `bunch` and
 * `bó` + `nhỏ|bunch` would be one key.
 */
export function unitKey(unit: StockUnit) {
  return JSON.stringify([
    unit.sale_mode,
    Number(unit.unit_size),
    unit.unit_label_vi,
    unit.unit_label_en,
  ]);
}

/** The product's current unit, when Core sends its size. */
export function currentUnit(product: StockProductLabel | undefined): StockUnit | undefined {
  return product?.unit_size === undefined
    ? undefined
    : { ...product, unit_size: product.unit_size };
}

/** Whether a batch unit is the product's current one: same mode, size and labels. */
export function sameUnit(unit: StockUnit, product: StockProductLabel) {
  return (
    unit.sale_mode === product.sale_mode &&
    (product.unit_size === undefined || Number(unit.unit_size) === Number(product.unit_size)) &&
    unit.unit_label_vi === product.unit_label_vi &&
    unit.unit_label_en === product.unit_label_en
  );
}

/** One product or Farm in one unit: a product that changed its sale mode has a row per unit. */
export type StockLedgerRow = StockLedgerNumbers & {
  unit: StockUnit;
  product?: StockProductLabel;
  farm?: StockFarmLabel;
  waste_rate: number | null;
  reserved: number;
  sellable: number;
  /** Left in closed batches until the nightly closing writes it off; absent from an older Core. */
  unclosed?: number;
};

/** Units differ between products, so the product summary counts products. */
export type StockProductSummary = { high_waste: number };
/** One total per unit, the product's current unit first. */
/** A Farm to pick for the product: in the ledger, or supplying it before its first batch. */
export type StockProductFarm = StockFarmLabel & { supplying: boolean; stock: number };
export type StockFarmSummary = {
  product: StockProductLabel;
  totals: (StockLedgerNumbers & { unit: StockUnit; unclosed?: number })[];
  /** The whole product now, whichever Farm the rows show; absent from an older Core. */
  stock?: { reserved: number; sellable: number };
  /** Every Farm of the product, not only this page's; absent from an older Core. */
  farms?: StockProductFarm[];
};
export type StockLedgerMeta<G extends StockLedgerGroup = StockLedgerGroup> = PaginationMeta & {
  high_waste_rate: number;
  summary: G extends "product" ? StockProductSummary : StockFarmSummary;
};

export type StockPeriod = { start: string; end: string };
export type StockHistoryFilter = {
  farmId?: string;
  categoryId?: string;
  productId?: string;
  types?: readonly StockHistoryType[];
  period?: StockPeriod;
  page: number;
};
export type StockLedgerFilter<G extends StockLedgerGroup = StockLedgerGroup> = StockPeriod & {
  group: G;
  farmId?: string;
  categoryId?: string;
  productId?: string;
  search: string;
  sort: StockLedgerSort;
  page: number;
};

const HISTORY_PAGE_SIZE = 30;
const LEDGER_PAGE_SIZE = 30;

function uuid(value: unknown, expected?: string): value is string {
  return (
    typeof value === "string" &&
    UUID_PATH_SEGMENT.test(value) &&
    (expected === undefined || value.toLowerCase() === expected.toLowerCase())
  );
}
function integer(value: unknown, minimum = 0): value is number {
  return Number.isSafeInteger(value) && (value as number) >= minimum;
}
function signedInteger(value: unknown): value is number {
  return Number.isSafeInteger(value);
}
function day(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value);
}
function text(value: unknown, allowEmpty = false): value is string {
  return typeof value === "string" && (allowEmpty || value.length > 0);
}
function rate(value: unknown) {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0);
}

function validProduct(value: unknown, expected?: string): value is StockProductLabel {
  return (
    isApiObject(value) &&
    uuid(value.id, expected) &&
    text(value.sku) &&
    text(value.name_vi) &&
    text(value.name_en) &&
    isCommerceSaleMode(value.sale_mode) &&
    (value.unit_size === undefined || positiveDecimal(value.unit_size)) &&
    text(value.unit_label_vi) &&
    text(value.unit_label_en)
  );
}
function positiveDecimal(value: unknown) {
  return typeof value === "string" && /^\d+(\.\d+)?$/u.test(value) && Number(value) > 0;
}
function validFarm(value: unknown, expected?: string): value is StockFarmLabel {
  return (
    isApiObject(value) && uuid(value.id, expected) && text(value.name_vi) && text(value.name_en)
  );
}
function validUnit(value: unknown): value is StockUnit {
  return (
    isApiObject(value) &&
    isCommerceSaleMode(value.sale_mode) &&
    text(value.unit_size) &&
    text(value.unit_label_vi) &&
    text(value.unit_label_en)
  );
}
function validNumbers(value: Record<string, unknown>) {
  // A received quantity lowered after sales can leave a period below zero; Core keeps
  // such corrections (spec 6.3), so opening and closing are shown as they are.
  return stockLedgerNumbers.every((key) =>
    key === "closing" || key === "opening" ? signedInteger(value[key]) : integer(value[key]),
  );
}

function requireHistoryEntry(entry: StockHistoryEntry, filter: StockHistoryFilter) {
  const value = entry as unknown;
  if (!isApiObject(value)) throw invalidApiResponse();
  const { batch, order, actor } = value;
  const [type, pk] = typeof value.id === "string" ? value.id.split(":") : [];
  if (
    !stockHistoryTypes.includes(value.type as StockHistoryType) ||
    type !== value.type ||
    !uuid(pk) ||
    (filter.types?.length && !filter.types.includes(value.type as StockHistoryType)) ||
    !text(value.occurred_at) ||
    Number.isNaN(Date.parse(value.occurred_at)) ||
    !signedInteger(value.quantity) ||
    value.quantity === 0 ||
    (value.type === "receipt" || value.type === "return"
      ? value.quantity < 0
      : value.quantity > 0) ||
    !validProduct(value.product, filter.productId) ||
    !validFarm(value.farm, filter.farmId) ||
    !isApiObject(batch) ||
    !uuid(batch.id) ||
    !day(batch.start_date) ||
    !day(batch.end_date) ||
    !isCommerceSaleMode(batch.sale_mode) ||
    !text(batch.unit_label_vi) ||
    !text(batch.unit_label_en) ||
    !(
      order === null ||
      (isApiObject(order) &&
        uuid(order.id) &&
        text(order.reference_code) &&
        (order.deleted === undefined || typeof order.deleted === "boolean"))
    ) ||
    // An older Core sends neither `deleted` nor `cause`.
    !(
      value.cause === undefined ||
      value.cause === null ||
      stockHistoryCauses.includes(value.cause as StockHistoryCause)
    ) ||
    !text(value.reason, true) ||
    !(actor === null || (isApiObject(actor) && uuid(actor.id) && text(actor.name, true)))
  )
    throw invalidApiResponse();
}

export function listStockHistory(filter: StockHistoryFilter, signal?: AbortSignal) {
  const params = new URLSearchParams({ page: String(filter.page) });
  if (filter.categoryId) params.set("category_id", filter.categoryId);
  if (filter.farmId) params.set("farm_id", filter.farmId);
  if (filter.productId) params.set("product_id", filter.productId);
  if (filter.types?.length) params.set("type", filter.types.join(","));
  if (filter.period) {
    params.set("start", filter.period.start);
    params.set("end", filter.period.end);
  }
  return apiEnvelope<StockHistoryEntry[], PaginationMeta>(`admin/stock-history?${params}`, {
    signal,
  }).then((payload) => {
    const page = requirePaginatedList(
      payload,
      (entry) => requireHistoryEntry(entry, filter),
      filter.page,
    );
    if (page.meta.page_size !== HISTORY_PAGE_SIZE) throw invalidApiResponse();
    return {
      ...page,
      data: page.data.map((entry) => ({
        ...entry,
        cause: entry.cause ?? null,
        order: entry.order && { ...entry.order, deleted: entry.order.deleted ?? false },
      })),
    };
  });
}

function requireLedgerRow(row: StockLedgerRow, filter: StockLedgerFilter) {
  const value = row as unknown;
  if (
    !isApiObject(value) ||
    !validNumbers(value) ||
    !validUnit(value.unit) ||
    !rate(value.waste_rate) ||
    ![value.reserved, value.sellable].every((number) => integer(number)) ||
    !(value.unclosed === undefined || integer(value.unclosed)) ||
    (filter.group === "product"
      ? !validProduct(value.product) || value.farm !== undefined
      : !validFarm(value.farm, filter.farmId) || value.product !== undefined)
  )
    throw invalidApiResponse();
}

function requireLedgerMeta(meta: Record<string, unknown>, filter: StockLedgerFilter) {
  const { summary } = meta;
  if (
    meta.page_size !== LEDGER_PAGE_SIZE ||
    typeof meta.high_waste_rate !== "number" ||
    !(meta.high_waste_rate > 0 && meta.high_waste_rate <= 1) ||
    !isApiObject(summary) ||
    (filter.group === "product"
      ? !integer(summary.high_waste) || summary.high_waste > (meta.total as number)
      : !validProduct(summary.product, filter.productId) ||
        !Array.isArray(summary.totals) ||
        !summary.totals.every(
          (total: unknown) =>
            isApiObject(total) &&
            validUnit(total.unit) &&
            validNumbers(total) &&
            (total.unclosed === undefined || integer(total.unclosed)),
        ) ||
        !(
          summary.stock === undefined ||
          (isApiObject(summary.stock) &&
            integer(summary.stock.reserved) &&
            integer(summary.stock.sellable))
        ) ||
        !(
          summary.farms === undefined ||
          (Array.isArray(summary.farms) &&
            summary.farms.every(
              (farm: unknown) =>
                validFarm(farm) &&
                typeof (farm as StockProductFarm).supplying === "boolean" &&
                integer((farm as StockProductFarm).stock),
            ) &&
            new Set(summary.farms.map((farm: StockFarmLabel) => farm.id)).size ===
              summary.farms.length)
        ))
  )
    throw invalidApiResponse();
}

export function listStockLedger<G extends StockLedgerGroup>(
  filter: StockLedgerFilter<G>,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({
    start: filter.start,
    end: filter.end,
    group: filter.group,
    sort: filter.sort,
    page: String(filter.page),
  });
  if (filter.categoryId) params.set("category_id", filter.categoryId);
  if (filter.farmId) params.set("farm_id", filter.farmId);
  if (filter.productId) params.set("product_id", filter.productId);
  if (filter.search) params.set("search", filter.search);
  return apiEnvelope<StockLedgerRow[], StockLedgerMeta<G>>(`admin/stock-ledger?${params}`, {
    signal,
  }).then((payload) => {
    const page = requirePaginatedList(payload, (row) => requireLedgerRow(row, filter), filter.page);
    requireLedgerMeta(page.meta as unknown as Record<string, unknown>, filter);
    return page;
  });
}

/** Every stock report query lives under this key, so a stock write refreshes them together. */
export const stockReportKey = ["stock-report"] as const;

export function stockHistoryQuery(filter: StockHistoryFilter) {
  return queryOptions({
    queryKey: [...stockReportKey, "history", filter],
    queryFn: ({ signal }) => listStockHistory(filter, signal),
  });
}

export function stockLedgerQuery<G extends StockLedgerGroup>(filter: StockLedgerFilter<G>) {
  return queryOptions({
    queryKey: [...stockReportKey, "ledger", filter],
    queryFn: ({ signal }) => listStockLedger(filter, signal),
  });
}
