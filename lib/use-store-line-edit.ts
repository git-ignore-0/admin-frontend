"use client";

import { useDebouncedValue } from "@mantine/hooks";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useState } from "react";

import type { AdminLocale } from "@/lib/admin-i18n";
import {
  getAdminStoreOrderFarmOptions,
  type StoreOrderFarmOptionsInput,
} from "@/lib/admin-store-order-api";
import {
  followStoreOrderFarmOptions,
  readStoreOrderFarmsAgain,
} from "@/lib/store-order-farm-choice";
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

  // Farms for the Products added, as when recording an order: the proposed one is filled
  // in, and one whose stock no longer covers the quantity is taken back.
  const queryClient = useQueryClient();
  const farmInput: StoreOrderFarmOptionsInput | null = inspection?.farmRequests.length
    ? { locale, lines: inspection.farmRequests }
    : null;
  const farmKey = farmInput ? JSON.stringify(farmInput) : null;
  const [debouncedFarmKey] = useDebouncedValue(farmKey, 400);
  const settledFarmKey = debouncedFarmKey === farmKey ? debouncedFarmKey : null;
  const farmQuery = useQuery({
    queryKey: ["store-order-line-edit-farms", orderId, settledFarmKey],
    retry: false,
    gcTime: 0,
    queryFn: settledFarmKey
      ? ({ signal }) =>
          getAdminStoreOrderFarmOptions(
            JSON.parse(settledFarmKey) as StoreOrderFarmOptionsInput,
            signal,
          )
      : skipToken,
  });
  const farmData = settledFarmKey && farmQuery.isSuccess ? farmQuery.data : undefined;
  const farmOptions = farmData
    ? new Map(farmData.lines.map((row) => [row.product_id.toLowerCase(), row]))
    : undefined;
  useLayoutEffect(() => {
    if (!order || !farmData || !settledFarmKey) return;
    const asked = JSON.parse(settledFarmKey) as StoreOrderFarmOptionsInput;
    const quantities = new Map(
      asked.lines.map((line) => [line.product_id.toLowerCase(), line.quantity]),
    );
    const byProduct = new Map(farmData.lines.map((row) => [row.product_id.toLowerCase(), row]));
    setDraft((current) => {
      if (!current) return current;
      const shown = visibleRows(current, order, locale);
      let changed = false;
      const next = shown.map((row) => {
        if (!row.product || row.lineId) return row;
        const followed = followStoreOrderFarmOptions(
          { ...row, farmId: row.farmId ?? "" },
          byProduct.get(row.productId),
          quantities.get(row.productId),
        );
        if (
          followed.farmId === (row.farmId ?? "") &&
          followed.rejectedFarmId === row.rejectedFarmId
        )
          return row;
        changed = true;
        return followed;
      });
      return changed
        ? { rows: next, base: storeLineEditBase(order), version: order.updated_at }
        : current;
    });
  }, [farmData, settledFarmKey, order, locale]);
  const refreshFarms = useCallback(
    () =>
      void queryClient.invalidateQueries({ queryKey: ["store-order-line-edit-farms", orderId] }),
    [queryClient, orderId],
  );
  // Stock came in while editing: the Farms and Core's preview may both read differently now.
  // Settles once the Farms are read again, so a line chooses its Farm from what they hold.
  const refreshStock = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["store-order-line-edit-preview", orderId] });
    return readStoreOrderFarmsAgain(queryClient, ["store-order-line-edit-farms", orderId]);
  }, [queryClient, orderId]);
  // Core found a Farm short or unusable: read the Farms again so the choice follows.
  const previewProblem = settledKey && previewQuery.isError ? previewQuery.error : null;
  const farmProblem =
    previewProblem?.message === "store_stock_changed" ||
    previewProblem?.message === "store_farm_invalid";
  useLayoutEffect(() => {
    if (farmProblem) refreshFarms();
  }, [farmProblem, refreshFarms]);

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
    errors: inspection?.errors ?? new Map<string, "outOfRange" | "missing" | "farm">(),
    preview,
    /** The Products a line added may pay for with points, as Core last said. */
    quotaEligible,
    previewPending: Boolean(bodyKey && !preview && !previewQuery.isError),
    previewError: previewProblem ?? (settledFarmKey && farmQuery.isError ? farmQuery.error : null),
    /** The Farms that can fill each Product added, by Product. */
    farmOptions,
    farmPending: Boolean(farmKey && !farmData && !farmQuery.isError),
    /** After Core refused a save over a Farm's stock. */
    refreshFarms,
    /** After stock was received from a line. */
    refreshStock,
    add(products: StoreProduct[]) {
      if (order) change((current) => addStoreLineEditProducts(current, order, products, locale));
    },
    edit(
      key: string,
      values: Partial<
        Pick<StoreLineEditRow, "quantity" | "locale" | "useQuota" | "farmId" | "rejectedFarmId">
      >,
    ) {
      change((current) => current.map((row) => (row.key === key ? { ...row, ...values } : row)));
    },
    remove(key: string) {
      change((current) => current.filter((row) => row.key !== key));
    },
    /** After a save, or to drop the edits: follow the order again. */
    reset,
  };
}
