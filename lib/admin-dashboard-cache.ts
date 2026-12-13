import type { QueryClient } from "@tanstack/react-query";

export const dashboardKey = ["admin-dashboard"] as const;
export const DASHBOARD_CHANGED_EVENT = "nfv-admin-dashboard-changed";

// Both imperative writes and TanStack mutations pass through the Admin BFF client.
export function affectsDashboard([scope, resource, id, action]: string[]) {
  if (scope !== "admin" || id === "media") return false;
  switch (resource) {
    case "store-orders":
      return (
        !["quote", "farm-options", "close-creation"].includes(id) &&
        !["share", "edit-note"].includes(action)
      );
    case "users":
      return !id || !action || action === "suspend" || action === "reactivate";
    case "farms":
      return !action || action === "products" || action === "stock-batches";
    default:
      return [
        "csa-purchase-requests",
        "memberships",
        "csa-round-configurations",
        "csa-rounds",
        "csa-selections",
        "farm-supply-requests",
        "store-categories",
        "store-products",
      ].includes(resource);
  }
}

export async function invalidateDashboard(client: QueryClient) {
  // Even an initial GET can predate the write. Invalidation alone would join it.
  const filters = { queryKey: dashboardKey };
  await client.cancelQueries(filters);
  await client.invalidateQueries(filters, { cancelRefetch: false });
}
