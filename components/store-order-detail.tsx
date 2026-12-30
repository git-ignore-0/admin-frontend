"use client";

import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Grid,
  Group,
  Input,
  Paper,
  Skeleton,
  Stack,
  Text,
  Textarea,
  Title,
  Tooltip,
  VisuallyHidden,
} from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { IconCopy, IconNotes, IconRefresh } from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import type { AdminDictionary, AdminLocale } from "@/lib/admin-i18n";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { AdminDateInput } from "@/components/admin-date-input";
import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { CSAOrderPanel } from "@/components/csa-order-panel";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { StoreOrderDelete, useStoreOrderDeleteIntent } from "@/components/store-order-delete";
import { FormSelect } from "@/components/nfv-controls";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { RecoveryAlert } from "@/components/recovery-alert";
import { StoreOrderProductPicker } from "@/components/store-order-product-picker";
import { StoreOrderProducts } from "@/components/store-order-products";
import {
  StoreOrderPrintDialog,
  StoreOrderPrintButton,
} from "@/components/store-order-print-dialog";
import { StoreOrderShareButton, useStoreOrderShare } from "@/components/store-order-share";
import {
  storeReturnConfirmation,
  StoreOrderReturnFields,
  StoreOrderReturnPanel,
  type StoreReturnRefund,
} from "@/components/store-order-return";
import { StoreOrderStatusBadge } from "@/components/store-order-status";
import { StoreOrderSummary } from "@/components/store-order-summary";
import { useToast } from "@/components/toast-provider";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import { useAcknowledgeStoreOrderCreation } from "@/lib/use-store-order-creation";
import {
  adminDateInputToIso,
  adminTodayIso,
  formatAdminDateTime,
  isoDateToAdminInput,
} from "@/lib/admin-date";
import { useStoreOrderMutation } from "@/lib/use-store-order-mutation";
import { useStoreLineEdit } from "@/lib/use-store-line-edit";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import {
  apiErrorContext,
  isApiObject,
  isProtectedDataError,
  requestErrorMessage,
  type ClientApiError,
} from "@/lib/client-error";
import { formatCommerceQuantity, formatXu } from "@/lib/commerce-quantity";
import {
  duplicateStoreOrderHref,
  formatStoreDeliveryDate,
  formatStoreMoney,
  getStoreOrder,
  getStoreOrderActions,
  getStoreOrderPrimaryAction,
  IdempotencyKeyStore,
  inspectStorePrepareDraft,
  isStoreOrderDetailLocation,
  isStoreOrderMissing,
  previewStorePreparedTotals,
  readStoreOrderListContext,
  reconcileStorePrepareDraft,
  reflectsStoreOrderAction,
  storeOrderListHref,
  storePaymentMethods,
  type StorePrepareDraft,
  storeCoinsAtTotal,
} from "@/lib/store-orders";
import {
  storeCancellationReason,
  storeLineEditProblem,
  storeOrderActionLabel,
  storeOrderActionTitle,
  storeOrderConflictMessage,
  storeOrdersCopy,
  storePaymentMethodLabel,
} from "@/lib/store-orders-copy";
import type {
  StoreOrder,
  StoreOrderAction,
  StorePaymentMethod,
  StoreReturnLineChoice,
  StoreReturnPreview,
} from "@/lib/types";
import {
  inspectStoreReturnDraft,
  storeReturnDraftFromChoices,
  storeReturnDraftFromOrder,
  type StoreReturnDraft,
} from "@/lib/store-return-draft";
import { useStoreReturnPreview } from "@/lib/use-store-return-preview";
import { StoreOrderNoteDialog } from "@/components/store-order-note-dialog";
import {
  actionTextError,
  trimActionText,
  STORE_REASON_MAX_LENGTH,
  STORE_NOTE_MAX_LENGTH,
  type StoreOrderActionPayload,
} from "@/lib/store-order-action";
import styles from "./store-order-detail.module.css";

type DialogAction = Exclude<StoreOrderAction, "edit_lines">;
/** Why the last save or preview of the lines failed; about one Product when Core names it. */
type LineEditFeedback = { message: string; productId?: string };

function lineEditFeedbackFor(error: ClientApiError, locale: AdminLocale, t: AdminDictionary) {
  const context = apiErrorContext<unknown>(error);
  return {
    message: storeLineEditProblem(error, locale, t),
    productId:
      isApiObject(context) && typeof context.product_id === "string"
        ? context.product_id.toLowerCase()
        : undefined,
  };
}

export function StoreOrderDetail({
  orderId,
  listSearch = "",
  publicOrigin = null,
}: {
  orderId: string;
  listSearch?: string;
  publicOrigin?: string | null;
}) {
  const routeId = orderId.toLowerCase();
  return (
    <StoreOrderDetailContent
      key={routeId}
      orderId={routeId}
      pathname={`/store-orders/${encodeURIComponent(orderId)}`}
      listSearch={listSearch}
      publicOrigin={publicOrigin}
    />
  );
}

