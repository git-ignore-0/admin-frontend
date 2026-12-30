"use client";

import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import { ActionIcon, List, Stack, Text, Tooltip } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useState } from "react";

import { useToast } from "@/components/toast-provider";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { useAdminMutationIntent } from "@/lib/admin-mutation-intent";
import { formatAdminDate } from "@/lib/admin-date";
import {
  isProtectedDataError,
  isUncertainMutationError,
  requestErrorMessage,
} from "@/lib/client-error";
import { formatCommerceQuantity, formatXu } from "@/lib/commerce-quantity";
import { reconcileDeletedStoreOrderCache } from "@/lib/store-order-delete-cache";
import {
  readStoreOrderDeleteRecovery,
  writeStoreOrderDeleteRecovery,
  type StoreOrderDeleteRecovery,
} from "@/lib/store-order-delete-recovery";
import {
  deleteStoreOrder,
  getStoreOrder,
  isStoreOrderDetailLocation,
  isStoreOrderMissing,
  storeOrderListRevisionKey,
} from "@/lib/store-orders";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import { useStoreOrderMutation } from "@/lib/use-store-order-mutation";
import type { StoreOrder } from "@/lib/types";

/** What Core returns to stock: a cancelled order already gave everything back. */
export function storeOrderDeleteReturns(order: StoreOrder) {
  if (order.status === "cancelled") return [];
  return (order.allocations ?? []).flatMap((row) => {
    const quantity = row.quantity;
    const line = order.lines.find((item) => item.id === row.line_id);
    return quantity > 0 && line ? [{ row, line, quantity }] : [];
  });
}

export function canDeleteStoreOrder(order: StoreOrder) {
  return order.source === "admin" && order.allowed_actions.includes("delete");
}

type DeleteReread = { order: StoreOrder; startedAt: number };
type DeleteIntent = StoreOrderDeleteRecovery & {
  reread: DeleteReread | "checked" | null;
};
type DeleteOutcome = { kind: "deleted"; code: string } | { kind: "denied"; error: unknown };

/**
 * The delete request of one order, kept for the Admin session across route changes and
 * reloads. `uncertain` means its outcome is unknown and not yet reread: the delete dialog
 * may only check again and the page holds the other order actions. A confirmed delete is
 * kept until the page showing that order drops it, wherever the request was sent from.
 */
export function useStoreOrderDeleteIntent(orderId: string, order: StoreOrder | null) {
  const client = useQueryClient();
  const { intent, controls } = useAdminMutationIntent<DeleteIntent, DeleteOutcome>(
    "store-order-delete",
    orderId.toLowerCase(),
  );
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const restoreRecovery = useCallback(() => {
    if (controls.read()) return true;
    const saved = readStoreOrderDeleteRecovery(orderId);
    setStorageUnavailable(saved === "unavailable");
    if (saved === "unavailable") return false;
    if (saved) {
      // A document reload can interrupt receipt handling at any point, so check Core again.
      const attempt = controls.begin({ ...saved, reread: null });
      if (attempt) controls.settle(attempt, { ...attempt, phase: "unknown" });
    }
    return true;
  }, [controls, orderId]);
  useLayoutEffect(() => {
    restoreRecovery();
  }, [restoreRecovery]);
  const clear = useCallback(() => {
    writeStoreOrderDeleteRecovery(orderId, null);
    controls.clear();
  }, [controls, orderId]);
  const reread =
    intent?.phase === "unknown" && intent.payload.reread !== "checked"
      ? intent.payload.reread
      : null;
  // A fresh detail can resolve a saved delete when Core no longer offers
  // deletion. Never discard an in-flight attempt or an unconsumed reread.
  useLayoutEffect(() => {
    if (
      order?.id.toLowerCase() !== orderId.toLowerCase() ||
      order.source !== "admin" ||
      canDeleteStoreOrder(order)
    )
      return;
    if (intent?.phase === "unknown" && !reread && controls.read() === intent) clear();
  }, [clear, controls, intent, order, orderId, reread]);
  const uncertain = intent?.phase === "unknown" && intent.payload.reread === null;
  const outcome = intent?.phase === "confirmed" ? intent.receipt : null;
  const confirmDeleted = useCallback(
    (
      attempt: NonNullable<ReturnType<typeof controls.begin>>,
      farmIds: string[] = [],
      recovered?: () => void,
    ) => {
      const { code, farmIds: submittedFarms } = attempt.payload;
      if (!controls.settle(attempt, { phase: "confirmed", receipt: { kind: "deleted", code } }))
        return;
      recovered?.();
      client.setQueryData<number>(storeOrderListRevisionKey, (revision) => (revision ?? 0) + 1);
      void reconcileDeletedStoreOrderCache(client, orderId, [
        ...new Set([...submittedFarms, ...farmIds]),
      ]);
    },
    [client, controls, orderId],
  );
  return {
    intent,
    controls,
    clear,
    confirmDeleted,
    uncertain,
    reread,
    outcome,
    storageUnavailable,
    restoreRecovery,
    locked:
      (storageUnavailable && (!order || canDeleteStoreOrder(order))) ||
      intent?.phase === "pending" ||
      uncertain ||
      outcome !== null,
  };
}

