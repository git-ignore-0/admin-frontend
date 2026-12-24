import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { adminDictionaries } from "@/lib/admin-i18n";
import { adminNavigation } from "@/lib/admin-navigation";
import {
  canPrintStoreInvoice,
  IdempotencyKeyStore,
  buildStoreOrderQuery,
  formatStoreMoney,
  getStoreOrderActions,
  getStoreOrderPrimaryAction,
  parseStoreQuantity,
  inspectStorePrepareDraft,
  previewStorePreparedTotals,
  reconcileStorePrepareDraft,
  storeDiscountVnd,
} from "@/lib/store-orders";
import {
  addStoreLineEditProducts,
  inspectStoreLineEditDraft,
  rebaseStoreLineEditDraft,
  storeLineEditBase,
  storeLineEditDraftFromOrder,
} from "@/lib/store-line-edit";
import { storeCancellationReason, storeShippingDiscountReason } from "@/lib/store-orders-copy";
import type { StoreOrder } from "@/lib/types";
import {
  discountedOrderFields,
  sourceLineFixture,
  storeOrderFixture,
} from "@/tests/store-orders-fixture";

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
        sort: "delivery_date_asc",
      }),
    ).toBe(
      "page=3&page_size=20&search=NFV-001&status=pending_review&payment_status=unconfirmed&sort=delivery_date_asc",
    );
  });

  it("formats backend decimal strings without converting through Number", () => {
    expect(formatStoreMoney("9007199254740993", "vi")).toContain("9.007.199.254.740.993");
    expect(formatStoreMoney("0", "en")).toContain("0");
  });

  it("lists the actions Core allows, in button order, and never infers them from the status", () => {
    expect(getStoreOrderActions(order())).toEqual(["confirm", "cancel", "change_delivery_date"]);
    expect(getStoreOrderActions(order({ status: "preparing" }))).toEqual([
      "prepare",
      "cancel",
      "change_delivery_date",
    ]);
    expect(getStoreOrderActions(order({ status: "pending_delivery" }))).toEqual([
      "start_delivery",
      "cancel",
      "change_delivery_date",
    ]);
    expect(getStoreOrderActions(order({ status: "shipping" }))).toEqual(["deliver", "cancel"]);
    expect(getStoreOrderActions(order({ status: "delivered" }))).toEqual(["record_payment"]);
    expect(
      getStoreOrderActions(order({ status: "completed", payment_status: "received" })),
    ).toEqual([]);
    expect(getStoreOrderActions(order({ status: "cancelled" }))).toEqual([]);
    expect(
      getStoreOrderActions(order({ allowed_actions: ["delete", "unknown", "cancel"] })),
    ).toEqual(["cancel"]);
    expect(
      getStoreOrderActions(order({ source: "csa_round", status: "pending_delivery" })),
    ).not.toContain("change_delivery_date");
  });

  it("chooses the primary action only from available actions", () => {
    expect(getStoreOrderPrimaryAction(getStoreOrderActions(order()))).toBe("confirm");
    expect(getStoreOrderPrimaryAction(getStoreOrderActions(order({ status: "preparing" })))).toBe(
      "prepare",
    );
    expect(getStoreOrderPrimaryAction(["cancel", "start_delivery"])).toBe("start_delivery");
    expect(getStoreOrderPrimaryAction(["cancel", "deliver"])).toBe("deliver");
    expect(getStoreOrderPrimaryAction(["record_payment"])).toBe("record_payment");
    expect(getStoreOrderPrimaryAction(["start_delivery", "record_payment", "cancel"])).toBe(
      "start_delivery",
    );
    expect(getStoreOrderPrimaryAction(["deliver", "record_payment", "cancel"])).toBe("deliver");
    expect(getStoreOrderPrimaryAction(["cancel", "change_delivery_date"])).toBeNull();
    expect(getStoreOrderPrimaryAction([])).toBeNull();
  });

  describe("prepare draft", () => {
    const farm = { farm_id: "a", farm_name: "Farm A", available_quantity: 3, eligible: true };
    const small = { ...farm, farm_id: "b", available_quantity: 1, eligible: false };

    function preparing() {
      const base = order({ status: "preparing" });
      const [first] = base.lines;
      const second = { ...first, id: "second", product_id: "other-product" };
      return order({
        status: "preparing",
        lines: [first, second],
        source_inventory: {
          refresh_required_before_prepare: true,
          candidates: [],
          product_reservations: [],
          lines: [
            sourceLineFixture(first, [farm, small], "a", "b"),
            sourceLineFixture(second, [farm], null),
          ],
        },
      });
    }

    it("starts from the ordered quantity and the Farm Core suggests", () => {
      const item = preparing();
      const draft = reconcileStorePrepareDraft(item, "vi");
      expect(draft.get(item.lines[0].id)).toEqual({ farmId: "a", quantity: "3", locale: "vi" });
      expect(draft.get("second")).toEqual({ farmId: null, quantity: "3", locale: "vi" });
      const weight = order({
        status: "preparing",
        lines: [{ ...item.lines[0], sale_mode: "weight", quantity: 1500, ordered_quantity: 1500 }],
      });
      expect(reconcileStorePrepareDraft(weight, "vi").get(weight.lines[0].id)?.quantity).toBe(
        "1,5",
      );
    });

    it("requires one usable Farm and a valid quantity for every line", () => {
      const item = preparing();
      const [first] = item.lines;
      const initial = reconcileStorePrepareDraft(item, "vi");
      const incomplete = inspectStorePrepareDraft(item, initial, "vi");
      expect(incomplete.lines).toBeNull();
      expect(incomplete.selections.get("second")?.error).toBe("chooseFarm");
      const complete = new Map(initial).set("second", { farmId: "a", quantity: "3", locale: "vi" });
      expect(inspectStorePrepareDraft(item, complete, "vi").lines).toEqual([
        { line_id: first.id, quantity: 3, farm_id: "a" },
        { line_id: "second", quantity: 3, farm_id: "a" },
      ]);
      const foreign = new Map(complete).set("foreign", {
        farmId: "a",
        quantity: "1",
        locale: "vi",
      });
      expect(inspectStorePrepareDraft(item, foreign, "vi").lines).toBeNull();
      const entry = (farmId: string | null, quantity = "3") => ({
        farmId,
        quantity,
        locale: "vi" as const,
      });
      expect(
        inspectStorePrepareDraft(
          item,
          new Map(complete).set(first.id, entry("b")),
          "vi",
        ).selections.get(first.id)?.error,
      ).toBe("farmIneligible");
      expect(
        inspectStorePrepareDraft(
          item,
          new Map(complete).set(first.id, entry("invalid")),
          "vi",
        ).selections.get(first.id)?.error,
      ).toBe("farmUnavailable");
    });

    it("lets a Farm that cannot fill the order serve the lowered quantity", () => {
      const item = preparing();
      const [first] = item.lines;
      const draft = new Map(reconcileStorePrepareDraft(item, "vi"))
        .set(first.id, { farmId: "b", quantity: "1", locale: "vi" })
        .set("second", { farmId: "a", quantity: "2", locale: "vi" });
      const result = inspectStorePrepareDraft(item, draft, "vi");
      expect(result.selections.get(first.id)?.error).toBeUndefined();
      expect(result.lines).toEqual([
        { line_id: first.id, quantity: 1, farm_id: "b" },
        { line_id: "second", quantity: 2, farm_id: "a" },
      ]);
    });

    it("lets the Admin prepare more than ordered while the Farm holds it", () => {
      const item = preparing();
      const [first] = item.lines;
      const plenty = { ...farm, available_quantity: 5 };
      const raised = order({
        ...item,
        source_inventory: {
          ...item.source_inventory!,
          lines: [
            sourceLineFixture(first, [plenty, small], "a", "b"),
            sourceLineFixture(item.lines[1], [farm], null),
          ],
        },
      });
      const draft = new Map(reconcileStorePrepareDraft(raised, "vi"))
        .set(first.id, { farmId: "a", quantity: "5", locale: "vi" })
        .set("second", { farmId: "a", quantity: "3", locale: "vi" });
      expect(inspectStorePrepareDraft(raised, draft, "vi").lines).toEqual([
        { line_id: first.id, quantity: 5, farm_id: "a" },
        { line_id: "second", quantity: 3, farm_id: "a" },
      ]);
      // The quantity is fine; Farm A simply holds only 3 in the plain fixture.
      const short = inspectStorePrepareDraft(item, draft, "vi").selections.get(first.id);
      expect([short?.quantityError, short?.error]).toEqual([undefined, "farmIneligible"]);
    });

    it.each(["0", "1000", "", "1.5", "abc", "-1"])(
      "rejects the prepared quantity %j",
      (quantity) => {
        const item = preparing();
        const draft = new Map(reconcileStorePrepareDraft(item, "vi")).set(item.lines[0].id, {
          farmId: "a",
          quantity,
          locale: "vi",
        });
        const result = inspectStorePrepareDraft(item, draft, "vi");
        expect(result.selections.get(item.lines[0].id)?.quantityError).toBe("outOfRange");
        expect(result.lines).toBeNull();
      },
    );

    it("parses weights in grams from 1 g, above the ordered weight too", () => {
      const base = order({ status: "preparing" });
      const line = { ...base.lines[0], sale_mode: "weight" as const, quantity: 1500 };
      const item = order({
        status: "preparing",
        lines: [{ ...line, ordered_quantity: 1500 }],
        source_inventory: {
          refresh_required_before_prepare: true,
          candidates: [],
          product_reservations: [],
          lines: [sourceLineFixture(line, [{ ...farm, available_quantity: 2000 }], "a")],
        },
      });
      const prepared = (quantity: string, locale: "vi" | "en" = "vi") =>
        inspectStorePrepareDraft(
          item,
          new Map([[line.id, { farmId: "a", quantity, locale }]]),
          "vi",
        ).lines;
      expect(prepared("0,535")?.[0].quantity).toBe(535);
      expect(prepared("0.535", "en")?.[0].quantity).toBe(535);
      expect(prepared("1,5")?.[0].quantity).toBe(1500);
      expect(prepared("1,501")?.[0].quantity).toBe(1501);
      expect(prepared("1,5011")).toBeNull();
      expect(prepared("0")).toBeNull();
      expect(prepared("0,0001")).toBeNull();
    });

    it.each([0, 100, 101])("enforces the line limit for %i lines", (lineCount) => {
      const item = order();
      const lines = Array.from({ length: lineCount }, (_, index) => ({
        ...item.lines[0],
        id: String(index),
      }));
      const snapshot = order({
        status: "preparing",
        lines,
        source_inventory: {
          refresh_required_before_prepare: true,
          candidates: [],
          product_reservations: [],
          lines: lines.map((line) => sourceLineFixture(line, [farm], "a")),
        },
      });
      expect(
        inspectStorePrepareDraft(snapshot, reconcileStorePrepareDraft(snapshot, "vi"), "vi").lines
          ?.length,
      ).toBe(lineCount === 100 ? 100 : undefined);
    });
  });

  describe("line edit draft", () => {
    const productId = "44444444-4444-4444-8444-444444444444";
    const kept = "22222222-2222-4222-8222-222222222222";
    const removedId = "55555555-5555-4555-8555-555555555555";

    function editable() {
      const base = order({ status: "preparing" });
      const [first] = base.lines;
      const removed = {
        ...first,
        id: removedId,
        product_id: "66666666-6666-4666-8666-666666666666",
        quantity: 0,
        quota_quantity: 0,
        cash_quantity: 0,
        cash_subtotal_vnd: "0",
      };
      return order({
        status: "preparing",
        allowed_actions: ["prepare", "cancel", "edit_lines"],
        lines: [first, removed],
      });
    }

    const product = {
      id: productId,
      sale_mode: "unit" as const,
      retail_price_vnd: "25000",
      min_order_quantity: 1,
    };

    it("starts from the saved lines and leaves out the removed ones", () => {
      const draft = storeLineEditDraftFromOrder(editable(), "vi");
      expect(draft.map((row) => [row.lineId, row.quantity])).toEqual([[kept, "3"]]);
      expect(inspectStoreLineEditDraft(editable(), draft, "vi")).toMatchObject({
        dirty: false,
        lines: [{ line_id: kept, quantity: 3 }],
      });
    });

    it("sends a kept line by id and an added Product with its price and CSA choice", () => {
      const item = editable();
      const added = addStoreLineEditProducts(
        storeLineEditDraftFromOrder(item, "vi"),
        item,
        [product],
        "vi",
      );
      const draft = added.map((row) =>
        row.productId === productId
          ? { ...row, quantity: "2", useQuota: true, farmId: "farm-b" }
          : row,
      );
      expect(inspectStoreLineEditDraft(item, draft, "vi")).toMatchObject({
        dirty: true,
        lines: [
          { line_id: kept, quantity: 3 },
          {
            product_id: productId,
            quantity: 2,
            use_quota: true,
            expected_unit_price_vnd: 25000,
            sale_mode: "unit",
            farm_id: "farm-b",
          },
        ],
      });
    });

    it("asks Farms for an added Product and saves nothing until one is chosen", () => {
      const item = editable();
      const draft = addStoreLineEditProducts(
        storeLineEditDraftFromOrder(item, "vi"),
        item,
        [product],
        "vi",
      ).map((row) => (row.productId === productId ? { ...row, quantity: "2" } : row));
      const inspection = inspectStoreLineEditDraft(item, draft, "vi");
      expect(inspection.lines).toBeNull();
      expect(inspection.errors.get(productId)).toBe("farm");
      expect(inspection.farmRequests).toEqual([
        { product_id: productId, quantity: 2, sale_mode: "unit" },
      ]);
    });

    it("brings a removed line back by its Product at the quantity the customer ordered", () => {
      const item = editable();
      const draft = addStoreLineEditProducts(
        storeLineEditDraftFromOrder(item, "vi"),
        item,
        [{ ...product, id: item.lines[1].product_id }],
        "vi",
      );
      // Core reuses a removed line only when its Product is sent again.
      expect(inspectStoreLineEditDraft(item, draft, "vi").lines).toEqual([
        { line_id: kept, quantity: 3 },
        {
          product_id: item.lines[1].product_id,
          quantity: 3,
          use_quota: false,
          expected_unit_price_vnd: 30000,
          sale_mode: "unit",
        },
      ]);
    });

    it("keeps edits made before another Admin removed or dropped a line", () => {
      const item = editable();
      const draft = [
        ...storeLineEditDraftFromOrder(item, "vi"),
        {
          ...storeLineEditDraftFromOrder(item, "vi")[0],
          key: "gone",
          lineId: "77777777-7777-4777-8777-777777777777",
          productId: "88888888-8888-4888-8888-888888888888",
        },
      ];
      const reloaded = order({
        ...item,
        lines: [
          { ...item.lines[0], quantity: 0, cash_quantity: 0, cash_subtotal_vnd: "0" },
          item.lines[1],
        ],
      });
      const result = inspectStoreLineEditDraft(reloaded, draft, "vi");
      expect(result.lines).toBeNull();
      expect(result.errors.get("gone")).toBe("missing");
      expect(inspectStoreLineEditDraft(reloaded, draft.slice(0, 1), "vi").lines).toEqual([
        {
          product_id: item.lines[0].product_id,
          quantity: 3,
          use_quota: false,
          expected_unit_price_vnd: 30000,
          sale_mode: "unit",
        },
      ]);
    });

    it("never adds a Product twice", () => {
      const item = editable();
      const draft = storeLineEditDraftFromOrder(item, "vi");
      const twice = addStoreLineEditProducts(
        draft,
        item,
        [product, product, { ...product, id: item.lines[0].product_id }],
        "vi",
      );
      expect(twice.map((row) => row.productId)).toEqual([item.lines[0].product_id, productId]);
    });

    it("is dirty after a removal or a new quantity", () => {
      const item = editable();
      const draft = storeLineEditDraftFromOrder(item, "vi");
      expect(inspectStoreLineEditDraft(item, [], "vi")).toMatchObject({ dirty: true, lines: null });
      const changed = [{ ...draft[0], quantity: "5" }];
      expect(inspectStoreLineEditDraft(item, changed, "vi")).toMatchObject({
        dirty: true,
        lines: [{ line_id: kept, quantity: 5 }],
      });
    });

    it("still knows an untouched weighed line after the Admin switches language", () => {
      const [first] = editable().lines;
      const weighed = {
        ...first,
        sale_mode: "weight" as const,
        quantity: 1500,
        ordered_quantity: 1500,
      };
      const before = order({ status: "preparing", lines: [weighed] });
      // Rows typed in Vietnamese ("1,5"); the newer copy is read in English.
      const base = storeLineEditBase(before);
      const draft = storeLineEditDraftFromOrder(before, "vi");
      const after = order({ status: "preparing", lines: [{ ...weighed, quantity: 1200 }] });
      expect(rebaseStoreLineEditDraft(draft, base, after, "en").map((row) => row.quantity)).toEqual(
        ["1.2"],
      );
    });

    it("moves the lines the Admin left alone onto a newer copy of the order", () => {
      const [first] = editable().lines;
      const third = { ...first, id: "99999999-9999-4999-8999-999999999999", product_id: productId };
      const fourth = {
        ...first,
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        product_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      };
      const before = order({ status: "preparing", lines: [first, third, fourth] });
      const base = storeLineEditBase(before);
      // The Admin changes the first line and removes the fourth.
      const draft = storeLineEditDraftFromOrder(before, "vi")
        .filter((row) => row.lineId !== fourth.id)
        .map((row) => (row.lineId === first.id ? { ...row, quantity: "5" } : row));
      // Meanwhile another Admin lowers the third line and adds a fifth.
      const fifth = {
        ...first,
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        product_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        ordered_quantity: 0,
      };
      const after = order({
        status: "preparing",
        lines: [first, { ...third, quantity: 2 }, fourth, fifth],
      });
      const rebased = rebaseStoreLineEditDraft(draft, base, after, "vi");
      expect(rebased.map((row) => [row.lineId, row.quantity])).toEqual([
        [first.id, "5"],
        [third.id, "2"],
        [fifth.id, "3"],
      ]);
      // A line the other Admin removed goes, unless this Admin changed it.
      const removed = order({
        status: "preparing",
        lines: [first, { ...third, quantity: 0 }, fourth],
      });
      expect(rebaseStoreLineEditDraft(draft, base, removed, "vi").map((row) => row.lineId)).toEqual(
        [first.id],
      );
    });

    it.each(["0", "", "1.5", "abc"])("rejects the quantity %j", (quantity) => {
      const item = editable();
      const [row] = storeLineEditDraftFromOrder(item, "vi");
      const result = inspectStoreLineEditDraft(item, [{ ...row, quantity }], "vi");
      expect(result.lines).toBeNull();
      expect(result.errors.get(row.key)).toBe("outOfRange");
    });

    it("prepares only the saved lines that are still on the order", () => {
      const item = editable();
      const draft = new Map(reconcileStorePrepareDraft(item, "vi"));
      expect(item.source_inventory?.lines).toHaveLength(1);
      // The saved quantity is prepared; the edit draft owns any change to it.
      draft.set(kept, { ...draft.get(kept)!, quantity: "1" });
      expect(inspectStorePrepareDraft(item, draft, "vi").lines).toEqual([
        { line_id: kept, quantity: 3, farm_id: "77777777-7777-4777-8777-777777777777" },
      ]);
    });
  });

  // The same cases as Core's test_store_discount, so the preview matches what Core charges.
  it.each([
    ["percent", "10", null, 400_000n, 40_000n],
    ["percent", "10", null, 333_335n, 33_334n],
    ["percent", "12.50", null, 100_000n, 12_500n],
    ["percent", "50", "30000", 100_000n, 30_000n],
    ["fixed", "50000", null, 40_000n, 40_000n],
    ["percent", "10", null, 0n, 0n],
  ] as const)("takes %s %s (max %s) off %s", (type, value, maximum, subtotal, want) => {
    const coupon = {
      code: "A",
      discount_type: type,
      discount_value: value,
      maximum_discount_amount: maximum,
    };
    expect(storeDiscountVnd(coupon, subtotal)).toBe(want);
  });

  describe("prepared totals", () => {
    it("takes the discount on the prepared goods", () => {
      const item = order(discountedOrderFields);
      const totals = previewStorePreparedTotals(item, [{ line_id: item.lines[0].id, quantity: 1 }]);
      expect(totals.discount).toBe(totals.subtotal / 10n);
      expect(totals.total).toBe(totals.subtotal - totals.discount + BigInt(item.shipping_fee_vnd));
    });

    it("lowers the cash part of a line before its CSA quota part", () => {
      const base = order();
      const line = {
        ...base.lines[0],
        id: "mixed",
        unit_price_vnd: "50000",
        quantity: 3,
        ordered_quantity: 3,
        quota_quantity: 2,
        ordered_quota_quantity: 2,
        cash_quantity: 1,
        ordered_cash_quantity: 1,
      };
      const item = { ...base, lines: [line], shipping_fee_vnd: "15000" };
      const totals = (quantity: number) =>
        previewStorePreparedTotals(item, [{ line_id: "mixed", quantity }]);
      expect(totals(3).subtotal).toBe(50000n);
      expect(totals(2).subtotal).toBe(0n);
      expect(totals(2).total).toBe(15000n);
      expect(totals(1).rows[0].cash).toBe(0n);
    });

    it("keeps the unlisted lines and prices weights per kilogram", () => {
      const base = order();
      const weight = {
        ...base.lines[0],
        id: "weight",
        sale_mode: "weight" as const,
        price_basis_quantity: 1000,
        unit_price_vnd: "40000",
        quantity: 2000,
        ordered_quantity: 2000,
        cash_quantity: 2000,
        ordered_cash_quantity: 2000,
      };
      const item = { ...base, lines: [weight, base.lines[0]], shipping_fee_vnd: "20000" };
      const totals = previewStorePreparedTotals(item, [{ line_id: "weight", quantity: 1500 }]);
      expect(totals.rows[0].cash).toBe(60000n);
      expect(totals.subtotal).toBe(150000n);
      expect(totals.total).toBe(170000n);
    });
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

  it("accepts a configurable minimum and maximum", () => {
    expect(parseStoreQuantity("0", 0, 0)).toBe(0);
    expect(parseStoreQuantity("1", 0, 0)).toBeNull();
    expect(parseStoreQuantity("3", 0, 3)).toBe(3);
    expect(parseStoreQuantity("4", 0, 3)).toBeNull();
    expect(parseStoreQuantity("1000000", 0, 2000000)).toBeNull();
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

describe("Store order filters", () => {
  it("keeps payment filters separate from the order states", () => {
    expect(buildStoreOrderQuery({ status: "delivered", paymentStatus: "unconfirmed" })).toBe(
      "page=1&page_size=20&status=delivered&payment_status=unconfirmed",
    );
    expect(buildStoreOrderQuery({ status: "pending_review" })).toBe(
      "page=1&page_size=20&status=pending_review",
    );
    expect(buildStoreOrderQuery({ status: "" })).toBe("page=1&page_size=20");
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
  it.each(["105000", "0"])("confirms an order without a receipt for total %s", (total) => {
    expect(getStoreOrderActions(order({ total_vnd: total }))).toEqual([
      "confirm",
      "cancel",
      "change_delivery_date",
    ]);
  });
  it("records payment only on a delivered order", () => {
    expect(getStoreOrderActions(order({ status: "shipping" }))).not.toContain("record_payment");
    expect(getStoreOrderActions(order({ status: "delivered" }))).toEqual(["record_payment"]);
    expect(
      getStoreOrderActions(order({ status: "completed", payment_status: "received" })),
    ).toEqual([]);
  });
});

describe("Invoice printing", () => {
  it.each([
    ["pending_review", null, false],
    ["preparing", null, false],
    ["cancelled", null, false],
    ["cancelled", "invalid", false],
    ["pending_delivery", "2026-10-31T09:00:00Z", true],
    ["shipping", "2026-10-31T09:00:00Z", true],
    ["delivered", null, true],
    ["completed", null, true],
    ["cancelled", "2026-10-31T09:00:00Z", true],
  ] as const)("%s with prepared_at %s prints: %s", (status, prepared_at, expected) => {
    expect(canPrintStoreInvoice({ status, prepared_at })).toBe(expected);
  });
});