function StoreOrderDetailContent({
  orderId,
  pathname,
  listSearch,
  publicOrigin,
}: {
  orderId: string;
  pathname: string;
  listSearch: string;
  publicOrigin: string | null;
}) {
  const { locale, t } = useAdminI18n();
  const router = useRouter();
  const toast = useToast();
  const c = storeOrdersCopy(locale);
  const { ref: layoutRef, width: contentWidth } = useElementSize();
  const historyHeading = useId();
  const deliveryDateId = useId();
  const isSessionCurrent = useIsAdminQueryScopeCurrent();
  const latestCopy = useRef({ t, c, locale });
  latestCopy.current = { t, c, locale };
  const mounted = useRef(false);
  const isMounted = useCallback(() => mounted.current && isSessionCurrent(), [isSessionCurrent]);
  const mutation = useStoreOrderMutation(orderId);
  const { intent: savedIntent, controls } = mutation;
  const [order, setOrder] = useState<StoreOrder | null>(null);
  const deletion = useStoreOrderDeleteIntent(orderId, order);
  const {
    controls: deleteControls,
    clear: clearDeleteIntent,
    confirmDeleted,
    outcome: deleteOutcome,
    reread: deleteReread,
  } = deletion;
  const pendingIntent = savedIntent?.phase === "unknown" ? savedIntent.payload : null;
  const unresolved = pendingIntent !== null;
  const prepareInFlight =
    (savedIntent?.phase === "pending" || savedIntent?.phase === "unknown") &&
    savedIntent.payload.action === "prepare";
  const deleteLocked = Boolean(order?.source === "admin" && deletion.locked);
  const orderLabel = order?.reference_code ?? t.breadcrumb.orderDetails;
  const breadcrumbs = useMemo(() => {
    const href = storeOrderListHref(readStoreOrderListContext(new URLSearchParams(listSearch)));
    const fragment = UUID_PATH_SEGMENT.test(orderId) ? `#store-order-${orderId}` : "";
    return [{ label: t.common.storeOrders, href: href + fragment }, { label: orderLabel }];
  }, [listSearch, orderId, orderLabel, t.common.storeOrders]);
  const breadcrumb = (
    <AdminBreadcrumbForRoute pathname={pathname} search={listSearch} items={breadcrumbs} />
  );
  useAcknowledgeStoreOrderCreation(order?.id);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<StorePrepareDraft>(() => new Map());
  const csaRevision = useRef<string | null>(null);
  const latestDetailReadFinishedAt = useRef(0);
  const requestId = useRef(0);
  const readController = useRef<AbortController | null>(null);
  const { shareOrder, sharingOrderId, cancelShare } = useStoreOrderShare(publicOrigin, orderId);
  const [printOpener, setPrintOpener] = useState<HTMLButtonElement | null>(null);
  const refreshControl = useRef<HTMLButtonElement>(null);
  const initialRead = useRef(false);
  const submitting = useRef(false);
  const idempotencyKeys = useRef(new IdempotencyKeyStore());
  // Lines are saved from the products list, never through the action dialog.
  const [action, setAction] = useState<DialogAction | null>(null);
  const lineEdit = useStoreLineEdit(order, locale);
  const resetLineEdit = lineEdit.reset;
  const [lineEditFeedback, setLineEditFeedback] = useState<LineEditFeedback | null>(null);
  const [picker, setPicker] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<StorePaymentMethod | null>(null);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [returnEdits, setReturnEdits] = useState<StoreReturnDraft>({});
  const [deliveryDate, setDeliveryDate] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  // The answer from Core that the tick on a return was given for.
  const [confirmedReturn, setConfirmedReturn] = useState<StoreReturnPreview | null>(null);
  const [actionError, setActionError] = useState("");
  const [actionConflict, setActionConflict] = useState(false);
  const [reloadConflictGate, setReloadConflictGate] = useState(false);
  const confirmedAction = savedIntent?.phase === "confirmed" ? savedIntent.receipt : null;
  const intentRetired = savedIntent?.phase === "retired";
  const reloadRequired = reloadConflictGate || confirmedAction !== null || intentRetired;
  const actionBusy = savedIntent?.phase === "pending";
  // A sent approval is shown as it was sent; it is replayed, not previewed again.
  const sentReturn = pendingIntent?.action === "approve_return" ? pendingIntent.payload : null;
  const returnDraft =
    order && sentReturn
      ? storeReturnDraftFromChoices(
          order,
          (sentReturn.lines ?? []) as StoreReturnLineChoice[],
          locale,
        )
      : returnEdits;
  const returnInspection =
    order && action === "approve_return" && !sentReturn
      ? inspectStoreReturnDraft(order, returnDraft, locale)
      : null;
  const returnPreview = useStoreReturnPreview(orderId, returnInspection?.lines ?? null);

  const applyOrder = useCallback((next: StoreOrder) => {
    const selection = next.csa?.selection;
    const revision = selection ? `${selection.id}:${selection.revision}:${selection.state}` : null;
    const preserveDraft = revision === csaRevision.current;
    csaRevision.current = revision;
    setOrder(next);
    setDraft((previous) =>
      reconcileStorePrepareDraft(
        next,
        latestCopy.current.locale,
        preserveDraft ? previous : undefined,
      ),
    );
  }, []);

  const discardPendingReads = useCallback(() => {
    requestId.current += 1;
    readController.current?.abort();
    readController.current = null;
    setLoading(false);
  }, []);

  // Set once the order is deleted and the page is moving to the list.
  const leaving = useRef(false);
  const [deleted, setDeleted] = useState(false);
  const retireOrder = useCallback(
    (discardIntent: boolean) => {
      discardPendingReads();
      cancelShare();
      setPrintOpener(null);
      setOrder(null);
      setDraft(new Map());
      csaRevision.current = null;
      setAction(null);
      setActionError("");
      setActionConflict(false);
      setPaymentMethod(null);
      setConfirmed(false);
      setReason("");
      setNote("");
      setDeliveryDate("");
      resetLineEdit();
      setLineEditFeedback(null);
      setPicker(false);
      idempotencyKeys.current = new IdempotencyKeyStore();
      if (discardIntent) {
        controls.retire();
      }
      setReloadConflictGate(true);
    },
    [cancelShare, controls, discardPendingReads, resetLineEdit],
  );

  const load = useCallback(async () => {
    const latestIntent = controls.read();
    if (!isMounted() || submitting.current || latestIntent?.phase === "pending") return;
    const changed = captureDashboardChange();
    const confirmation = latestIntent?.phase === "confirmed" ? latestIntent.receipt : null;
    const current = ++requestId.current;
    readController.current?.abort();
    const controller = new AbortController();
    readController.current = controller;
    const isCurrent = () =>
      isMounted() && !controller.signal.aborted && current === requestId.current;
    setLoading(true);
    try {
      const next = await getStoreOrder(orderId, controller.signal, {
        shouldRedirectToLogin: isCurrent,
      });
      if (!isCurrent()) return;
      if (confirmation && !reflectsStoreOrderAction(next, confirmation)) {
        setError("");
        return;
      }
      applyOrder(next);
      setError("");
      setReloadConflictGate(false);
      if (confirmation) controls.clear();
    } catch (caught) {
      if (!isCurrent()) return;
      if (isStoreOrderMissing(caught)) {
        const deletion = deleteControls.read();
        if (deletion?.phase === "pending" || deletion?.phase === "unknown") {
          confirmDeleted(deletion, [], changed);
          return;
        }
        if (deletion?.phase === "confirmed" && deletion.receipt.kind === "deleted") return;
        // The deleted order is gone for good: the list is on its way, not a failed read.
        if (leaving.current) return;
      }
      const { message, status } = (caught ?? {}) as { message?: string; status?: number };
      if (isProtectedDataError(caught) || status === 404) retireOrder(true);
      else if (message === "invalid_response") retireOrder(false);
      setError(requestErrorMessage(caught, latestCopy.current.t));
    } finally {
      if (readController.current === controller) readController.current = null;
      if (isCurrent()) {
        latestDetailReadFinishedAt.current = performance.now();
        setLoading(false);
      }
    }
  }, [applyOrder, confirmDeleted, controls, deleteControls, isMounted, orderId, retireOrder]);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestId.current += 1;
      readController.current?.abort();
      initialRead.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (!isMounted() || deleteOutcome?.kind !== "denied" || !isStoreOrderDetailLocation(orderId))
      return;
    const current = deleteControls.read();
    if (current?.phase !== "confirmed" || current.receipt !== deleteOutcome) return;
    clearDeleteIntent();
    retireOrder(true);
    setError(requestErrorMessage(deleteOutcome.error, latestCopy.current.t));
  }, [clearDeleteIntent, deleteControls, deleteOutcome, isMounted, orderId, retireOrder]);
  useEffect(() => {
    if (!isMounted() || deleteOutcome?.kind !== "deleted" || !isStoreOrderDetailLocation(orderId))
      return;
    const current = deleteControls.read();
    if (current?.phase !== "confirmed" || current.receipt !== deleteOutcome) return;
    clearDeleteIntent();
    retireOrder(false);
    leaving.current = true;
    setDeleted(true);
    toast(latestCopy.current.c.deleted.replace("{code}", deleteOutcome.code));
    router.replace("/store-orders");
  }, [
    clearDeleteIntent,
    deleteControls,
    deleteOutcome,
    isMounted,
    orderId,
    retireOrder,
    router,
    toast,
  ]);
  useLayoutEffect(() => {
    if (!isMounted() || loading || !order || !deleteReread || actionBusy) return;
    const current = deleteControls.read();
    if (current?.phase !== "unknown" || current.payload.reread !== deleteReread) return;
    deleteControls.settle(current, {
      ...current,
      payload: { ...current.payload, reread: "checked" },
    });
    // A page read overlapped the reconciliation. Read again before enabling writes.
    if (latestDetailReadFinishedAt.current > deleteReread.startedAt) {
      void load();
    } else {
      applyOrder(deleteReread.order);
    }
  }, [actionBusy, applyOrder, deleteControls, deleteReread, isMounted, load, loading, order]);
  useEffect(() => {
    if (actionBusy || initialRead.current) return;
    initialRead.current = true;
    void load();
  }, [actionBusy, load]);

  const refreshOrder = () => {
    if (!loading && !actionBusy && !readController.current) void load();
  };

  const previewError = lineEdit.previewError as ClientApiError | null;
  const previewProblem = previewError ?? returnPreview.error;
  useEffect(() => {
    if (!previewProblem || !isMounted()) return;
    if (isProtectedDataError(previewProblem) || previewProblem.status === 404) {
      retireOrder(true);
      setError(requestErrorMessage(previewProblem, latestCopy.current.t));
    } else if (previewProblem.message === "store_order_state_conflict") {
      // The order moved on: read it again and keep the edits for the new version.
      void load();
    }
  }, [isMounted, load, previewProblem, retireOrder]);

  if (!order) {
    return (
      <Stack gap="md" miw={0} ref={layoutRef}>
        {breadcrumb}
        <VisuallyHidden component="h1">{t.breadcrumb.orderDetails}</VisuallyHidden>
        {loading || deleted ? (
          <>
            <Stack gap="xs" aria-hidden>
              <Skeleton height="var(--mantine-h1-font-size)" width="12rem" maw="100%" />
              <Skeleton height="var(--mantine-font-size-sm)" width="8rem" maw="100%" />
            </Stack>
            <Grid
              gutter="md"
              className={styles.layout}
              classNames={
                contentWidth >= 880
                  ? { inner: styles.desktopGrid, col: styles.desktopColumn }
                  : undefined
              }
            >
              <Grid.Col className={styles.products} miw={0}>
                <StoreOrderProducts />
              </Grid.Col>
              {contentWidth >= 880 && (
                <Grid.Col className={styles.information} miw={0}>
                  <Paper p="md" aria-hidden>
                    <Stack gap="sm">
                      <Skeleton height="var(--mantine-font-size-md)" width="7rem" />
                      <Skeleton height="var(--mantine-font-size-sm)" />
                      <Skeleton height="var(--mantine-font-size-sm)" />
                    </Stack>
                  </Paper>
                </Grid.Col>
              )}
            </Grid>
          </>
        ) : (
          <RecoveryAlert
            message={confirmedAction ? c.mutationConfirmedReload : error}
            retryLabel={t.common.retry}
            onRetry={refreshOrder}
          />
        )}
      </Stack>
    );
  }

  const currentOrder = order;
  const actions = getStoreOrderActions(currentOrder);
  const visibleActions = actions.filter(
    (item): item is Exclude<DialogAction, "edit_note"> =>
      item !== "edit_note" && item !== "edit_lines",
  );
  // An unresolved request may be replayed, but is not a new permission on this snapshot.
  const recoveryAction =
    pendingIntent && !actions.includes(pendingIntent.action) ? pendingIntent.action : null;
  const replaying = pendingIntent?.orderId === orderId && pendingIntent.action === action;
  const recoveryDialog =
    action !== null && (recoveryAction === action || (action === "prepare" && replaying));
  const primaryAction = getStoreOrderPrimaryAction(actions);
  visibleActions.sort((a, b) => Number(a === primaryAction) - Number(b === primaryAction));
  const prepareDraft =
    !prepareInFlight && actions.includes("prepare")
      ? inspectStorePrepareDraft(currentOrder, draft, locale)
      : null;
  const actionLocked =
    loading || Boolean(error) || reloadRequired || actionBusy || Boolean(deleteReread);
  const fieldsLocked = actionLocked || unresolved;
  // Without the buyer's request, the Admin states why the products come back.
  const reasonField =
    action === "cancel"
      ? { label: c.cancelReason, required: c.cancelReasonRequired }
      : action === "reject_return"
        ? { label: c.rejectReason, required: c.rejectReasonRequired }
        : action === "approve_return" && !currentOrder.return_request
          ? { label: c.returnReason, required: c.returnReasonRequired }
          : undefined;
  const reasonRequired = reasonField?.required;
  // Money already received must be paid back by the Admin before the order is cancelled; Core
  // gives coins back itself.
  const refundNeeded =
    action === "cancel" &&
    currentOrder.payment_status === "received" &&
    currentOrder.payment_method !== "coins";
  const coinsUsed = currentOrder.coins_used !== "0";
  const returnRefund: StoreReturnRefund | null = sentReturn
    ? { vnd: sentReturn.expected_refund_vnd ?? "0", coins: !sentReturn.refund_confirmed }
    : returnPreview.preview
      ? {
          vnd: returnPreview.preview.refund_vnd,
          coins: returnPreview.preview.refund_method === "coins",
        }
      : null;
  // Reading the preview again keeps the same object unless Core's answer changed.
  const ticked =
    confirmed &&
    (action !== "approve_return" ||
      sentReturn !== null ||
      confirmedReturn === (returnPreview.preview ?? null));
  const confirmationLabel =
    action === "approve_return"
      ? returnRefund &&
        storeReturnConfirmation(returnRefund, currentOrder.shipping_address.recipient_name, locale)
      : refundNeeded
        ? c.refundConfirm
        : action === "record_payment"
          ? c.paymentConfirm
          : action === "deliver"
            ? c.deliveredConfirm
            : null;
  const reasonError = reasonRequired
    ? actionTextError(reason, STORE_REASON_MAX_LENGTH, c, reasonRequired)
    : undefined;
  const noteError =
    action === "record_payment" ? actionTextError(note, STORE_NOTE_MAX_LENGTH, c) : undefined;
  const newDeliveryDate = adminDateInputToIso(deliveryDate);
  const deliveryDateError =
    action !== "change_delivery_date"
      ? undefined
      : !newDeliveryDate || newDeliveryDate < adminTodayIso()
        ? c.deliveryDateInvalid
        : newDeliveryDate === currentOrder.delivery_date
          ? c.deliveryDateUnchanged
          : undefined;
  const previewLines =
    action === "prepare"
      ? ((replaying ? pendingIntent.payload.lines : prepareDraft?.lines) ?? [])
      : [];
  const preview =
    action === "prepare" ? previewStorePreparedTotals(currentOrder, previewLines) : null;
  const preparedCoins =
    preview && currentOrder.coins_used !== "0"
      ? storeCoinsAtTotal(currentOrder, preview.total)
      : null;
  const editedCoins =
    lineEdit.preview && currentOrder.coins_used !== "0"
      ? storeCoinsAtTotal(currentOrder, BigInt(lineEdit.preview.order.total_vnd))
      : null;
  const timeline = [
    { label: c.placedAt, value: order.placed_at },
    { label: c.confirmedAt, value: order.confirmed_at },
    { label: c.preparedAt, value: order.prepared_at },
    { label: c.shippingAt, value: order.shipping_at },
    { label: c.deliveredAt, value: order.delivered_at },
    { label: c.paymentReceivedAt, value: order.payment_received_at },
    { label: c.cancelledAt, value: order.cancelled_at },
    {
      label: c.returnedAt,
      value: order.return_request?.status === "approved" ? order.return_request.decided_at : null,
    },
  ]
    .filter((event) => event.value)
    .sort((a, b) => Date.parse(a.value!) - Date.parse(b.value!));

  // Goods of a closed batch can only be written off; the others wait for the Admin's choice.
  const returnChoices = returnPreview.preview?.lines.map((row) => ({
    line_id: row.line_id,
    quantity: row.quantity,
    ...(row.takes_stock && {
      disposition: row.can_restock
        ? (returnDraft[row.line_id]?.disposition ?? null)
        : ("discard" as const),
    }),
  }));

  function openAction(next: DialogAction) {
    if (
      !isMounted() ||
      currentOrder.id.toLowerCase() !== orderId ||
      loading ||
      error ||
      reloadRequired ||
      actionBusy ||
      deleteLocked ||
      submitting.current
    )
      return;
    if (pendingIntent) {
      if (pendingIntent.orderId !== orderId || pendingIntent.action !== next) return;
      const { reason: sentReason, note: sentNote, payment_method } = pendingIntent.payload;
      setReason(sentReason ?? "");
      setNote(sentNote ?? "");
      setPaymentMethod(payment_method ?? null);
      setDeliveryDate(isoDateToAdminInput(pendingIntent.payload.delivery_date));
      setAction(next);
      setActionError(next === "prepare" ? c.prepareUncertain : c.mutationUncertain);
      return;
    }
    if (!actions.includes(next) || (next === "prepare" && !prepareDraft?.lines)) return;
    setAction(next);
    setPaymentMethod(null);
    setReason("");
    setNote("");
    setReturnEdits(storeReturnDraftFromOrder(currentOrder, locale));
    setDeliveryDate(isoDateToAdminInput(currentOrder.delivery_date));
    setConfirmed(false);
    setActionError("");
    setActionConflict(false);
  }

  function actionPayload(): StoreOrderActionPayload | null {
    if (!action) return null;
    if (action === "prepare") return prepareDraft?.lines ? { lines: prepareDraft.lines } : null;
    if (action === "cancel")
      return refundNeeded
        ? { reason: trimActionText(reason), refund_confirmed: true }
        : { reason: trimActionText(reason) };
    if (action === "record_payment")
      return paymentMethod ? { payment_method: paymentMethod, note: trimActionText(note) } : null;
    if (action === "change_delivery_date")
      return newDeliveryDate ? { delivery_date: newDeliveryDate } : null;
    if (action === "reject_return") return { reason: trimActionText(reason) };
    if (action === "approve_return") {
      if (!returnRefund || !returnChoices) return null;
      const lines = returnChoices.flatMap(({ disposition, ...line }) =>
        disposition === null ? [] : [{ ...line, ...(disposition && { disposition }) }],
      );
      if (lines.length !== returnChoices.length) return null;
      return {
        lines,
        expected_refund_vnd: returnRefund.vnd,
        ...(reasonRequired && { reason: trimActionText(reason) }),
        ...(!returnRefund.coins && returnRefund.vnd !== "0" && { refund_confirmed: true }),
      };
    }
    return {};
  }

  function validateActionInput() {
    if (replaying) return undefined;
    if (reasonError || noteError || deliveryDateError)
      return reasonError ?? noteError ?? deliveryDateError;
    if (action === "prepare" && !prepareDraft?.lines) return c.prepareInvalid;
    if (action === "record_payment" && !paymentMethod) return c.paymentMethodRequired;
    if (returnInspection && !returnInspection.lines) return c.returnLinesRequired;
    if (returnChoices?.some((item) => item.disposition === null))
      return c.returnDispositionRequired;
  }

  function actionDisabled() {
    if (!action || loading || error || reloadRequired || (!actions.includes(action) && !replaying))
      return true;
    if (replaying) return false;
    return Boolean(
      (confirmationLabel && !ticked) ||
      (action === "approve_return" && !returnRefund) ||
      validateActionInput(),
    );
  }

  async function submitAction() {
    if (
      !isMounted() ||
      !action ||
      currentOrder.id.toLowerCase() !== orderId ||
      actionBusy ||
      deleteLocked ||
      submitting.current ||
      loading ||
      error ||
      reloadRequired ||
      (pendingIntent ? !replaying : !actions.includes(action))
    )
      return;
    const inputError = validateActionInput();
    if (inputError) {
      setActionError(inputError);
      return;
    }
    if (actionDisabled()) return;
    const payload = pendingIntent?.payload ?? actionPayload();
    if (!payload) return;
    const intent = pendingIntent ?? {
      orderId,
      action,
      payload: {
        idempotency_key: idempotencyKeys.current.forPayload(action, payload),
        ...payload,
      },
      confirmation: { action, deliveryDate: payload.delivery_date },
    };
    try {
      const result = await mutation.submit(intent, isMounted, () => {
        discardPendingReads();
        submitting.current = true;
        setActionError("");
        setActionConflict(false);
      });
      if (!result || !isMounted()) return;
      discardPendingReads();
      if (result.kind === "saved") {
        idempotencyKeys.current.clear(action);
        setAction(null);
        setError("");
        if (result.order) {
          applyOrder(result.order);
          setReloadConflictGate(false);
          toast(latestCopy.current.c.mutationSuccess);
        }
        return;
      }
      const { error: caught, kind } = result;
      if (kind === "access" || kind === "missing") {
        retireOrder(true);
        setError(requestErrorMessage(caught, latestCopy.current.t));
        return;
      }
      if (kind === "conflict") {
        setReloadConflictGate(true);
        setActionConflict(true);
        setActionError(storeOrderConflictMessage(caught.message, latestCopy.current.locale));
      } else {
        const { t: dictionary, c: copy } = latestCopy.current;
        const feedback =
          caught.status === 408
            ? dictionary.common.requestTimeout
            : requestErrorMessage(caught, dictionary);
        const uncertain = action === "prepare" ? copy.prepareUncertain : copy.mutationUncertain;
        setActionError(kind === "unknown" ? `${feedback} ${uncertain}` : feedback);
      }
    } finally {
      submitting.current = false;
    }
  }

  const lineReplay =
    pendingIntent?.orderId === orderId && pendingIntent.action === "edit_lines"
      ? pendingIntent
      : null;
  const lineEditing = lineEdit.enabled && !prepareInFlight;
  const linesUnsaved = lineEditing && lineEdit.dirty;
  const saveLinesDisabled =
    actionLocked ||
    deleteLocked ||
    (pendingIntent ? !lineReplay : !lineEditing || !lineEdit.dirty || !lineEdit.body);
  const linePreviewProblem = previewError ? lineEditFeedbackFor(previewError, locale, t) : null;
  const lineProblem = lineEditFeedback ?? linePreviewProblem;
  // A problem about a Product shows under its row, or above the list when no row has it.
  const lineProblemRow =
    lineProblem?.productId !== undefined &&
    lineEdit.rows.some((row) => row.productId === lineProblem.productId);

  function editLines(change: () => void) {
    if (fieldsLocked) return;
    setLineEditFeedback(null);
    change();
  }

  async function saveLines() {
    if (
      !isMounted() ||
      currentOrder.id.toLowerCase() !== orderId ||
      submitting.current ||
      saveLinesDisabled
    )
      return;
    const body = lineEdit.body;
    const intent =
      lineReplay ??
      (body && {
        orderId,
        action: "edit_lines" as const,
        payload: {
          idempotency_key: idempotencyKeys.current.forPayload("edit_lines", body),
          ...body,
        },
        confirmation: { action: "edit_lines" as const },
      });
    if (!intent) return;
    let reload = false;
    try {
      const result = await mutation.submit(intent, isMounted, () => {
        discardPendingReads();
        submitting.current = true;
        setLineEditFeedback(null);
      });
      if (!result || !isMounted()) return;
      discardPendingReads();
      const { t: dictionary, c: copy, locale: current } = latestCopy.current;
      if (result.kind === "saved") {
        idempotencyKeys.current.clear("edit_lines");
        lineEdit.reset();
        if (result.order) {
          applyOrder(result.order);
          setReloadConflictGate(false);
          toast(copy.mutationSuccess);
        }
        return;
      }
      const { error: caught, kind } = result;
      if (kind === "access" || kind === "missing") {
        retireOrder(true);
        setError(requestErrorMessage(caught, dictionary));
        return;
      }
      // Another change won: read the order again and keep the edits for the new version.
      reload =
        caught.message === "store_order_state_conflict" ||
        caught.message === "store_idempotency_conflict";
      // A Farm short of stock or unusable: read the Farms again so the choice follows.
      if (caught.message === "store_stock_changed" || caught.message === "store_farm_invalid")
        lineEdit.refreshFarms();
      const problem = lineEditFeedbackFor(caught, current, dictionary);
      setLineEditFeedback(
        kind === "unknown" ? { message: `${problem.message} ${copy.mutationUncertain}` } : problem,
      );
    } finally {
      submitting.current = false;
      if (reload) void load();
    }
  }

  async function reloadConflict() {
    setAction(null);
    setActionError("");
    setActionConflict(false);
    if (action) idempotencyKeys.current.clear(action);
    await load();
  }

  const feedback = confirmedAction
    ? c.mutationConfirmedReload
    : intentRetired
      ? c.mutationRetired
      : error
        ? `${error} ${c.staleSnapshot}`
        : c.conflictReloadRequired;

  return (
    <Stack gap="md" miw={0} ref={layoutRef}>
      {breadcrumb}
      {printOpener && (
        <StoreOrderPrintDialog
          order={order}
          opener={printOpener}
          onClose={() => setPrintOpener(null)}
        />
      )}
      <Group component="header" justify="space-between" align="flex-start" gap="md">
        <Stack gap="xs" miw={0} style={{ overflowWrap: "anywhere" }}>
          <Title order={1}>{order.reference_code}</Title>
          <Group gap="sm">
            <StoreOrderStatusBadge order={order} />
            <Text size="sm">{c.sources[order.source]}</Text>
            <Text size="sm" c="dimmed">
              {c.placedAt}{" "}
              <time dateTime={order.placed_at}>{formatAdminDateTime(order.placed_at)}</time>
            </Text>
          </Group>
        </Stack>
        <Group gap="sm" align="center">
          <Tooltip label={c.refresh}>
            <ActionIcon
              ref={refreshControl}
              variant="default"
              type="button"
              aria-label={c.refresh}
              aria-busy={loading}
              loading={loading}
              disabled={actionBusy}
              onClick={refreshOrder}
            >
              <IconRefresh size={17} aria-hidden />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={c.duplicateOrder}>
            <ActionIcon
              component={AdminNavigationLink}
              href={duplicateStoreOrderHref(order.id)}
              variant="default"
              aria-label={c.duplicateOrder}
            >
              <IconCopy size={17} aria-hidden />
            </ActionIcon>
          </Tooltip>
          {actions.includes("edit_note") && (
            <Tooltip label={c.adminNote}>
              <ActionIcon
                variant="default"
                type="button"
                aria-label={c.adminNote}
                disabled={
                  actionLocked ||
                  deleteLocked ||
                  (pendingIntent !== null && pendingIntent.action !== "edit_note")
                }
                onClick={() => openAction("edit_note")}
              >
                <IconNotes size={17} aria-hidden />
              </ActionIcon>
            </Tooltip>
          )}
          <StoreOrderPrintButton disabled={loading || actionBusy} onClick={setPrintOpener} />
          <StoreOrderShareButton
            loading={sharingOrderId === orderId}
            onClick={() =>
              void shareOrder(
                orderId,
                (_reason, message) => {
                  retireOrder(true);
                  setError(message);
                },
                isMounted,
              )
            }
          />
          <StoreOrderDelete
            order={currentOrder}
            disabled={actionLocked}
            mutation={mutation}
            deletion={deletion}
          />
          {recoveryAction && (
            <Button
              variant="default"
              disabled={actionLocked || deleteLocked}
              onClick={() =>
                recoveryAction === "edit_lines" ? void saveLines() : openAction(recoveryAction)
              }
              type="button"
            >
              {c.retryRequest}
            </Button>
          )}
          {visibleActions.length > 0 && (
            <Group role="group" aria-label={c.actions} gap="sm">
              {visibleActions.map((item) => (
                <Button
                  variant={
                    item === primaryAction ? "filled" : item === "cancel" ? "outline" : "default"
                  }
                  color={item === "cancel" ? "danger" : undefined}
                  disabled={
                    actionLocked ||
                    deleteLocked ||
                    (pendingIntent !== null && pendingIntent.action !== item) ||
                    (!unresolved && item === "prepare" && (!prepareDraft?.lines || linesUnsaved))
                  }
                  key={item}
                  onClick={() => openAction(item)}
                  type="button"
                >
                  {item === "prepare" && pendingIntent?.action === "prepare"
                    ? c.retryRequest
                    : storeOrderActionLabel(item, currentOrder, locale)}
                </Button>
              ))}
            </Group>
          )}
        </Group>
      </Group>
      {!action &&
        (error || (reloadRequired && !loading)) &&
        (loading ? (
          <Alert color="danger" role="alert">
            {feedback}
          </Alert>
        ) : (
          <RecoveryAlert message={feedback} retryLabel={t.common.retry} onRetry={refreshOrder} />
        ))}
      {order.cancellation_reason && (
        <Alert color="neutral" role="note" title={c.cancellationReason}>
          <Text size="sm" style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
            {storeCancellationReason(order.cancellation_reason, locale)}
          </Text>
        </Alert>
      )}
      {unresolved && !action && (
        <Alert color="warning">{prepareInFlight ? c.prepareUncertain : c.mutationUncertain}</Alert>
      )}
      <StoreOrderReturnPanel order={order} />
      <CSAOrderPanel
        order={order}
        disabled={fieldsLocked}
        onReload={() => {
          // The reopen result supersedes any GET started before it completed.
          void load();
        }}
        onAccessDenied={(caught) => {
          retireOrder(true);
          setError(requestErrorMessage(caught, t));
        }}
      />
      <Grid
        columns={12}
        gutter="md"
        align="start"
        className={styles.layout}
        classNames={
          contentWidth >= 880 ? { inner: styles.desktopGrid, col: styles.desktopColumn } : undefined
        }
      >
        <Grid.Col className={styles.products} miw={0}>
          <StoreOrderProducts
            order={order}
            edit={
              lineEditing
                ? {
                    rows: lineEdit.rows,
                    errors: lineEdit.errors,
                    preview: lineEdit.preview?.order,
                    quotaEligible: lineEdit.quotaEligible,
                    farmOptions: lineEdit.farmOptions,
                    farmPending: lineEdit.farmPending,
                    onStockReceived: () => {
                      // The order itself carries the Farms' stock for the lines it already has.
                      void load();
                      return lineEdit.refreshStock();
                    },
                    productErrors:
                      lineProblem?.productId !== undefined && lineProblemRow
                        ? new Map([[lineProblem.productId, lineProblem.message]])
                        : undefined,
                    disabled: fieldsLocked,
                    onAdd: () => !fieldsLocked && setPicker(true),
                    onEdit: (key, values) => editLines(() => lineEdit.edit(key, values)),
                    onRemove: (key) => editLines(() => lineEdit.remove(key)),
                    save: (
                      <Button
                        type="button"
                        size="sm"
                        disabled={saveLinesDisabled}
                        loading={
                          savedIntent?.phase === "pending" &&
                          savedIntent.payload.action === "edit_lines"
                        }
                        onClick={() => void saveLines()}
                      >
                        {lineReplay ? c.retryRequest : c.editLinesSave}
                      </Button>
                    ),
                    saveNote: linesUnsaved ? c.editLinesSaveFirst : undefined,
                    error: lineProblem && !lineProblemRow ? lineProblem.message : undefined,
                    // Nothing at all while nothing changed, so it leaves no empty row.
                    footer: (lineEdit.previewPending || lineEdit.preview) && (
                      <Stack gap="xs">
                        {lineEdit.previewPending && (
                          <Text size="sm" c="dimmed" role="status">
                            {c.editLinesChecking}
                          </Text>
                        )}
                        {lineEdit.preview && (
                          <Text size="sm" fw={500} className={styles.numeric}>
                            {c.editLinesTotal
                              .replace("{before}", formatStoreMoney(order.total_vnd, locale))
                              .replace(
                                "{after}",
                                formatStoreMoney(lineEdit.preview.order.total_vnd, locale),
                              )}
                          </Text>
                        )}
                        {editedCoins && (
                          <Text size="sm" className={styles.numeric}>
                            {c.amountDue}: {formatStoreMoney(String(editedCoins.due), locale)}
                          </Text>
                        )}
                        {editedCoins && editedCoins.returned > 0n && (
                          <Text size="sm" className={styles.numeric}>
                            {c.coinsReturned}: {formatXu(String(editedCoins.returned), locale)}
                          </Text>
                        )}
                      </Stack>
                    ),
                  }
                : undefined
            }
            prepare={
              prepareDraft
                ? {
                    selections: prepareDraft.selections,
                    draft,
                    onChange: (lineId, change) => {
                      if (fieldsLocked) return;
                      setDraft((previous) => {
                        const entry = previous.get(lineId);
                        return entry
                          ? new Map(previous).set(lineId, { ...entry, ...change })
                          : previous;
                      });
                    },
                    disabled: fieldsLocked,
                  }
                : undefined
            }
          />
        </Grid.Col>
        <Grid.Col className={styles.information} miw={0}>
          <StoreOrderSummary order={order} />
        </Grid.Col>
        <Grid.Col className={styles.history} miw={0}>
          <Paper component="section" aria-labelledby={historyHeading} p="md">
            <Stack gap="md">
              <Title id={historyHeading} order={2} size="md" fw={600}>
                {c.timelineTitle}
              </Title>
              <RecordDetailFields>
                {timeline.map((event) => (
                  <RecordDetailField key={event.label} label={event.label}>
                    <time dateTime={event.value!}>{formatAdminDateTime(event.value!)}</time>
                  </RecordDetailField>
                ))}
                {order.reconciliation_note && (
                  <RecordDetailField label={c.reconciliationNote}>
                    <Text component="span" style={{ whiteSpace: "pre-wrap" }}>
                      {order.reconciliation_note}
                    </Text>
                  </RecordDetailField>
                )}
              </RecordDetailFields>
            </Stack>
          </Paper>
        </Grid.Col>
      </Grid>

      <StoreOrderProductPicker
        opened={picker && lineEditing && !fieldsLocked}
        status="preparing"
        selected={lineEdit.rows.map((row) => ({ id: row.productId }))}
        onClose={() => setPicker(false)}
        onAdd={(products) => {
          setPicker(false);
          editLines(() => lineEdit.add(products));
        }}
      />
      {action === "edit_note" ? (
        <StoreOrderNoteDialog
          order={order}
          mutation={mutation}
          deletion={deletion}
          disabled={loading || Boolean(error) || reloadRequired}
          returnFocusRef={refreshControl}
          isCurrentLocation={isMounted}
          onClose={() => setAction(null)}
          onConflict={() => setReloadConflictGate(true)}
          onReload={() => void reloadConflict()}
          onSaved={(updated) => {
            discardPendingReads();
            setAction(null);
            if (updated) applyOrder(updated);
            else void load();
          }}
          onUnavailable={(_, message) => {
            retireOrder(true);
            setError(message);
          }}
        />
      ) : action ? (
        <ConfirmationDialog
          busy={actionBusy}
          busyLabel={c.saving}
          cancelLabel={c.cancelButton}
          confirmDisabled={actionDisabled()}
          confirmLabel={
            recoveryDialog ? c.retryRequest : storeOrderActionLabel(action, currentOrder, locale)
          }
          danger={action === "cancel"}
          error={actionError}
          fallbackFocusRef={refreshControl}
          alternateLabel={actionConflict ? c.reloadAfterConflict : undefined}
          onAlternate={actionConflict ? () => void reloadConflict() : undefined}
          onCancel={() => !actionBusy && setAction(null)}
          onConfirm={() => void submitAction()}
          title={
            action === "prepare" && actionBusy
              ? c.prepareSubmitting
              : recoveryDialog
                ? c.retryRequest
                : storeOrderActionTitle(action, currentOrder, locale)
          }
        >
          {loading ? (
            <Text size="sm" c="dimmed" role="status">
              {c.detailLoading}
            </Text>
          ) : error ? (
            <RecoveryAlert message={error} retryLabel={t.common.retry} onRetry={refreshOrder} />
          ) : null}
          <RecordDetailFields>
            <RecordDetailField label={c.reference}>{order.reference_code}</RecordDetailField>
            {action === "prepare" && preview ? (
              <>
                <RecordDetailField label={c.prepareChanges}>
                  <Stack gap={4}>
                    {preview.rows.map(({ line, quantity }) => (
                      <Text key={line.id}>
                        {line.name} ·{" "}
                        {quantity === line.ordered_quantity
                          ? formatCommerceQuantity(quantity, line.sale_mode, locale)
                          : c.orderedQuantity
                              .replace(
                                "{ordered}",
                                formatCommerceQuantity(
                                  line.ordered_quantity,
                                  line.sale_mode,
                                  locale,
                                ),
                              )
                              .replace(
                                "{current}",
                                formatCommerceQuantity(quantity, line.sale_mode, locale),
                              )}
                      </Text>
                    ))}
                  </Stack>
                </RecordDetailField>
                <RecordDetailField label={c.prepareTotal}>
                  {preview.total.toString() === order.ordered_total_vnd
                    ? formatStoreMoney(order.ordered_total_vnd, locale)
                    : `${formatStoreMoney(order.ordered_total_vnd, locale)} → ${formatStoreMoney(preview.total.toString(), locale)}`}
                </RecordDetailField>
                {preparedCoins && (
                  <RecordDetailField label={c.amountDue}>
                    {formatStoreMoney(String(preparedCoins.due), locale)}
                  </RecordDetailField>
                )}
                {preparedCoins && preparedCoins.returned > 0n && (
                  <RecordDetailField label={c.coinsReturned}>
                    {formatXu(String(preparedCoins.returned), locale)}
                  </RecordDetailField>
                )}
              </>
            ) : action === "change_delivery_date" ? (
              <RecordDetailField label={c.deliveryDate}>
                {formatStoreDeliveryDate(order)}
              </RecordDetailField>
            ) : action === "deliver" ? (
              <RecordDetailField label={c.quantity}>
                {order.lines.some((line) => line.sale_mode === "weight")
                  ? // A line removed while preparing is not delivered.
                    order.lines
                      .filter((line) => line.quantity > 0)
                      .map((line) => (
                        <Text key={line.id}>
                          {line.name} ·{" "}
                          {formatCommerceQuantity(line.quantity, line.sale_mode, locale)}
                        </Text>
                      ))
                  : String(order.lines.reduce((total, line) => total + line.quantity, 0))}
              </RecordDetailField>
            ) : (
              <RecordDetailField label={c.total}>
                {formatStoreMoney(order.total_vnd, locale)}
              </RecordDetailField>
            )}
            {coinsUsed && action === "record_payment" && (
              <RecordDetailField label={c.amountDue}>
                {formatStoreMoney(order.amount_due_vnd, locale)}
              </RecordDetailField>
            )}
            {coinsUsed && action === "cancel" && (
              <RecordDetailField label={c.coinsReturned}>
                {formatXu(order.coins_used, locale)}
              </RecordDetailField>
            )}
            {coinsUsed && refundNeeded && (
              <RecordDetailField label={c.moneyReturned}>
                {formatStoreMoney(order.amount_due_vnd, locale)}
              </RecordDetailField>
            )}
          </RecordDetailFields>
          {action === "prepare" && (
            <Text size="sm" c="dimmed">
              {c.prepareHint}
            </Text>
          )}
          {preview?.rows.some(
            // Raised above the saved line (what was ordered until an edit) on a points line.
            ({ line, quantity }) =>
              (line.ordered_quota_quantity > 0 || line.quota_quantity > 0) &&
              quantity > line.quantity,
          ) && (
            <Text size="sm" c="dimmed">
              {c.prepareRaisedQuotaNote}
            </Text>
          )}
          {action === "cancel" && ["pending_delivery", "shipping"].includes(order.status) && (
            <Text size="sm" c="dimmed">
              {c.cancelRestocks}
            </Text>
          )}
          {action === "change_delivery_date" && (
            <Input.Wrapper
              id={deliveryDateId}
              label={c.deliveryDateNew}
              required
              error={replaying ? undefined : deliveryDateError}
            >
              <AdminDateInput
                id={deliveryDateId}
                required
                disabled={fieldsLocked}
                value={deliveryDate}
                pickerLabel={storeOrderCreateCopy(locale).datePicker}
                min={adminTodayIso()}
                aria-invalid={Boolean(!replaying && deliveryDateError)}
                onValueChange={(value) => {
                  setDeliveryDate(value);
                  setActionError("");
                }}
              />
            </Input.Wrapper>
          )}
          {action === "record_payment" && (
            <FormSelect
              label={c.paymentMethod}
              required
              withAsterisk={false}
              disabled={fieldsLocked}
              value={paymentMethod}
              onChange={(value) => {
                if (fieldsLocked) return;
                setPaymentMethod(storePaymentMethods.find((method) => method === value) ?? null);
                setActionError("");
              }}
              data={storePaymentMethods.map((method) => ({
                value: method,
                label: storePaymentMethodLabel(method, locale),
              }))}
            />
          )}
          {action === "approve_return" && (
            <StoreOrderReturnFields
              order={order}
              draft={returnDraft}
              errors={returnInspection?.errors ?? {}}
              preview={returnPreview.preview}
              latest={sentReturn ? undefined : returnPreview.latest}
              refund={returnRefund}
              disabled={fieldsLocked}
              onChange={(lineId, change) => {
                setReturnEdits((previous) => ({
                  ...previous,
                  [lineId]: { ...previous[lineId], ...change },
                }));
                // The tick was given for the previous products.
                setConfirmed(false);
                setActionError("");
              }}
            />
          )}
          {returnInspection && !returnInspection.lines && (
            <Text size="sm" c="dimmed" role="status">
              {c.returnLinesRequired}
            </Text>
          )}
          {returnPreview.error && !loading && !error && (
            <RecoveryAlert
              message={
                returnPreview.error.status === 408
                  ? t.common.requestTimeout
                  : requestErrorMessage(returnPreview.error, t)
              }
              retryLabel={t.common.retry}
              onRetry={returnPreview.retry}
            />
          )}
          {reasonField && (
            <Textarea
              label={reasonField.label}
              required
              withAsterisk={false}
              disabled={fieldsLocked}
              error={replaying ? undefined : reasonError}
              value={reason}
              onChange={(event) => {
                setReason(event.currentTarget.value);
                setActionError("");
              }}
            />
          )}
          {action === "record_payment" && (
            <Textarea
              label={c.note}
              disabled={fieldsLocked}
              error={replaying ? undefined : noteError}
              value={note}
              onChange={(event) => {
                setNote(event.currentTarget.value);
                setActionError("");
              }}
            />
          )}
          {confirmationLabel && (
            <Checkbox
              label={confirmationLabel}
              checked={ticked}
              disabled={fieldsLocked}
              onChange={(event) => {
                setConfirmed(event.currentTarget.checked);
                setConfirmedReturn(returnPreview.preview ?? null);
              }}
            />
          )}
        </ConfirmationDialog>
      ) : null}
    </Stack>
  );
}