type ListOrderContext = {
  order: StoreOrder;
  onClose: () => void;
  isCurrentLocation: () => boolean;
  onUnavailable: (reason: "access" | "missing", message: string) => void;
};

export function useStoreOrderListDeletion({
  order,
  onClose,
  isCurrentLocation,
  onUnavailable,
}: ListOrderContext) {
  const [currentOrder, setCurrentOrder] = useState(order);
  const deletion = useStoreOrderDeleteIntent(order.id, currentOrder);
  const { controls, outcome, clear, reread } = deletion;
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const toast = useToast();
  // A previous dialog may have left a recovery snapshot in the session.
  // Only reads started by this dialog can replace the detail fetched when opening it.
  const [openedAt] = useState(() => performance.now());
  useLayoutEffect(() => {
    if (!isCurrentLocation()) return;
    if (outcome) {
      if (controls.read()?.phase !== "confirmed") return;
      clear();
      onClose();
      if (outcome.kind === "deleted") toast(c.deleted.replace("{code}", outcome.code));
      else onUnavailable("access", requestErrorMessage(outcome.error, t));
      return;
    }
    if (reread) {
      const attempt = controls.read();
      if (attempt?.phase === "unknown" && attempt.payload.reread === reread) {
        controls.settle(attempt, {
          ...attempt,
          payload: { ...attempt.payload, reread: "checked" },
        });
        if (reread.startedAt >= openedAt && canDeleteStoreOrder(order))
          setCurrentOrder(reread.order);
      }
    }
  }, [
    c,
    clear,
    controls,
    isCurrentLocation,
    onClose,
    onUnavailable,
    openedAt,
    order,
    outcome,
    reread,
    t,
    toast,
  ]);
  return { currentOrder, deletion };
}

export function StoreOrderListDelete(props: ListOrderContext & { opener: HTMLButtonElement }) {
  const { order, opener, onClose, isCurrentLocation, onUnavailable } = props;
  const { currentOrder, deletion } = useStoreOrderListDeletion(props);
  const { outcome, reread } = deletion;
  const mutation = useStoreOrderMutation(order.id.toLowerCase());
  const { controls, intent: action } = mutation;
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const toast = useToast();
  const deletable = canDeleteStoreOrder(currentOrder);
  useLayoutEffect(() => {
    if (!isCurrentLocation() || outcome || reread) return;
    if (!deletable) {
      onClose();
      toast(c.deleteUnavailable, "error");
      onUnavailable("missing", c.deleteUnavailable);
    } else if (action && controls.read() === action) {
      onClose();
      toast(
        action.phase === "confirmed"
          ? c.mutationConfirmedReload
          : action.phase === "retired"
            ? c.mutationRetired
            : c.mutationUncertain,
        "error",
      );
    }
  }, [
    action,
    controls,
    c,
    deletable,
    isCurrentLocation,
    onClose,
    onUnavailable,
    outcome,
    reread,
    toast,
  ]);

  if (!deletable || action || outcome) return null;
  return (
    <StoreOrderDelete
      order={currentOrder}
      disabled={Boolean(reread)}
      mutation={mutation}
      deletion={deletion}
      listDialog={{ onClose, isCurrentLocation, opener }}
    />
  );
}

