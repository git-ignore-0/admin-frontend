"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { useToast } from "@/components/toast-provider";
import { isProtectedDataError, requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import { getStoreOrder } from "@/lib/store-orders";
import { readStoreOrderForListAction } from "@/lib/use-store-order-mutation";
import type { StoreOrder } from "@/lib/types";

export type StoreOrderListDialogKind = "print" | "delete" | "note";

// Load the full order only when the selected action needs details missing from a list row.
export function useStoreOrderListDialog(scopeKey: string) {
  const client = useQueryClient();
  const { t } = useAdminI18n();
  const toast = useToast();
  const scope = useAdminRecordScope(scopeKey);
  const latestT = useRef(t);
  latestT.current = t;
  const active = useRef(false);
  const [loadingOrderId, setLoadingOrderId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{
    kind: StoreOrderListDialogKind;
    order: StoreOrder;
    opener: HTMLButtonElement;
  } | null>(null);

  const closeDialog = useCallback(() => {
    scope.retire();
    active.current = false;
    setLoadingOrderId(null);
    setDialog(null);
  }, [scope]);

  useLayoutEffect(() => {
    closeDialog();
  }, [closeDialog, scopeKey]);

  async function openDialog(
    kind: StoreOrderListDialogKind,
    orderId: string,
    opener: HTMLButtonElement,
    onUnavailable: (reason: "access" | "missing", message: string) => void,
    isCurrentLocation = () => true,
  ) {
    if (!scope.capture()() || !isCurrentLocation() || active.current) return;
    const read = scope.beginRead();
    const isCurrent = () => read.current() && isCurrentLocation();
    active.current = true;
    setLoadingOrderId(orderId);
    try {
      const order =
        kind === "print"
          ? await getStoreOrder(orderId, read.signal, { shouldRedirectToLogin: isCurrent })
          : await readStoreOrderForListAction(client, orderId, read.signal, isCurrent);
      if (!order || !isCurrent()) return;
      setDialog({ kind, order, opener });
    } catch (caught) {
      if (!isCurrent()) return;
      const message = requestErrorMessage(caught, latestT.current);
      const error = caught as ClientApiError | null;
      if (isProtectedDataError(caught)) onUnavailable("access", message);
      else if (error?.status === 404 && error.message === "store_order_not_found")
        onUnavailable("missing", message);
      toast(message, "error");
    } finally {
      if (read.current()) {
        active.current = false;
        setLoadingOrderId(null);
      }
    }
  }

  return { openDialog, dialog, loadingOrderId, closeDialog };
}
