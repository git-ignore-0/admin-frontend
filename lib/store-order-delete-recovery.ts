import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { isApiObject } from "@/lib/client-error";

export type StoreOrderDeleteRecovery = { key: string; code: string; farmIds: string[] };

function recoverySlot(orderId: string) {
  const session = document.querySelector<HTMLElement>("[data-admin-session]")?.dataset.adminSession;
  return session ? `nfv-admin-store-order-delete:v1:${session}:${orderId.toLowerCase()}` : null;
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATH_SEGMENT.test(value);
}

export function readStoreOrderDeleteRecovery(
  orderId: string,
): StoreOrderDeleteRecovery | "unavailable" | null {
  const slot = recoverySlot(orderId);
  if (!slot) return "unavailable";
  try {
    const raw = window.sessionStorage.getItem(slot);
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (
      !isApiObject(value) ||
      !isUuid(value.key) ||
      typeof value.code !== "string" ||
      !Array.isArray(value.farmIds) ||
      !value.farmIds.every(isUuid)
    )
      return "unavailable";
    return { key: value.key, code: value.code, farmIds: value.farmIds };
  } catch {
    return "unavailable";
  }
}

export function writeStoreOrderDeleteRecovery(
  orderId: string,
  recovery: StoreOrderDeleteRecovery | null,
) {
  const slot = recoverySlot(orderId);
  if (!slot) return false;
  try {
    if (recovery) window.sessionStorage.setItem(slot, JSON.stringify(recovery));
    else window.sessionStorage.removeItem(slot);
    return true;
  } catch {
    return false;
  }
}
