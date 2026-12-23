"use client";

import { useDebouncedValue } from "@mantine/hooks";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import type { AdminLocale } from "@/lib/admin-i18n";
import {
  addStoreLineEditProducts,
  inspectStoreLineEditDraft,
  rebaseStoreLineEditDraft,
  storeLineEditBase,
  storeLineEditDraftFromOrder,
  type StoreLineEditBase,
  type StoreLineEditDraft,
  type StoreLineEditRow,
} from "@/lib/store-line-edit";
import { previewStoreLineEdit } from "@/lib/store-orders";
import type { StoreEditLine, StoreOrder, StoreProduct } from "@/lib/types";

type Body = { expected_updated_at: string; lines: StoreEditLine[] };
/** The edits, and the copy of the order they were made on. */
type Draft = {
  rows: StoreLineEditDraft<StoreProduct>;
  base: StoreLineEditBase;
  version: string;
};

/** Edits made on an older copy of the order are carried onto the one now shown. */
function visibleRows(draft: Draft | null, order: StoreOrder, locale: AdminLocale) {
  if (!draft) return storeLineEditDraftFromOrder<StoreProduct>(order, locale);
  return draft.version === order.updated_at
    ? draft.rows
    : rebaseStoreLineEditDraft(draft.rows, draft.base, order, locale);
}

/**
 * The lines of a preparing order as the Admin edits them, until "Save changes". Without
 * edits the editor follows the order as read; Core previews each valid set of changes.
 */
export function useStoreLineEdit(order: StoreOrder | null, locale: AdminLocale) {
  const enabled = Boolean(order?.allowed_actions.includes("edit_lines"));
  const [draft, setDraft] = useState<Draft | null>(null);
  const rows = order ? visibleRows(draft, order, locale) : [];
  const inspection = order && enabled ? inspectStoreLineEditDraft(order, rows, locale) : null;
  const body: Body | null =
    order && inspection?.dirty && inspection.lines
      ? { expected_updated_at: order.updated_at, lines: inspection.lines }
      : null;
  const bodyKey = body ? JSON.stringify(body) : null;
  const [debouncedKey] = useDebouncedValue(bodyKey, 400);
  const settledKey = debouncedKey === bodyKey ? debouncedKey : null;
  const orderId = order?.id.toLowerCase() ?? "";
  const previewQuery = useQuery({
    queryKey: ["store-order-line-edit-preview", orderId, settledKey],
    retry: false,
    gcTime: 0,
    queryFn: settledKey
      ? ({ signal }) => previewStoreLineEdit(orderId, JSON.parse(settledKey) as Body, signal)
      : skipToken,
  });
  const preview = settledKey && previewQuery.isSuccess ? previewQuery.data : undefined;
  // The last answer about points stays while the next preview runs or fails, so the CSA
  // choice of a Product added does not blink away.
  const [eligible, setEligible] = useState<{ orderId: string; ids: Set<string> } | null>(null);
  if (preview && (eligible?.orderId !== orderId || eligible.ids !== preview.quotaEligible))
    setEligible({ orderId, ids: preview.quotaEligible });
  const quotaEligible =
    preview?.quotaEligible ?? (eligible?.orderId === orderId ? eligible.ids : undefined);

  const reset = useCallback(() => setDraft(null), []);

  function change(update: (rows: StoreLineEditDraft<StoreProduct>) => typeof rows) {
    if (!order) return;
    setDraft((current) => ({
      rows: update(visibleRows(current, order, locale)),
      base: storeLineEditBase(order),
      version: order.updated_at,
    }));
  }

  return {
    enabled,
    rows,
    body,
    dirty: Boolean(inspection?.dirty),
    errors: inspection?.errors ?? new Map<string, "outOfRange" | "missing">(),
    preview,
    /** The Products a line added may pay for with points, as Core last said. */
    quotaEligible,
    previewPending: Boolean(bodyKey && !preview && !previewQuery.isError),
    previewError: settledKey && previewQuery.isError ? previewQuery.error : null,
    add(products: StoreProduct[]) {
      if (order) change((current) => addStoreLineEditProducts(current, order, products, locale));
    },
    edit(key: string, values: Partial<Pick<StoreLineEditRow, "quantity" | "locale" | "useQuota">>) {
      change((current) => current.map((row) => (row.key === key ? { ...row, ...values } : row)));
    },
    remove(key: string) {
      change((current) => current.filter((row) => row.key !== key));
    },
    /** After a save, or to drop the edits: follow the order again. */
    reset,
  };
}
