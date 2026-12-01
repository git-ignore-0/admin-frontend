export function buildBackendTarget(origin: string, path: string[], search: string) {
  const target = new URL(origin);
  // DRF router endpoints use a trailing slash. Next.js normalizes the incoming
  // proxy URL before this handler runs, so the original slash cannot be used
  // to infer the upstream URL shape.
  const trailingSlash =
    path[0] === "admin" && ["testimonials", "workshops"].includes(path[1]) ? "/" : "";
  const encodedPath = path
    .map((segment) =>
      encodeURIComponent(UUID_PATH_SEGMENT.test(segment) ? segment.toLowerCase() : segment),
    )
    .join("/");

  target.pathname = `/api/v1/${encodedPath}${trailingSlash}`;
  target.search = search;
  target.hash = "";

  return target;
}

const READ = new Set(["GET"]);
const CRUD_COLLECTION = new Set(["GET", "POST"]);
const CRUD_DETAIL = new Set(["GET", "PATCH", "DELETE"]);
const BACKEND_SEGMENT = /^[A-Za-z0-9-]+$/u;
export const PROVINCE_CODE = /^[0-9]{2}$/u;
export const MAX_ORDER_LINES = 50;
// Django's uuid converter requires lowercase hyphenated hex in the upstream URL.
// The converter and model UUID fields impose no version or variant constraint.
export const UUID_PATH_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isFarmReceiptPath(path: string[]) {
  const [scope, resource, farm, collection, item, action] = path;
  return (
    scope === "admin" &&
    resource === "farms" &&
    UUID_PATH_SEGMENT.test(farm ?? "") &&
    ((path.length === 5 && ["products", "stock-batches"].includes(collection) && item === "bulk") ||
      (path.length === 5 && collection === "products" && item === "bulk-remove") ||
      (path.length === 6 &&
        collection === "products" &&
        UUID_PATH_SEGMENT.test(item) &&
        action === "re-add"))
  );
}

