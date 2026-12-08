import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { adminDictionaries } from "@/lib/admin-i18n";
import { adminNavigation } from "@/lib/admin-navigation";
import {
  IdempotencyKeyStore,
  buildStoreOrderQuery,
  formatStoreMoney,
  getStoreOrderActions,
  getStoreOrderPrimaryAction,
  getStoreOrderDisplayStatus,
  parseStoreQuantity,
  storeOrderStatusQuery,
  storeDeadlineRemainingMs,
  inspectStoreFarmDraft,
  reconcileStoreFarmDraft,
} from "@/lib/store-orders";
import {
  storeCancellationReason,
  storeOrderCountdown,
  storeShippingDiscountReason,
} from "@/lib/store-orders-copy";
import type { StoreOrder } from "@/lib/types";
import { sourceLineFixture, storeOrderFixture } from "@/tests/store-orders-fixture";

function order(overrides: Partial<StoreOrder> = {}) {
  return storeOrderFixture(overrides);
}

describe("Store order admin domain", () => {
  it("adds Store orders to the Store navigation section in both locales", () => {
    for (const locale of ["vi", "en"] as const) {
      const store = adminNavigation(adminDictionaries[locale]).find(
        (section) => section.key === "store",
      );
      expect(store?.items.some((item) => item.href === "/store-orders")).toBe(true);
    }
  });

  it("builds only backend-supported list parameters", () => {
    expect(
      buildStoreOrderQuery({
        page: 3,
        search: " NFV-001 ",
        status: "pending_review",
        paymentStatus: "unconfirmed",
        sort: "deadline_asc",
      }),
    ).toBe(
      "page=3&page_size=20&search=NFV-001&status=pending_review&payment_status=unconfirmed&sort=deadline_asc",
    );
  });

  it("formats backend decimal strings without converting through Number", () => {
    expect(formatStoreMoney("9007199254740993", "vi")).toContain("9.007.199.254.740.993");
    expect(formatStoreMoney("0", "en")).toContain("0");
  });

  it("uses server time rather than the client clock for deadline remaining", () => {
    const receivedAt = Date.parse("2026-10-31T03:00:00Z");
    const clientNow = receivedAt + 60_000;
    expect(storeDeadlineRemainingMs(order(), receivedAt, clientNow)).toBe(7 * 60_000);
  });

  it("exposes only actions valid for the order and payment state", () => {
    expect(getStoreOrderActions(order())).toEqual(["approve", "cancel"]);
    expect(getStoreOrderActions(order({ total_vnd: "0", payment_status: "not_required" }))).toEqual(
      ["approve", "cancel"],
    );
    expect(
      getStoreOrderActions(
        order({ status: "pending_delivery", approved_at: "2026-10-31T10:01:00Z" }),
      ),
    ).toEqual(["cancel", "deliver"]);
    expect(
      getStoreOrderActions(order({ status: "delivered", delivered_at: "2026-11-01T10:00:00Z" })),
    ).toEqual(["record-payment"]);
    expect(
      getStoreOrderActions(order({ status: "completed", payment_status: "received" })),
    ).toEqual([]);
    expect(
      getStoreOrderActions(order({ status: "completed", payment_status: "not_required" })),
    ).toEqual([]);
    expect(
      getStoreOrderActions(
        order({
          status: "cancelled",
          cancelled_at: "x",
          approved_at: "x",
          allocations: [
            {
              id: "allocation-1",
              line_id: order().lines[0].id,
              product_id: order().lines[0].product_id,
              batch_id: "batch-1",
              farm_id: "farm-1",
              farm_name: "Vườn A",
              start_date: "2026-10-30",
              end_date: "2026-11-02",
              quantity: 3,
              restocked_quantity: 1,
              restock_remaining_quantity: 2,
              restock_eligible: true,
              restock_unavailable_reason: null,
            },
          ],
        }),
      ),
    ).toEqual(["restock"]);
  });

  it("chooses the primary action only from available actions", () => {
    expect(getStoreOrderPrimaryAction(getStoreOrderActions(order()))).toBe("approve");
    expect(getStoreOrderPrimaryAction(["cancel", "deliver"])).toBe("deliver");
    expect(getStoreOrderPrimaryAction(["record-payment"])).toBe("record-payment");
    expect(getStoreOrderPrimaryAction(["cancel"])).toBeNull();
    expect(getStoreOrderPrimaryAction(["restock"])).toBeNull();
    expect(getStoreOrderPrimaryAction([])).toBeNull();
  });

  it("requires one eligible farm per current line and rejects foreign or missing drafts", () => {
    const base = order();
    const [first] = base.lines;
    const second = { ...first, id: "second", product_id: "other-product" };
    const farm = { farm_id: "a", farm_name: "Farm A", available_quantity: 3, eligible: true };
    const unavailable = { ...farm, farm_id: "b", eligible: false };
    const item = order({
      lines: [first, second],
      source_inventory: {
        refresh_required_before_approve: true,
        candidates: [],
        product_reservations: [],
        lines: [
          sourceLineFixture(first, [farm, unavailable], "a", "b"),
          sourceLineFixture(second, [farm], null),
        ],
      },
    });
    const initial = reconcileStoreFarmDraft(item);
    const incomplete = inspectStoreFarmDraft(item, initial);
    expect(incomplete.sources).toBeNull();
    expect(incomplete.selections.get(second.id)?.error).toBe("chooseFarm");
    const complete = new Map(initial).set(second.id, "a");
    expect(inspectStoreFarmDraft(item, complete).sources).toEqual([
      { line_id: first.id, farm_id: "a" },
      { line_id: second.id, farm_id: "a" },
    ]);
    expect(inspectStoreFarmDraft(item, new Map(complete).set("foreign", "a")).sources).toBeNull();
    expect(
      inspectStoreFarmDraft(item, new Map(complete).set(first.id, "b")).selections.get(first.id)
        ?.error,
    ).toBe("farmIneligible");
    expect(
      inspectStoreFarmDraft(item, new Map(complete).set(first.id, "invalid")).selections.get(
        first.id,
      )?.error,
    ).toBe("farmUnavailable");
  });

  it.each([
    [4453, "Còn 3 ngày 2 giờ 13 phút"],
    [1440, "Còn 1 ngày"],
    [1500, "Còn 1 ngày 1 giờ"],
    [125, "Còn 2 giờ 5 phút"],
    [60, "Còn 1 giờ"],
    [45, "Còn 45 phút"],
  ])("formats %i minutes", (minutes, label) => {
    expect(storeOrderCountdown(minutes * 60000, "vi")).toBe(label);
  });

  it("formats singular, plural, positive sub-minute, expired and missing deadlines", () => {
    expect(storeOrderCountdown(1501 * 60000, "en")).toBe("1 day 1 hour 1 minute remaining");
    expect(storeOrderCountdown(3002 * 60000, "en")).toBe("2 days 2 hours 2 minutes remaining");
    expect(storeOrderCountdown(59999, "vi")).toBe("Còn dưới 1 phút");
    expect(storeOrderCountdown(1, "en")).toBe("Less than 1 minute remaining");
    expect(storeOrderCountdown(0, "vi")).toBe("Đã hết thời hạn xử lý");
    expect(storeOrderCountdown(null, "en")).toBe("");
  });

  it.each([
    ["1", 1],
    ["0001", 1],
    ["0000001", null],
    ["999999", 999999],
    ["", null],
    ["0", null],
    ["1000000", null],
    ["-2", null],
    ["+2", null],
    ["1.5", null],
    ["1,000", null],
    ["1e3", null],
    ["abc", null],
    ["12abc", null],
    ["12 ", null],
    ["\t12", null],
    ["12\n", null],
    ["1\r2", null],
    ["１２", null],
    ["٩", null],
    ["12₫", null],
    ["12🌱", null],
    ["9007199254740992", null],
    ["9".repeat(600), null],
  ])("parses Store quantity %j before building an action payload", (raw, expected) => {
    expect(parseStoreQuantity(raw, 1)).toBe(expected);
  });

  it("accepts a configurable minimum and maximum for restock eligibility", () => {
    expect(parseStoreQuantity("0", 0, 0)).toBe(0);
    expect(parseStoreQuantity("1", 0, 0)).toBeNull();
    expect(parseStoreQuantity("3", 0, 3)).toBe(3);
    expect(parseStoreQuantity("4", 0, 3)).toBeNull();
    expect(parseStoreQuantity("1000000", 0, 2000000)).toBeNull();
  });

  it.each([0, 100, 101])("enforces the approval limit for %i lines", (lineCount) => {
    const item = order();
    const lines = Array.from({ length: lineCount }, (_, index) => ({
      ...item.lines[0],
      id: String(index),
    }));
    const farm = { farm_id: "a", farm_name: "Farm A", available_quantity: 3, eligible: true };
    const snapshot = order({
      lines,
      source_inventory: {
        refresh_required_before_approve: true,
        candidates: [],
        product_reservations: [],
        lines: lines.map((line) => sourceLineFixture(line, [farm], "a")),
      },
    });
    expect(inspectStoreFarmDraft(snapshot, reconcileStoreFarmDraft(snapshot)).sources?.length).toBe(
      lineCount === 100 ? 100 : undefined,
    );
  });

  it("keeps retry keys for an unchanged restock ledger and rotates only when the selected ledger changes", () => {
    let sequence = 0;
    const keys = new IdempotencyKeyStore(() => `key-${++sequence}`);
    const payload = { allocations: [{ allocation_id: "a", quantity: 1 }] };
    expect(keys.forPayload("restock", payload, { a: 0 })).toBe("key-1");
    expect(keys.forPayload("restock", payload, { a: 0 })).toBe("key-1");
    expect(keys.forPayload("restock", payload, { a: 1 })).toBe("key-2");
    expect(keys.forPayload("restock", payload, { a: 1 })).toBe("key-2");
  });

  it("reuses a key for the same action payload and rotates it after the payload changes", () => {
    let sequence = 0;
    const keys = new IdempotencyKeyStore(() => `key-${++sequence}`);
    expect(keys.forPayload("cancel", { reason: "out of stock" })).toBe("key-1");
    expect(keys.forPayload("cancel", { reason: "out of stock" })).toBe("key-1");
    expect(keys.forPayload("cancel", { reason: "payment missing" })).toBe("key-2");
    expect(keys.forPayload("deliver", {})).toBe("key-3");
  });

  it("localizes known backend reason codes without changing unknown or admin-entered text", () => {
    expect(storeShippingDiscountReason("active_csa_with_csa_product", "en")).toBe(
      "CSA member purchasing a CSA product",
    );
    expect(storeCancellationReason("buyer_cancelled", "vi")).toBe("Khách đã hủy đơn");
    expect(storeCancellationReason("Manual admin reason", "en")).toBe("Manual admin reason");
  });
});

