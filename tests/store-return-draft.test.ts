import { expect, it } from "vitest";
import {
  inspectStoreReturnDraft,
  storeReturnDraftFromChoices,
  storeReturnDraftFromOrder,
} from "@/lib/store-return-draft";
import type { StoreOrder } from "@/lib/types";
import { storeOrderFixture } from "@/tests/store-orders-fixture";

const base = storeOrderFixture().lines[0];
const unit = { ...base, id: "a1111111-1111-4111-8111-111111111111", quantity: 2 };
const weight = {
  ...base,
  id: "b1111111-1111-4111-8111-111111111111",
  sale_mode: "weight" as const,
  price_basis_quantity: 1000 as const,
  quantity: 1500,
};
const removed = { ...base, id: "c1111111-1111-4111-8111-111111111111", quantity: 0 };

function order(lines: StoreOrder["lines"], asked?: Array<[string, number]>) {
  return storeOrderFixture({
    lines,
    return_request: asked
      ? {
          status: "pending",
          reason: "Dập",
          rejection_reason: null,
          created_at: "2026-10-31T10:00:00Z",
          decided_at: null,
          refund_vnd: "0",
          refund_coins: "0",
          images: [],
          lines: asked.map(([line_id, requested_quantity]) => ({
            line_id,
            requested_quantity,
            approved_quantity: null,
            refund_vnd: null,
          })),
        }
      : null,
  });
}

it("starts from what the buyer asked for and leaves out removed lines", () => {
  const asked = order([unit, weight, removed], [[weight.id, 300]]);
  const draft = storeReturnDraftFromOrder(asked, "vi");
  expect(Object.keys(draft)).toEqual([unit.id, weight.id]);
  expect(draft[unit.id].selected).toBe(false);
  expect(draft[weight.id]).toMatchObject({ selected: true, quantity: "0,3", disposition: null });
  expect(inspectStoreReturnDraft(asked, draft, "vi")).toEqual({
    lines: [{ line_id: weight.id, quantity: 300 }],
    errors: {},
  });
});

it("picks nothing without a request, unless the order has one product", () => {
  const several = order([unit, weight]);
  const draft = storeReturnDraftFromOrder(several, "vi");
  expect(Object.values(draft).some((entry) => entry.selected)).toBe(false);
  expect(inspectStoreReturnDraft(several, draft, "vi")).toEqual({ lines: null, errors: {} });
  const single = order([unit, removed]);
  expect(
    inspectStoreReturnDraft(single, storeReturnDraftFromOrder(single, "vi"), "vi").lines,
  ).toEqual([{ line_id: unit.id, quantity: 2 }]);
});

it.each(["", "0", "3", "1,5", "abc"])("refuses %j of 2 units", (quantity) => {
  const single = order([unit]);
  const draft = storeReturnDraftFromOrder(single, "vi");
  draft[unit.id] = { ...draft[unit.id], quantity };
  expect(inspectStoreReturnDraft(single, draft, "vi")).toEqual({
    lines: null,
    errors: { [unit.id]: true },
  });
});

it.each([
  ["0", null],
  ["1,501", null],
  ["1,5", 1500],
  ["0,3", 300],
])("reads %s kg of 1.5 kg", (quantity, grams) => {
  const single = order([weight]);
  const draft = storeReturnDraftFromOrder(single, "vi");
  draft[weight.id] = { ...draft[weight.id], quantity };
  expect(inspectStoreReturnDraft(single, draft, "vi").lines).toEqual(
    grams === null ? null : [{ line_id: weight.id, quantity: grams }],
  );
});

it("reads a weight typed in the other language", () => {
  const single = order([weight]);
  const draft = storeReturnDraftFromOrder(single, "vi");
  draft[weight.id] = { ...draft[weight.id], quantity: "0,3" };
  expect(inspectStoreReturnDraft(single, draft, "en").lines?.[0].quantity).toBe(300);
});

it("shows again exactly what was sent", () => {
  const draft = storeReturnDraftFromChoices(
    order([unit, weight], [[weight.id, 300]]),
    [{ line_id: unit.id, quantity: 1, disposition: "discard" }],
    "vi",
  );
  expect(draft[unit.id]).toMatchObject({ selected: true, quantity: "1", disposition: "discard" });
  expect(draft[weight.id].selected).toBe(false);
});