export function isAllowedBackendRequest(method: string, path: string[]) {
  // Next passes decoded segments. Every allowed literal and identifier uses this alphabet.
  if (path.some((segment) => !BACKEND_SEGMENT.test(segment))) return false;
  const normalizedMethod = method.toUpperCase();
  if (path[0] === "administrative-units") {
    return (
      normalizedMethod === "GET" && path.length === 2 && ["provinces", "wards"].includes(path[1])
    );
  }
  if (path[0] === "public") {
    return normalizedMethod === "GET" && path.length === 2 && path[1] === "shipping-areas";
  }
  if (path[0] !== "admin") return false;

  const [, resource, id, action, extra] = path;
  if (resource === "csa-round-configurations") {
    if (id === undefined) return path.length === 2 && CRUD_COLLECTION.has(normalizedMethod);
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined)
      return path.length === 3 && ["GET", "PATCH", "DELETE"].includes(normalizedMethod);
    return (
      path.length === 4 &&
      ((action === "rounds" && normalizedMethod === "GET") ||
        (["publish", "stop"].includes(action) && normalizedMethod === "POST"))
    );
  }
  if (resource === "csa-rounds") {
    if (id === undefined) return path.length === 2 && normalizedMethod === "GET";
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined)
      return path.length === 3 && ["GET", "PATCH"].includes(normalizedMethod);
    return (
      path.length === 4 &&
      (action === "companion-delivery"
        ? ["GET", "PATCH"].includes(normalizedMethod)
        : action === "selections"
          ? normalizedMethod === "GET"
          : ["publish", "cancel"].includes(action) && normalizedMethod === "POST")
    );
  }
  if (resource === "csa-selections") {
    return (
      path.length === 4 &&
      UUID_PATH_SEGMENT.test(id ?? "") &&
      ((action === "reopen" && normalizedMethod === "POST") ||
        (action === "events" && normalizedMethod === "GET"))
    );
  }
  if (resource === "farm-supply-requests") {
    if (id === undefined) return path.length === 2 && normalizedMethod === "GET";
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    return (
      (path.length === 3 && normalizedMethod === "GET") ||
      (path.length === 4 && ["approve", "reject"].includes(action) && normalizedMethod === "POST")
    );
  }
  if (resource === "farms") {
    if (id === undefined) return path.length === 2 && CRUD_COLLECTION.has(normalizedMethod);
    if (id === "media") {
      if (action === undefined) return path.length === 3 && normalizedMethod === "POST";
      return path.length === 4 && normalizedMethod === "DELETE" && UUID_PATH_SEGMENT.test(action);
    }
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return path.length === 3 && CRUD_DETAIL.has(normalizedMethod);
    if (action === "growth-tracker")
      return path.length === 4 && new Set(["GET", "POST", "PATCH", "DELETE"]).has(normalizedMethod);
    if (action === "farmer-link")
      return (
        (path.length === 4 && ["GET", "POST"].includes(normalizedMethod)) ||
        (path.length === 5 && extra === "rotate" && normalizedMethod === "POST")
      );
    if (action === "available-products") return path.length === 4 && normalizedMethod === "GET";
    if (isFarmReceiptPath(path)) return normalizedMethod === "GET" || normalizedMethod === "POST";
    if (action !== "products") return false;
    if (extra === undefined) return path.length === 4 && READ.has(normalizedMethod);
    if (!UUID_PATH_SEGMENT.test(extra)) return false;
    if (path.length === 5) return normalizedMethod === "GET";
    const sourceAction = path[5];
    if (sourceAction === "history") return path.length === 6 && normalizedMethod === "GET";
    if (sourceAction === "remove") return path.length === 6 && normalizedMethod === "POST";
    if (sourceAction !== "batches") return false;
    if (path.length === 6) return CRUD_COLLECTION.has(normalizedMethod);
    if (!UUID_PATH_SEGMENT.test(path[6] ?? "")) return false;
    if (path.length === 7) return normalizedMethod === "PATCH";
    return path.length === 8 && path[7] === "cancel" && normalizedMethod === "POST";
  }
  if (["store-categories", "store-products"].includes(resource)) {
    if (id === undefined) return path.length === 2 && CRUD_COLLECTION.has(normalizedMethod);
    if (resource === "store-products" && action === "transition") {
      return path.length === 4 && UUID_PATH_SEGMENT.test(id) && normalizedMethod === "POST";
    }
    if (resource === "store-products" && id === "media") {
      if (action === undefined) return path.length === 3 && normalizedMethod === "POST";
      return path.length === 4 && normalizedMethod === "DELETE" && UUID_PATH_SEGMENT.test(action);
    }
    return (
      path.length === 3 &&
      action === undefined &&
      UUID_PATH_SEGMENT.test(id) &&
      CRUD_DETAIL.has(normalizedMethod)
    );
  }
  if (resource === "shipping-settings") {
    return (
      path.length === 3 &&
      PROVINCE_CODE.test(id ?? "") &&
      new Set(["GET", "PUT"]).has(normalizedMethod)
    );
  }
  if (resource === "vouchers" || resource === "csa-coupons") {
    if (id === undefined) return path.length === 2 && CRUD_COLLECTION.has(normalizedMethod);
    if (id === "options") return path.length === 3 && normalizedMethod === "GET";
    if (id === "preview") return path.length === 3 && normalizedMethod === "POST";
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined)
      return path.length === 3 && new Set(["GET", "PATCH"]).has(normalizedMethod);
    return (
      path.length === 4 &&
      normalizedMethod === "POST" &&
      ["activate", "deactivate"].includes(action)
    );
  }
  if (resource === "csa-terms") {
    if (id === undefined) return path.length === 2 && CRUD_COLLECTION.has(normalizedMethod);
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return path.length === 3 && CRUD_DETAIL.has(normalizedMethod);
    return (
      path.length === 4 && normalizedMethod === "POST" && ["clone", "publish"].includes(action)
    );
  }
  if (resource === "membership-price-options") {
    if (!UUID_PATH_SEGMENT.test(id ?? "") || action !== "payment-plans") return false;
    if (extra === undefined) return path.length === 4 && CRUD_COLLECTION.has(normalizedMethod);
    if (!UUID_PATH_SEGMENT.test(extra)) return false;
    if (path.length === 5) return CRUD_DETAIL.has(normalizedMethod);
    return (
      path.length === 6 &&
      normalizedMethod === "POST" &&
      ["activate", "deactivate"].includes(path[5])
    );
  }
  if (resource === "memberships" && UUID_PATH_SEGMENT.test(id ?? "") && action === "contract") {
    return (
      normalizedMethod === "GET" && (path.length === 4 || (path.length === 5 && extra === "pdf"))
    );
  }
  if (resource === "csa-purchase-requests" && action === "payments") {
    return (
      path.length === 6 &&
      normalizedMethod === "POST" &&
      UUID_PATH_SEGMENT.test(id ?? "") &&
      Boolean(extra && /^[1-9]\d*$/u.test(extra)) &&
      (path[5] === "confirm" || path[5] === "reject")
    );
  }
  if (resource === "store-orders") {
    if (id === undefined) return path.length === 2 && CRUD_COLLECTION.has(normalizedMethod);
    if (id === "quote" || id === "close-creation")
      return path.length === 3 && normalizedMethod === "POST";
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return path.length === 3 && normalizedMethod === "GET";
    return (
      path.length === 4 &&
      normalizedMethod === "POST" &&
      [
        "approve",
        "cancel",
        "record-payment",
        "close-refund-request",
        "refund",
        "deliver",
        "restock",
      ].includes(action)
    );
  }
  if (extra !== undefined) return false;

  if (["dashboard"].includes(resource) && id === undefined) return READ.has(normalizedMethod);
  if (resource === "site-settings" && id === undefined)
    return new Set(["GET", "PATCH"]).has(normalizedMethod);
  if (resource === "membership-payment-settings" && id === undefined)
    return new Set(["GET", "PATCH"]).has(normalizedMethod);
  if (resource === "membership-banks" && id === undefined) return normalizedMethod === "GET";
  if (resource === "media" && id === undefined) return normalizedMethod === "POST";

  if (resource === "tracker-farms") {
    if (id === undefined) return CRUD_COLLECTION.has(normalizedMethod);
    if (id === "media") {
      if (action === undefined) return normalizedMethod === "POST";
      return normalizedMethod === "DELETE" && UUID_PATH_SEGMENT.test(action);
    }
    if (id === "reorder" && action === undefined) return normalizedMethod === "PATCH";
    return (
      UUID_PATH_SEGMENT.test(id) &&
      action === undefined &&
      ["PATCH", "DELETE"].includes(normalizedMethod)
    );
  }

  if (resource === "workshops") {
    if (id === undefined) return CRUD_COLLECTION.has(normalizedMethod);
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return CRUD_DETAIL.has(normalizedMethod);
    return ["publish", "unpublish"].includes(action) && normalizedMethod === "POST";
  }

  if (resource === "testimonials") {
    if (id === undefined) return CRUD_COLLECTION.has(normalizedMethod);
    if (id === "media" && action === undefined) return normalizedMethod === "POST";
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return new Set(["GET", "PATCH"]).has(normalizedMethod);
    return ["publish", "hide", "unpublish"].includes(action) && normalizedMethod === "POST";
  }

  if (resource === "users") {
    if (id === undefined) return CRUD_COLLECTION.has(normalizedMethod);
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return READ.has(normalizedMethod);
    if (action === "points") return CRUD_COLLECTION.has(normalizedMethod);
    if (action === "invited-users") return READ.has(normalizedMethod);
    if (action === "shipping-address") return normalizedMethod === "PUT";
    return (
      normalizedMethod === "POST" && ["suspend", "reactivate", "reset-password"].includes(action)
    );
  }

  if (resource === "rewards") {
    if (id === undefined) return CRUD_COLLECTION.has(normalizedMethod);
    if (["reorder", "media"].includes(id) && action === undefined)
      return normalizedMethod === "POST";
    return (
      UUID_PATH_SEGMENT.test(id) &&
      action === undefined &&
      ["GET", "PATCH"].includes(normalizedMethod)
    );
  }

  if (resource === "redemptions") {
    if (id === undefined) return READ.has(normalizedMethod);
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return READ.has(normalizedMethod);
    return ["mark-contacted", "complete", "reject"].includes(action) && normalizedMethod === "POST";
  }

  if (["membership-products", "membership-packages"].includes(resource)) {
    if (id === undefined) return CRUD_COLLECTION.has(normalizedMethod);
    return UUID_PATH_SEGMENT.test(id) && action === undefined && CRUD_DETAIL.has(normalizedMethod);
  }

  if (resource === "memberships") {
    if (id === undefined) return normalizedMethod === "POST";
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return READ.has(normalizedMethod);
    if (action === "history") return normalizedMethod === "GET";
    return action === "revoke" && normalizedMethod === "POST";
  }

  if (resource === "csa-purchase-requests") {
    if (id === undefined) return normalizedMethod === "GET";
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return normalizedMethod === "GET";
    return ["approve", "reject", "mark-refunded"].includes(action) && normalizedMethod === "POST";
  }

  if (resource === "csa-customers") {
    if (id === undefined) return CRUD_COLLECTION.has(normalizedMethod);
    if (action === undefined && (id === "lookup" || id === "from-user")) {
      return normalizedMethod === "POST";
    }
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return normalizedMethod === "GET";
    return action === "link-user" && normalizedMethod === "POST";
  }

  if (resource === "membership-usage") {
    if (id === undefined) return normalizedMethod === "POST";
    if (!UUID_PATH_SEGMENT.test(id)) return false;
    if (action === undefined) return normalizedMethod === "GET";
    return action === "undo" && normalizedMethod === "POST";
  }

  return false;
}