export function StoreOrderDelete({
  order,
  disabled,
  mutation,
  deletion,
  listDialog,
}: {
  listDialog?: { onClose: () => void; isCurrentLocation: () => boolean; opener: HTMLButtonElement };
  order: StoreOrder;
  disabled: boolean;
  mutation: ReturnType<typeof useStoreOrderMutation>;
  deletion: ReturnType<typeof useStoreOrderDeleteIntent>;
}) {
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const scope = useAdminRecordScope(order.id);
  const { intent, controls, confirmDeleted, uncertain, storageUnavailable, restoreRecovery } =
    deletion;
  const busy = intent?.phase === "pending";
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  if (order.source !== "admin") return null;

  const returns = storeOrderDeleteReturns(order).map(({ row, line, quantity }) => {
    const amount = formatCommerceQuantity(quantity, line.sale_mode, locale);
    return {
      id: row.id,
      farmId: row.farm_id,
      text: c.deleteReturn
        .replace(
          "{quantity}",
          line.sale_mode === "weight" ? amount : `${amount} ${line.unit_label}`,
        )
        .replace("{product}", line.name)
        .replace("{farm}", row.farm_name)
        .replace("{start}", formatAdminDate(row.start_date))
        .replace("{end}", formatAdminDate(row.end_date)),
    };
  });

  const message = (caught: unknown) => {
    const code = caught instanceof Error ? caught.message : "";
    if (code === "store_order_delete_rewarded") return c.deleteRewarded;
    if (code === "store_order_delete_forbidden") return c.deleteForbidden;
    if (code === "store_order_delete_paid") return c.deletePaid;
    return requestErrorMessage(caught, t);
  };

  type Attempt = NonNullable<ReturnType<typeof controls.begin>>;

  // Settles an unknown outcome: a missing order was deleted; a present one was not, and
  // its request stays for the next delete.
  const reconcile = async (attempt: Attempt, current: () => boolean, farmIds: string[]) => {
    const changed = captureDashboardChange();
    const startedAt = performance.now();
    let fresh: StoreOrder;
    try {
      fresh = await getStoreOrder(order.id, undefined, { shouldRedirectToLogin: current });
    } catch (caught) {
      if (isStoreOrderMissing(caught)) {
        confirmDeleted(attempt, farmIds, changed);
      } else if (isProtectedDataError(caught)) {
        controls.settle(attempt, {
          phase: "confirmed",
          receipt: { kind: "denied", error: caught },
        });
      } else {
        controls.settle(attempt, {
          phase: "unknown",
          payload: { ...attempt.payload, reread: null },
        });
        if (current()) setError(c.deleteUncertain);
      }
      return;
    }
    controls.settle(attempt, {
      phase: "unknown",
      payload: {
        ...attempt.payload,
        farmIds: [
          ...new Set([
            ...attempt.payload.farmIds,
            ...farmIds,
            ...storeOrderDeleteReturns(fresh).map(({ row }) => row.farm_id),
          ]),
        ],
        reread: { order: fresh, startedAt },
      },
    });
    if (current()) setError(c.deleteNotApplied);
  };

  const confirm = async () => {
    const sameRecord = scope.capture();
    const current = () =>
      sameRecord() &&
      (listDialog ? listDialog.isCurrentLocation() : isStoreOrderDetailLocation(order.id));
    if (locked || mutation.controls.read() || !current()) return;
    const farmIds = returns.map((item) => item.farmId);
    if (!restoreRecovery()) return;
    const previous = controls.read();
    // Checking storage alone is never confirmation for a new delete.
    if (storageUnavailable && !previous) return;
    const replaying = previous?.phase === "unknown";
    // An earlier request of this order is reused; only a new intent gets a new key.
    const attempt = controls.begin(
      replaying
        ? undefined
        : { key: crypto.randomUUID(), code: order.reference_code, farmIds, reread: null },
    );
    if (!attempt) return;
    setError("");
    if (replaying && previous.payload.reread !== "checked")
      return reconcile(attempt, current, farmIds);
    const { key, code, farmIds: submittedFarms } = attempt.payload;
    if (
      !writeStoreOrderDeleteRecovery(order.id, {
        key,
        code,
        farmIds: [...new Set([...submittedFarms, ...farmIds])],
      })
    ) {
      controls.settle(attempt, previous ?? null);
      setError(c.deleteRecoveryUnavailable);
      return;
    }
    try {
      await deleteStoreOrder(order.id, key, undefined, { shouldRedirectToLogin: current });
    } catch (caught) {
      if (isUncertainMutationError(caught)) return reconcile(attempt, current, farmIds);
      if (replaying && caught instanceof Error && caught.message === "csrf_rejected") {
        controls.settle(attempt, {
          phase: "unknown",
          payload: { ...attempt.payload, reread: null },
        });
        if (current()) setError(`${message(caught)} ${c.deleteUncertain}`);
        return;
      }
      if (isProtectedDataError(caught)) {
        controls.settle(attempt, {
          phase: "confirmed",
          receipt: { kind: "denied", error: caught },
        });
      } else if (controls.settle(attempt, null)) {
        writeStoreOrderDeleteRecovery(order.id, null);
        if (current()) setError(message(caught));
      }
      return;
    }
    confirmDeleted(attempt, farmIds);
  };

  // Core decides whether the order can still be deleted; say why when it cannot.
  const deletable = canDeleteStoreOrder(order);
  const locked = disabled || !deletable || Boolean(mutation.intent);
  const unavailable =
    order.payment_method !== "coins" &&
    (order.payment_status === "received" || order.payment_status === "refunded")
      ? c.deletePaid
      : c.deleteUnavailable;

  return (
    <>
      {!listDialog && (
        <Tooltip label={deletable ? c.deleteOrder : unavailable}>
          <span>
            <ActionIcon
              variant="outline"
              color="danger"
              aria-label={c.deleteOrder}
              disabled={locked}
              onClick={() => {
                setError(uncertain ? c.deleteUncertain : "");
                setOpen(true);
              }}
              type="button"
            >
              <IconTrash size={17} aria-hidden />
            </ActionIcon>
          </span>
        </Tooltip>
      )}
      {(listDialog || open) && (
        <ConfirmationDialog
          fallbackFocusRef={listDialog ? { current: listDialog.opener } : undefined}
          title={c.deleteTitle.replace("{code}", order.reference_code)}
          cancelLabel={c.cancelButton}
          confirmLabel={storageUnavailable || uncertain ? c.deleteCheckAgain : c.deleteOrder}
          busyLabel={storageUnavailable || uncertain ? c.deleteChecking : c.deleting}
          busy={busy}
          confirmDisabled={locked}
          danger
          error={!deletable ? unavailable : storageUnavailable ? c.deleteRecoveryReadFailed : error}
          onCancel={() => {
            if (busy) return;
            if (listDialog) listDialog.onClose();
            else setOpen(false);
          }}
          onConfirm={() => void confirm()}
        >
          <Stack gap="xs">
            <Text size="sm">{c.deleteIntro}</Text>
            {returns.length ? (
              <>
                <Text size="sm">{c.deleteIntroReturns}</Text>
                <Text size="sm" fw={600}>
                  {c.deleteReturns}
                </Text>
                <List size="sm">
                  {returns.map((row) => (
                    <List.Item key={row.id}>{row.text}</List.Item>
                  ))}
                </List>
              </>
            ) : (
              <Text size="sm">{c.deleteNoStock}</Text>
            )}
            {order.coins_used !== "0" && order.status !== "cancelled" && (
              <Text size="sm">
                {c.coinsReturned}: {formatXu(order.coins_used, locale)}
              </Text>
            )}
          </Stack>
        </ConfirmationDialog>
      )}
    </>
  );
}