describe("Store order unified status", () => {
  it.each([
    ["pending_review", "not_required", "pending_review"],
    ["pending_review", "received", "pending_review"],
    ["pending_delivery", "unconfirmed", "pending_delivery"],
    ["delivered", "unconfirmed", "delivered"],
    ["completed", "received", "completed"],
    ["cancelled", "unconfirmed", "cancelled"],
  ] as const)("shows %s / %s as one status: %s", (status, payment_status, expected) => {
    expect(getStoreOrderDisplayStatus(order({ status, payment_status }))).toBe(expected);
  });

  it("keeps payment filters separate from the order states", () => {
    expect(buildStoreOrderQuery({ status: "delivered", paymentStatus: "unconfirmed" })).toBe(
      "page=1&page_size=20&status=delivered&payment_status=unconfirmed",
    );
    expect(buildStoreOrderQuery(storeOrderStatusQuery("pending_review"))).toBe(
      "page=1&page_size=20&status=pending_review",
    );
    expect(buildStoreOrderQuery(storeOrderStatusQuery(""))).toBe("page=1&page_size=20");
  });
});

it.each(["__proto__", "constructor", "toString", "hasOwnProperty"])(
  "renders cancellation reason %s as literal text in both locales",
  (reason) => {
    for (const locale of ["vi", "en"] as const) {
      const label = storeCancellationReason(reason, locale);
      expect(label).toBe(reason);
      expect(renderToStaticMarkup(createElement("span", null, label))).toBe(
        `<span>${reason}</span>`,
      );
      expect(storeShippingDiscountReason(reason, locale)).toBe(reason);
    }
  },
);

describe("payment after delivery", () => {
  it.each(["105000", "0"])("approves goods without receipt for total %s", (total) => {
    expect(getStoreOrderActions(order({ total_vnd: total }))).toEqual(["approve", "cancel"]);
  });
  it("records payment only on a delivered order that is not paid yet", () => {
    expect(
      getStoreOrderActions(order({ status: "pending_delivery", approved_at: "x" })),
    ).not.toContain("record-payment");
    expect(getStoreOrderActions(order({ status: "delivered" }))).toEqual(["record-payment"]);
    expect(
      getStoreOrderActions(order({ status: "delivered", payment_status: "received" })),
    ).toEqual([]);
  });
  it("blocks deadline-sensitive order actions but not payment after delivery", () => {
    expect(getStoreOrderActions(order(), { expired: true })).toEqual([]);
    expect(getStoreOrderActions(order({ status: "delivered" }), { expired: true })).toEqual([
      "record-payment",
    ]);
  });
});
