import { expect, it } from "vitest";
import { parseAdminDashboard } from "@/lib/admin-dashboard";
import { isAllowedBackendRequest } from "@/lib/backend-target";
import { snapshot } from "./dashboard-fixture";
const data = snapshot();
it("preserves exact VND, nullable progress and unavailable receipts", () => {
  expect(parseAdminDashboard(data)).toEqual(data);
  expect(parseAdminDashboard({ ...data, receipts: null }).receipts).toBeNull();
});
it.each([-1, NaN, 1.5, Number.MAX_SAFE_INTEGER + 1])("rejects count %s", (total) => {
  expect(() => parseAdminDashboard({ ...data, users: { total } })).toThrow("invalid_response");
});
it.each(["-1", "1.0", "1e2", "", " 1", "01", 1])("rejects VND %s", (store_vnd) => {
  const d = snapshot();
  Object.assign(d.receipts.days[0], { store_vnd });
  expect(() => parseAdminDashboard(d)).toThrow("invalid_response");
});
it.each([
  (d: typeof data) => d.receipts.days.pop(),
  (d: typeof data) => d.receipts.days.reverse(),
  (d: typeof data) => (d.receipts.days[0].date = "2025-12-31"),
  (d: typeof data) => (d.receipts.days[6].date = "2026-01-08"),
  (d: typeof data) => (d.receipts.today_total_vnd = "9007199254740992"),
  (d: typeof data) => (d.as_of = "2026-01-06T16:59:59Z"),
  (d: typeof data) => (d.csa.rounds[0].delivery_date = "2026-02-30"),
  (d: typeof data) => (d.csa.rounds[0].id = "x"),
  (d: typeof data) => (d.csa.rounds[0].status = "closed"),
  (d: typeof data) => Object.assign(d.csa.rounds[0], { progress: 0 }),
  (d: typeof data) => (d.csa.rounds = Array(4).fill(d.csa.rounds[0])),
  (d: typeof data) =>
    (d.stock.out_of_stock_products = Array(6).fill(d.stock.out_of_stock_products[0])),
  (d: typeof data) => (d.stock.out_of_stock_products[0].sale_mode = "bulk"),
  (d: typeof data) => (d.stock.out_of_stock_products[0].sellable = 1),
  (d: typeof data) => Reflect.deleteProperty(d, "receipts"),
])("rejects broken snapshot %#", (mutate) => {
  const d = snapshot();
  mutate(d);
  expect(() => parseAdminDashboard(d)).toThrow("invalid_response");
});
it("exposes only the exact GET resource", () => {
  const path = ["admin", "dashboard"];
  expect(isAllowedBackendRequest("GET", path)).toBe(true);
  for (const method of ["POST", "PATCH", "PUT", "DELETE", "HEAD"])
    expect(isAllowedBackendRequest(method, path)).toBe(false);
  for (const segments of [
    [...path, "extra"],
    ["admin", "dashboard/"],
    ["dashboard"],
    ["admin", "..", "dashboard"],
  ])
    expect(isAllowedBackendRequest("GET", segments)).toBe(false);
});
