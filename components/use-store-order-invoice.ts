"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { useToast } from "@/components/toast-provider";
import { isProtectedDataError, requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import { getStoreOrder } from "@/lib/store-orders";
import type { StoreOrder } from "@/lib/types";

// The list rows carry no line items: load the full order, then open the invoice.
export function useStoreOrderInvoice(scopeKey: string) {
  const { t } = useAdminI18n();
  const toast = useToast();
  const scope = useAdminRecordScope(scopeKey);
  const latestT = useRef(t);
  latestT.current = t;
  const active = useRef(false);
  const [loadingOrderId, setLoadingOrderId] = useState<string | null>(null);
  const [invoice, setInvoice] = useState<{ order: StoreOrder; opener: HTMLButtonElement } | null>(
    null,
  );

  const closeInvoice = useCallback(() => {
    scope.retire();
    active.current = false;
    setLoadingOrderId(null);
    setInvoice(null);
  }, [scope]);

  useLayoutEffect(() => {
    closeInvoice();
  }, [closeInvoice, scopeKey]);

  async function openInvoice(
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
      const order = await getStoreOrder(orderId, read.signal, {
        shouldRedirectToLogin: isCurrent,
      });
      if (!isCurrent()) return;
      setInvoice({ order, opener });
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

  return { openInvoice, invoice, loadingOrderId, closeInvoice };
}
