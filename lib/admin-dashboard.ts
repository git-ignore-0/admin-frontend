import { isCommerceSaleMode } from "@/lib/commerce-quantity";
import { adminTodayIso, isoDateToAdminInput } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse, isApiObject } from "@/lib/client-error";

export const DASHBOARD_ROUND_LIMIT = 3;
export const DASHBOARD_PRODUCT_LIMIT = 5;

function record(value: unknown) {
  if (!isApiObject(value)) throw invalidApiResponse();
  return value;
}
function count(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw invalidApiResponse();
  return value;
}
function text(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw invalidApiResponse();
  return value;
}
function uuid(value: unknown) {
  const id = text(value);
  if (!UUID_PATH_SEGMENT.test(id)) throw invalidApiResponse();
  return id;
}
function money(value: unknown) {
  const amount = text(value);
  if (!/^(0|[1-9]\d*)$/.test(amount)) throw invalidApiResponse();
  return amount;
}
function date(value: unknown) {
  const day = text(value);
  if (!isoDateToAdminInput(day)) throw invalidApiResponse();
  return day;
}
function instant(value: unknown) {
  const timestamp = text(value);
  if (
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      timestamp,
    ) ||
    !isoDateToAdminInput(timestamp.slice(0, 10)) ||
    !Number.isFinite(Date.parse(timestamp))
  )
    throw invalidApiResponse();
  return timestamp;
}
function list<T>(value: unknown, max: number, parse: (entry: unknown) => T) {
  if (!Array.isArray(value) || value.length > max) throw invalidApiResponse();
  return Array.from(value, parse);
}
function receipts(value: unknown, today: string) {
  if (value === null) return null;
  const data = record(value);
  const days = list(data.days, 7, (entry) => {
    const day = record(entry);
    return {
      date: date(day.date),
      store_vnd: money(day.store_vnd),
      csa_vnd: money(day.csa_vnd),
      store_refund_vnd: money(day.store_refund_vnd),
    };
  });
  // Calendar dates are UTC day indices here, independent of the browser's time zone.
  if (
    days.length !== 7 ||
    days.some((day, i) => Date.parse(today) - Date.parse(day.date) !== (6 - i) * 86400000)
  )
    throw invalidApiResponse();
  const total = money(data.today_total_vnd);
  if (BigInt(total) !== BigInt(days[6].store_vnd) + BigInt(days[6].csa_vnd))
    throw invalidApiResponse();
  return { today_total_vnd: total, days };
}
function round(value: unknown) {
  const row = record(value);
  if ((row.status !== "open" && row.status !== "scheduled") || row.progress !== null)
    throw invalidApiResponse();
  return {
    id: uuid(row.id),
    name: text(row.name),
    status: row.status,
    opens_at: instant(row.opens_at),
    closes_at: instant(row.closes_at),
    delivery_date: date(row.delivery_date),
    progress: row.progress,
  } as const;
}
function product(value: unknown) {
  const row = record(value);
  if (!isCommerceSaleMode(row.sale_mode) || row.sellable !== 0) throw invalidApiResponse();
  return {
    product_id: uuid(row.product_id),
    name: text(row.name),
    sale_mode: row.sale_mode,
    unit_label: text(row.unit_label),
    sellable: row.sellable,
  } as const;
}
export function parseAdminDashboard(value: unknown) {
  const data = record(value);
  const today = date(data.today);
  const as_of = instant(data.as_of);
  if (adminTodayIso(new Date(as_of)) !== today) throw invalidApiResponse();
  const orders = record(data.orders);
  const csa = record(data.csa);
  const stock = record(data.stock);
  return {
    today,
    as_of,
    orders: {
      today_count: count(orders.today_count),
      pending_review: count(orders.pending_review),
      preparing: count(orders.preparing),
      pending_delivery: count(orders.pending_delivery),
      shipping: count(orders.shipping),
      delivered_unconfirmed: count(orders.delivered_unconfirmed),
      overdue: count(orders.overdue),
    },
    receipts: receipts(data.receipts, today),
    csa: {
      active: count(csa.active),
      scheduled: count(csa.scheduled),
      frozen: count(csa.frozen),
      purchase_pending_approval: count(csa.purchase_pending_approval),
      rounds: list(csa.rounds, DASHBOARD_ROUND_LIMIT, round),
    },
    users: { total: count(record(data.users).total) },
    stock: {
      pending_supply_requests: count(stock.pending_supply_requests),
      out_of_stock_products: list(stock.out_of_stock_products, DASHBOARD_PRODUCT_LIMIT, product),
    },
  };
}
export type AdminDashboard = ReturnType<typeof parseAdminDashboard>;
export async function fetchAdminDashboard(locale: AdminLocale, signal?: AbortSignal) {
  const { data } = await apiEnvelope<unknown>(`admin/dashboard?locale=${locale}`, { signal });
  return parseAdminDashboard(data);
}
