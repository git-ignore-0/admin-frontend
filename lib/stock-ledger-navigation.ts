import { adminTodayIso } from "@/lib/admin-date";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { isStockDay, stockBatchRangeForPreset } from "@/lib/farm-stock";
import {
  DEFAULT_STOCK_LEDGER_SORT,
  stockHistoryTypes,
  stockLedgerSorts,
  type StockHistoryType,
  type StockLedgerSort,
  type StockPeriod,
} from "@/lib/stock-ledger-api";
import { DEFAULT_STOCK_STATUS, readStockStatus, type StockStatus } from "@/lib/stock-status";

type SearchReader = Pick<URLSearchParams, "get">;

export const STOCK_LIST_PATH = "/stock";
export const STOCK_RECEIPT_PATH = "/stock/receipts/new";

/** URL parameter names shared by the stock list and the per-product stock screen. */
const names = {
  start: "from",
  end: "to",
  search: "search",
  sort: "sort",
  page: "page",
  farm: "farm",
  category: "category_id",
  types: "type",
  stockStatus: "stock_status",
  historyPage: "history_page",
  tab: "tab",
} as const;

export const stockTabs = ["stock", "history"] as const;
export type StockTab = (typeof stockTabs)[number];
/** One product's screen opens on its ledger; its batches are the last tab. */
export const stockProductTabs = ["ledger", "history", "batches"] as const;
export type StockProductTab = (typeof stockProductTabs)[number];

const STOCK_PERIOD_MAX_DAYS = 366;
export const stockPeriodPresets = ["week", "month", "previous_month", "custom"] as const;
export type StockPeriodPreset = (typeof stockPeriodPresets)[number];

export type StockLedgerView = StockPeriod & {
  search: string;
  sort: StockLedgerSort;
  page: number;
};
export type StockHistoryView = {
  types?: StockHistoryType[];
  period: StockPeriod;
  page: number;
};

function isoDay(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return undefined;
  const [year, month, date] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, date));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === date
    ? value
    : undefined;
}

function dayNumber(value: string) {
  const [year, month, date] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, date) / 86_400_000;
}

function stockPeriodDays({ start, end }: StockPeriod) {
  return dayNumber(end) - dayNumber(start) + 1;
}

export function isValidStockPeriod(period: StockPeriod) {
  return (
    Boolean(isoDay(period.start) && isoDay(period.end)) &&
    isStockDay(period.start) &&
    isStockDay(period.end) &&
    period.start <= period.end &&
    stockPeriodDays(period) <= STOCK_PERIOD_MAX_DAYS
  );
}

export function stockPeriodForPreset(
  preset: Exclude<StockPeriodPreset, "custom">,
  today = adminTodayIso(),
): StockPeriod {
  if (preset !== "previous_month") {
    const range = stockBatchRangeForPreset(preset, today);
    return { start: range.start_date, end: range.end_date };
  }
  const [year, month] = today.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 2, 1));
  const last = new Date(Date.UTC(year, month - 1, 0));
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  return { start: iso(first), end: iso(last) };
}

export function stockPeriodPreset(period: StockPeriod, today = adminTodayIso()): StockPeriodPreset {
  return (
    stockPeriodPresets.find((preset) => {
      if (preset === "custom") return false;
      const candidate = stockPeriodForPreset(preset, today);
      return candidate.start === period.start && candidate.end === period.end;
    }) ?? "custom"
  );
}

function readPeriod(search: SearchReader | null) {
  const period = {
    start: isoDay(search?.get(names.start)) ?? "",
    end: isoDay(search?.get(names.end)) ?? "",
  };
  return isValidStockPeriod(period) ? period : undefined;
}

function readPage(value: string | null | undefined) {
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 && page <= 10_000 ? page : 1;
}

export function readStockTab(search: SearchReader | null): StockTab {
  return search?.get(names.tab) === "history" ? "history" : "stock";
}

export function readStockProductTab(search: SearchReader | null): StockProductTab {
  const tab = search?.get(names.tab);
  return tab === "batches" || tab === "history" ? tab : "ledger";
}

/** The Farm a stock screen is narrowed to (list) or focused on (one product). */
export function readStockFarm(search: SearchReader | null) {
  const farm = search?.get(names.farm);
  return farm && UUID_PATH_SEGMENT.test(farm) ? farm.toLowerCase() : undefined;
}

export function readStockCategory(search: SearchReader | null) {
  const category = search?.get(names.category);
  return category && UUID_PATH_SEGMENT.test(category) ? category.toLowerCase() : undefined;
}

