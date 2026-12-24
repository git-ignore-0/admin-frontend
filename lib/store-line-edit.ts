import type { AdminLocale } from "@/lib/admin-i18n";
import { MAX_ORDER_LINES } from "@/lib/backend-target";
import type { CommerceSaleMode } from "@/lib/commerce-quantity";
import { newStoreOrderProductLine } from "@/lib/store-order-draft";
import { parsePrepareQuantity, storeQuantityText } from "@/lib/store-orders";
import type { StoreEditLine, StoreOrder, StoreProduct } from "@/lib/types";

/** What the line editor needs of a Product the Admin adds while preparing. */
export type StoreLineEditProduct = Pick<
  StoreProduct,
  "id" | "retail_price_vnd" | "sale_mode" | "min_order_quantity"
> &
  Partial<Pick<StoreProduct, "status" | "max_order_quantity">>;

/** One row of the line editor: a line already on the order, or a Product added. */
export type StoreLineEditRow<P extends StoreLineEditProduct = StoreLineEditProduct> = {
  key: string;
  /** The order line, also for a line removed earlier and brought back; `null` when new. */
  lineId: string | null;
  productId: string;
  saleMode: CommerceSaleMode;
  quantity: string;
  locale: AdminLocale;
  /** Asked only for a Product added: a line already on the order keeps its points. */
  useQuota: boolean;
  /** Present only on a Product added; its price is what the Admin agrees to charge. */
  product: P | null;
  /** The saved line's name, shown should another Admin drop the line meanwhile. */
  name?: string;
  /** A Product added is held at the Farm the Admin picks, as when recording an order. */
  farmId?: string;
  /** The Farm taken back once its stock no longer covered the quantity. */
  rejectedFarmId?: string;
};

export type StoreLineEditDraft<P extends StoreLineEditProduct = StoreLineEditProduct> =
  readonly StoreLineEditRow<P>[];

function rowFromLine(line: StoreOrder["lines"][number], quantity: number, locale: AdminLocale) {
  return {
    key: line.id.toLowerCase(),
    lineId: line.id,
    productId: line.product_id.toLowerCase(),
    saleMode: line.sale_mode ?? "unit",
    quantity: storeQuantityText(quantity, line.sale_mode, locale),
    locale,
    useQuota: false,
    product: null,
    name: line.name,
  } satisfies StoreLineEditRow;
}

/** The saved lines; a line removed while preparing (quantity 0) is not shown. */
export function storeLineEditDraftFromOrder<P extends StoreLineEditProduct = StoreLineEditProduct>(
  order: StoreOrder,
  locale: AdminLocale,
): StoreLineEditDraft<P> {
  return order.lines
    .filter((line) => line.quantity > 0)
    .map((line) => rowFromLine(line, line.quantity, locale));
}

/** The saved quantity of each line when the Admin began editing, by Product. */
export type StoreLineEditBase = ReadonlyMap<string, number>;

export function storeLineEditBase(order: StoreOrder): StoreLineEditBase {
  return new Map(
    order.lines
      .filter((line) => line.quantity > 0)
      .map((line) => [line.product_id.toLowerCase(), line.quantity]),
  );
}

/**
 * Carries edits onto a newer copy of the order: a row the Admin left alone follows the
 * order (and goes if it is no longer there), a row they changed, added or removed stays as
 * they left it, and a line someone else added appears.
 */
export function rebaseStoreLineEditDraft<P extends StoreLineEditProduct>(
  draft: StoreLineEditDraft<P>,
  base: StoreLineEditBase,
  order: StoreOrder,
  locale: AdminLocale,
): StoreLineEditDraft<P> {
  const current = new Map(
    storeLineEditDraftFromOrder<P>(order, locale).map((row) => [row.productId, row]),
  );
  const rows: StoreLineEditRow<P>[] = [];
  for (const row of draft) {
    // By value, not text: the Admin may have typed in another language.
    const quantity = parsePrepareQuantity(row, { sale_mode: row.saleMode }, locale);
    const untouched = !row.product && quantity !== null && base.get(row.productId) === quantity;
    const now = current.get(row.productId);
    if (!untouched) rows.push(row);
    else if (now) rows.push(now);
  }
  const listed = new Set(draft.map((row) => row.productId));
  for (const [productId, row] of current)
    if (!listed.has(productId) && !base.has(productId)) rows.push(row);
  return rows;
}

