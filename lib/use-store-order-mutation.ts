"use client";

import type { QueryClient } from "@tanstack/react-query";

import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { adminMutationControls, useAdminMutationIntent } from "@/lib/admin-mutation-intent";
import {
  isProtectedDataError,
  isUncertainMutationError,
  type ClientApiError,
} from "@/lib/client-error";
import type { StoreOrderIntent } from "@/lib/store-order-action";
import {
  getStoreOrder,
  mutateStoreOrder,
  reflectsStoreOrderAction,
  type StoreOrderConfirmation,
} from "@/lib/store-orders";
import type { StoreOrder } from "@/lib/types";

type Result =
  | { kind: "saved"; order: StoreOrder | null }
  | { kind: "access" | "missing" | "conflict" | "unknown" | "error"; error: ClientApiError };

export function useStoreOrderMutation(orderId: string) {
  const sessionCurrent = useIsAdminQueryScopeCurrent();
  const { intent, controls } = useAdminMutationIntent<StoreOrderIntent, StoreOrderConfirmation>(
    "store-order",
    orderId,
  );

  async function submit(
    request: StoreOrderIntent,
    current: () => boolean,
    onBegin?: () => void,
  ): Promise<Result | undefined> {
    if (!current() || request.orderId !== orderId || controls.read() !== intent) return;
    // Only the original request may retry an unresolved action on this order.
    const replay = intent?.phase === "unknown";
    const attempt = controls.begin(request);
    if (!attempt) return;
    onBegin?.();
    const { action, payload, confirmation } = attempt.payload;
    let updated: StoreOrder | null;
    try {
      updated = await mutateStoreOrder(orderId, action, payload, {
        shouldRedirectToLogin: current,
      });
    } catch (caught) {
      const error = (caught ?? {}) as ClientApiError;
      const denied = error.status === 404 || isProtectedDataError(caught);
      const unknown =
        !denied &&
        (isUncertainMutationError(caught) || (replay && error.message === "csrf_rejected"));
      // A rejected first write is settled. A denied retry cannot establish
      // whether its original request succeeded, so keep that order locked.
      const retire = denied && replay;
      if (
        !sessionCurrent() ||
        !controls.settle(
          attempt,
          retire ? { phase: "retired" } : unknown ? { ...attempt, phase: "unknown" } : null,
        ) ||
        !current()
      )
        return;
      if (denied) return { kind: error.status === 404 ? "missing" : "access", error };
      if (unknown) return { kind: "unknown", error };
      return { kind: error.status === 409 ? "conflict" : "error", error };
    }
    const order = updated && reflectsStoreOrderAction(updated, confirmation) ? updated : null;
    if (
      !sessionCurrent() ||
      !controls.settle(
        attempt,
        current() && order ? null : { phase: "confirmed", receipt: confirmation },
      ) ||
      !current()
    )
      return;
    return { kind: "saved", order };
  }

  return { intent, controls, submit };
}

// Only a read started after the receipt can verify a completed write.
export async function readStoreOrderForListAction(
  client: QueryClient,
  orderId: string,
  signal: AbortSignal,
  current: () => boolean,
) {
  const controls = adminMutationControls<StoreOrderIntent, StoreOrderConfirmation>(
    client,
    "store-order",
    orderId.toLowerCase(),
  );
  const load = () => getStoreOrder(orderId, signal, { shouldRedirectToLogin: current });
  let before = controls.read();
  let order = await load();
  if (!current()) return;
  const after = controls.read();
  if (after?.phase === "confirmed" && after !== before) {
    before = after;
    order = await load();
    if (!current()) return;
  }
  if (
    before?.phase === "confirmed" &&
    controls.read() === before &&
    reflectsStoreOrderAction(order, before.receipt)
  ) {
    controls.clear();
  }
  return order;
}
