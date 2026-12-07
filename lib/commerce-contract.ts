import type { CommerceSaleMode } from "@/lib/commerce-quantity";

export const COMMERCE_CONTRACT_HEADER = "X-NFV-Commerce-Contract";

export function usesCommerceContract(path: readonly string[]) {
  const [scope, resource, endpoint, branch] = path;
  if (scope === "farmer")
    // Categories follow the contract too: under v2 they include weight-only categories.
    return resource === "products" || resource === "supply-requests" || resource === "categories";
  if (scope !== "admin") return false;
  if (resource === "store-products") return path[2] !== "media";
  if (resource === "store-orders" || resource === "farm-supply-requests") return true;
  if (resource === "stock-history" || resource === "stock-ledger") return path.length === 2;
  if (resource === "vouchers" || resource === "csa-coupons") {
    return path.length === 3 && endpoint === "preview";
  }
  return (
    resource === "farms" && ["products", "available-products", "stock-batches"].includes(branch)
  );
}

export function validCommerceContract(value: string | null) {
  return value === null || value === "1" || value === "2";
}

// Legacy commands keep their original wire contract when replayed after an upgrade.
export function commerceCommandVersion(items: readonly { sale_mode?: string }[]) {
  return items.some((item) => item.sale_mode !== undefined) ? "2" : "1";
}

// Upgrade only editable drafts. A submitted intent must keep its original bytes and version.
export function withCommerceLineModes<T extends object>(
  items: (T & { sale_mode?: CommerceSaleMode })[],
) {
  if (commerceCommandVersion(items) === "1") return items;
  return items.map((item) =>
    item.sale_mode === undefined ? { ...item, sale_mode: "unit" as const } : item,
  );
}