/**
 * Adds the picked Products once each. A Product still on the order comes back as its own
 * line, at the quantity saved or, once removed, the quantity the customer ordered.
 */
export function addStoreLineEditProducts<P extends StoreLineEditProduct>(
  draft: StoreLineEditDraft<P>,
  order: StoreOrder,
  products: readonly P[],
  locale: AdminLocale,
): StoreLineEditDraft<P> {
  const taken = new Set(draft.map((row) => row.productId));
  const rows = [...draft];
  for (const product of products) {
    const productId = product.id.toLowerCase();
    if (taken.has(productId) || rows.length >= MAX_ORDER_LINES) continue;
    taken.add(productId);
    const line = order.lines.find((item) => item.product_id.toLowerCase() === productId);
    if (line) {
      rows.push(rowFromLine(line, line.quantity || line.ordered_quantity, locale));
      continue;
    }
    rows.push({
      key: productId,
      lineId: null,
      productId,
      saleMode: product.sale_mode ?? "unit",
      quantity: newStoreOrderProductLine(
        { status: "active", max_order_quantity: undefined, ...product },
        "preparing",
        locale,
      ).quantity,
      locale,
      useQuota: false,
      product,
    });
  }
  return rows;
}

/** The least a row accepts: a weighed Product added keeps its purchase minimum. */
export function storeLineEditMinimum(row: Pick<StoreLineEditRow, "product" | "saleMode">) {
  return row.product && row.saleMode === "weight" ? (row.product.min_order_quantity ?? 1) : 1;
}

function wirePrice(vnd: string) {
  const price = Number(vnd);
  return /^[1-9][0-9]*$/u.test(vnd) && Number.isSafeInteger(price) ? price : null;
}

/**
 * Checks the editor against the saved order: `dirty` once a line is added, removed or
 * changed; `lines` is the request body, or `null` while any row is invalid or none is left.
 */
export function inspectStoreLineEditDraft(
  order: StoreOrder,
  draft: StoreLineEditDraft,
  locale: AdminLocale,
) {
  const saved = new Map(order.lines.map((line) => [line.id.toLowerCase(), line]));
  const byProduct = new Map(order.lines.map((line) => [line.product_id.toLowerCase(), line]));
  const errors = new Map<string, "outOfRange" | "missing" | "farm">();
  const lines: StoreEditLine[] = [];
  // What to ask Farms for: each Product added with a valid quantity.
  const farmRequests: { product_id: string; quantity: number; sale_mode: CommerceSaleMode }[] = [];
  let dirty = draft.length !== order.lines.filter((line) => line.quantity > 0).length;
  for (const row of draft) {
    // By Product too: a draft kept across a reload may name a line another Admin changed.
    const line =
      (row.lineId && saved.get(row.lineId.toLowerCase())) || byProduct.get(row.productId);
    const quantity = parsePrepareQuantity(
      row,
      { sale_mode: row.saleMode },
      locale,
      storeLineEditMinimum(row),
    );
    if (!line || quantity !== line.quantity) dirty = true;
    if (quantity === null) {
      errors.set(row.key, "outOfRange");
      continue;
    }
    if (line?.quantity) {
      lines.push({ line_id: line.id, quantity });
      continue;
    }
    if (line) {
      // Core brings a removed line back only by its Product, at its ordered price and
      // points, so the price sent is the one it already has and CSA is not asked again.
      const price = wirePrice(line.unit_price_vnd);
      if (price)
        lines.push({
          product_id: line.product_id,
          quantity,
          use_quota: false,
          expected_unit_price_vnd: price,
          sale_mode: line.sale_mode ?? row.saleMode,
        });
      continue;
    }
    const price = row.product && wirePrice(row.product.retail_price_vnd);
    if (!row.product || row.lineId || !price) {
      // The line went while this draft was kept: Core dropped a Product added earlier.
      errors.set(row.key, "missing");
      continue;
    }
    farmRequests.push({ product_id: row.product.id, quantity, sale_mode: row.saleMode });
    if (!row.farmId) {
      errors.set(row.key, "farm");
      continue;
    }
    lines.push({
      product_id: row.product.id,
      quantity,
      use_quota: row.useQuota,
      expected_unit_price_vnd: price,
      sale_mode: row.saleMode,
      farm_id: row.farmId,
    });
  }
  const valid =
    draft.length > 0 && draft.length <= MAX_ORDER_LINES && lines.length === draft.length;
  return { lines: valid ? lines : null, dirty, errors, farmRequests };
}
