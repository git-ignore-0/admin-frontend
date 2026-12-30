import type { AdminLocale } from "@/lib/admin-i18n";
import { formatWeightKg, parseCommerceQuantity, weightDraftText } from "@/lib/commerce-quantity";
import type {
  StoreOrder,
  StoreReturnDisposition,
  StoreReturnLine,
  StoreReturnLineChoice,
} from "@/lib/types";

export type StoreReturnDraftEntry = {
  selected: boolean;
  quantity: string;
  /** The language the quantity was typed in. */
  locale: AdminLocale;
  disposition: StoreReturnDisposition | null;
};
/** The products the Admin takes back, by order line. */
export type StoreReturnDraft = Record<string, StoreReturnDraftEntry>;
type OrderLine = StoreOrder["lines"][number];

/** Lines removed while preparing were never delivered. */
export function storeReturnableLines(order: Pick<StoreOrder, "lines">) {
  return order.lines.filter((line) => line.quantity > 0);
}

/** A weighed product in kg as typed, any other by the unit. */
export function storeReturnQuantityText(
  entry: Pick<StoreReturnDraftEntry, "quantity" | "locale">,
  line: Pick<OrderLine, "sale_mode">,
  locale: AdminLocale,
) {
  return line.sale_mode === "weight"
    ? weightDraftText(entry.quantity, entry.locale, locale)
    : entry.quantity;
}

function draftFrom(
  order: StoreOrder,
  picked: Map<string, { quantity: number; disposition?: StoreReturnDisposition }>,
  locale: AdminLocale,
): StoreReturnDraft {
  return Object.fromEntries(
    storeReturnableLines(order).map((line) => {
      const choice = picked.get(line.id);
      const quantity = choice?.quantity || line.quantity;
      return [
        line.id,
        {
          selected: Boolean(choice?.quantity),
          quantity:
            line.sale_mode === "weight"
              ? formatWeightKg(quantity, locale, false)
              : String(quantity),
          locale,
          disposition: choice?.disposition ?? null,
        },
      ];
    }),
  );
}

/** What the buyer asked for; without a request nothing, unless there is only one product. */
export function storeReturnDraftFromOrder(
  order: StoreOrder,
  locale: AdminLocale,
): StoreReturnDraft {
  const lines = storeReturnableLines(order);
  const asked = order.return_request
    ? order.return_request.lines.map((row) => [row.line_id, row.requested_quantity] as const)
    : lines.length === 1
      ? [[lines[0].id, lines[0].quantity] as const]
      : [];
  return draftFrom(order, new Map(asked.map(([id, quantity]) => [id, { quantity }])), locale);
}

/** An approval already sent, shown again as it was. */
export function storeReturnDraftFromChoices(
  order: StoreOrder,
  choices: readonly StoreReturnLineChoice[],
  locale: AdminLocale,
): StoreReturnDraft {
  return draftFrom(order, new Map(choices.map((choice) => [choice.line_id, choice])), locale);
}

/** The lines to take back; null while none is picked or a quantity is not valid. */
export function inspectStoreReturnDraft(
  order: StoreOrder,
  draft: StoreReturnDraft,
  locale: AdminLocale,
): { lines: StoreReturnLine[] | null; errors: Record<string, true> } {
  const lines: StoreReturnLine[] = [];
  const errors: Record<string, true> = {};
  for (const line of storeReturnableLines(order)) {
    const entry = draft[line.id];
    if (!entry?.selected) continue;
    const { value } = parseCommerceQuantity(storeReturnQuantityText(entry, line, locale), {
      saleMode: line.sale_mode,
      locale,
      max: line.quantity,
    });
    if (value === undefined) errors[line.id] = true;
    else lines.push({ line_id: line.id, quantity: value });
  }
  return { lines: lines.length && !Object.keys(errors).length ? lines : null, errors };
}
