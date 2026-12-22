import type { StoreOrderGuest } from "@/lib/admin-store-order-api";
import {
  apiErrorContext,
  apiErrorFields,
  isApiObject,
  type ClientApiError,
} from "@/lib/client-error";
import type { StoreOrderDraft } from "@/lib/store-order-draft";
import type { StoreProduct } from "@/lib/types";

type LineFieldIssues = { quantity?: string; unitPrice?: string; product?: string; farm?: string };
const guestFields = [
  "recipient_name",
  "phone_number",
  "province_code",
  "ward_code",
  "address",
] as const;

function hasIssue(issue: unknown): boolean {
  return (
    (typeof issue === "string" && issue.length > 0) ||
    (Array.isArray(issue) && issue.some(hasIssue)) ||
    (isApiObject(issue) && Boolean(issue.code || issue.message))
  );
}

/** Core answers a code it refuses with a `coupon_*` code, as it does at the website checkout. */
export function isStoreOrderCouponError(problem: ClientApiError | undefined) {
  return problem?.message.startsWith("coupon_") ?? false;
}

export function storeOrderCreateErrors(
  problem: ClientApiError | undefined,
  products: Pick<StoreProduct, "id" | "sale_mode">[],
  invalid: string,
  quantity: (mode: StoreProduct["sale_mode"]) => string,
  price: string,
  unavailable: string,
  stockChanged: string,
  farmInvalid: string,
) {
  const fields: Record<string, unknown> =
    problem?.message === "validation_error" || problem?.status === 400
      ? { ...problem.payload, ...apiErrorFields(problem) }
      : {};
  const buyer: Partial<Record<keyof StoreOrderGuest | "user", string>> = {};
  const guest = isApiObject(fields.guest) ? fields.guest : {};
  for (const key of guestFields) {
    if (hasIssue(guest[key]) || hasIssue(fields[key])) buyer[key] = invalid;
  }
  if (hasIssue(fields.buyer_user_id)) buyer.user = invalid;
  const lines: Record<string, LineFieldIssues> = {};
  if (Array.isArray(fields.lines)) {
    fields.lines.forEach((row, index) => {
      const product = products[index];
      if (!product || !isApiObject(row)) return;
      const issue: LineFieldIssues = {};
      if (hasIssue(row.quantity)) issue.quantity = quantity(product.sale_mode);
      if (hasIssue(row.unit_price_vnd)) issue.unitPrice = price;
      if (hasIssue(row.farm_id)) issue.farm = farmInvalid;
      if (hasIssue(row.product_id) || hasIssue(row.sale_mode) || hasIssue(row.non_field_errors))
        issue.product = unavailable;
      if (Object.keys(issue).length) lines[product.id] = issue;
    });
  }
  const context = apiErrorContext<unknown>(problem);
  const details = isApiObject(context) ? context : {};
  const unavailableIds = details.product_ids;
  if (problem?.message === "store_product_changed" && Array.isArray(unavailableIds)) {
    for (const { id } of products) {
      if (unavailableIds.includes(id)) lines[id] = { ...lines[id], product: unavailable };
    }
  }
  const affectedProduct = products.find(({ id }) => id === details.product_id);
  if (affectedProduct && problem?.message === "store_farm_invalid") {
    lines[affectedProduct.id] = { ...lines[affectedProduct.id], farm: farmInvalid };
  }
  if (
    affectedProduct &&
    (problem?.message === "store_stock_changed" ||
      problem?.message === "store_quantity_invalid" ||
      (problem?.message === "store_requote_required" && details.reason === "stock_changed"))
  ) {
    const { id, sale_mode } = affectedProduct;
    lines[id] = {
      ...lines[id],
      quantity: problem?.message === "store_quantity_invalid" ? quantity(sale_mode) : stockChanged,
    };
  }
  return {
    buyer,
    lines,
    status: hasIssue(fields.initial_status) || hasIssue(fields.kind),
    placedAt: hasIssue(fields.placed_at) || problem?.message === "store_placed_at_invalid",
    deliveredAt: hasIssue(fields.delivered_at) || problem?.message === "store_delivered_at_invalid",
    date: hasIssue(fields.delivery_date) || problem?.message === "store_delivery_date_invalid",
    note: hasIssue(fields.admin_note),
    customerNote: hasIssue(fields.customer_note),
    coupon: hasIssue(fields.coupon_code) || isStoreOrderCouponError(problem),
    shipping: hasIssue(fields.shipping_fee_vnd) ? price : undefined,
    products: hasIssue(fields.lines),
  };
}

export function keepUnchangedOrderErrors(
  errors: ReturnType<typeof storeOrderCreateErrors>,
  submitted: StoreOrderDraft | undefined,
  draft: StoreOrderDraft,
) {
  if (!submitted || submitted === draft) return errors;
  for (const field of guestFields) {
    if (draft.buyerType !== submitted.buyerType || draft.guest[field] !== submitted.guest[field]) {
      delete errors.buyer[field];
    }
  }
  if (draft.buyerType !== submitted.buyerType || draft.userId !== submitted.userId) {
    delete errors.buyer.user;
  }
  const changedStatus = draft.status !== submitted.status;
  const originalLines = new Map(submitted.lines.map((line) => [line.product.id, line]));
  const currentLines = new Map(draft.lines.map((line) => [line.product.id, line]));
  for (const [id, fields] of Object.entries(errors.lines)) {
    const original = originalLines.get(id);
    const current = currentLines.get(id);
    if (!original || !current || current.product !== original.product) {
      delete errors.lines[id];
    } else {
      if (current.quantity !== original.quantity) delete fields.quantity;
      if (current.unitPrice !== original.unitPrice) delete fields.unitPrice;
      if (current.farmId !== original.farmId || changedStatus) delete fields.farm;
    }
  }
  if (changedStatus) errors.status = false;
  if (changedStatus || draft.deliveryDate !== submitted.deliveryDate) errors.date = false;
  if (
    changedStatus ||
    draft.placedAt.date !== submitted.placedAt.date ||
    draft.placedAt.time !== submitted.placedAt.time
  ) {
    errors.placedAt = false;
    errors.date = false;
  }
  if (
    changedStatus ||
    draft.deliveredAt.date !== submitted.deliveredAt.date ||
    draft.deliveredAt.time !== submitted.deliveredAt.time
  )
    errors.deliveredAt = false;
  if (draft.adminNote !== submitted.adminNote) errors.note = false;
  if (draft.customerNote !== submitted.customerNote) errors.customerNote = false;
  if (draft.couponCode !== submitted.couponCode) errors.coupon = false;
  if (changedStatus || draft.shippingFee !== submitted.shippingFee) errors.shipping = undefined;
  if (draft.lines.length !== submitted.lines.length) errors.products = false;
  return errors;
}