export function readStockStatusParam(search: SearchReader | null): StockStatus {
  return readStockStatus(search?.get(names.stockStatus));
}

export function readStockLedgerView(
  search: SearchReader | null,
  today = adminTodayIso(),
): StockLedgerView {
  const sort = search?.get(names.sort);
  return {
    ...(readPeriod(search) ?? stockPeriodForPreset("month", today)),
    search: Array.from(search?.get(names.search)?.trim() ?? "")
      .slice(0, 200)
      .join(""),
    // Old bookmarks used bare column names; any value no longer offered falls back.
    sort:
      sort === "name"
        ? "name_asc"
        : (stockLedgerSorts.find((value) => value === sort) ?? DEFAULT_STOCK_LEDGER_SORT),
    page: readPage(search?.get(names.page)),
  };
}

/** History filters; like the ledger, the period defaults to the current month. */
export function readStockHistoryView(
  search: SearchReader | null,
  today = adminTodayIso(),
): StockHistoryView {
  const types = (search?.get(names.types) ?? "")
    .split(",")
    .filter((type): type is StockHistoryType =>
      stockHistoryTypes.includes(type as StockHistoryType),
    );
  return {
    ...(types.length ? { types: [...new Set(types)] } : {}),
    period: readPeriod(search) ?? stockPeriodForPreset("month", today),
    page: readPage(search?.get(names.historyPage)),
  };
}

export type StockParams = {
  period?: StockPeriod | null;
  search?: string;
  sort?: StockLedgerSort;
  page?: number;
  farmId?: string | null;
  categoryId?: string | null;
  types?: readonly StockHistoryType[] | null;
  stockStatus?: StockStatus;
  historyPage?: number;
  tab?: StockTab | StockProductTab;
};

/** Replace the given stock parameters and keep every other parameter of the URL. */
export function withStockParams(href: string, values: StockParams) {
  const url = new URL(href, "https://admin.invalid");
  const set = (name: string, value: string | undefined) =>
    value ? url.searchParams.set(name, value) : url.searchParams.delete(name);
  if (values.tab !== undefined)
    set(names.tab, values.tab === "stock" || values.tab === "ledger" ? "" : values.tab);
  if (values.period !== undefined) {
    set(names.start, values.period?.start);
    set(names.end, values.period?.end);
  }
  if (values.search !== undefined) set(names.search, values.search.trim());
  if (values.sort !== undefined)
    set(names.sort, values.sort === DEFAULT_STOCK_LEDGER_SORT ? "" : values.sort);
  if (values.page !== undefined) set(names.page, values.page > 1 ? String(values.page) : "");
  if (values.farmId !== undefined) set(names.farm, values.farmId ?? "");
  if (values.categoryId !== undefined) set(names.category, values.categoryId ?? "");
  if (values.types !== undefined) set(names.types, values.types?.join(",") ?? "");
  if (values.stockStatus !== undefined)
    set(names.stockStatus, values.stockStatus === DEFAULT_STOCK_STATUS ? "" : values.stockStatus);
  if (values.historyPage !== undefined)
    set(names.historyPage, values.historyPage > 1 ? String(values.historyPage) : "");
  return `${url.pathname}${url.search}`;
}

export function stockListHref(values: StockParams = {}) {
  return withStockParams(STOCK_LIST_PATH, values);
}

export function stockProductHref(productId: string, values: StockParams = {}) {
  return withStockParams(`${STOCK_LIST_PATH}/products/${encodeURIComponent(productId)}`, values);
}

/**
 * New supply, optionally for a known Farm and product. The period of the screen it
 * came from rides along, so the way back shows the same batches.
 */
export function stockReceiptHref(
  values: { farmId?: string; productId?: string; period?: StockPeriod } = {},
) {
  const query = new URLSearchParams();
  if (values.farmId) query.set("farm", values.farmId);
  if (values.productId) query.set("product", values.productId);
  if (values.period) {
    query.set(names.start, values.period.start);
    query.set(names.end, values.period.end);
  }
  return query.size ? `${STOCK_RECEIPT_PATH}?${query}` : STOCK_RECEIPT_PATH;
}

/** The period the receipt screen was opened from, if any. */
export function readStockReceiptPeriod(search: SearchReader | null) {
  return readPeriod(search);
}

export function readStockReceiptProduct(search: SearchReader | null) {
  const product = search?.get("product");
  return product && UUID_PATH_SEGMENT.test(product) ? product.toLowerCase() : undefined;
}
