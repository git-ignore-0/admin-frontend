"use client";

import { formatWeightKg } from "@/lib/commerce-quantity";
import { commerceWeightCopy } from "@/lib/commerce-weight-copy";
import { Alert, Box, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { keepPreviousData, onlineManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { useAddressFields } from "@/components/address-fields";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { PageHeading } from "@/components/page-heading";
import { RecoveryAlert } from "@/components/recovery-alert";
import { StoreOrderCreateOrderFields } from "@/components/store-order-create-order-fields";
import { StoreOrderBuyerFields, useStoreOrderBuyer } from "@/components/store-order-create-buyer";
import {
  StoreOrderCreatePricing,
  StoreOrderCreateProducts,
} from "@/components/store-order-create-products";
import { OrderReviewFields } from "@/components/store-order-create-review";
import { StoreOrderProductPicker } from "@/components/store-order-product-picker";
import { useToast } from "@/components/toast-provider";
import { adminTodayIso, formatAdminDate } from "@/lib/admin-date";
import {
  quoteAdminStoreOrder,
  type StoreOrderInitialStatus,
  type StoreOrderGuest,
  type StoreOrderQuote,
  type StoreOrderQuoteInput,
} from "@/lib/admin-store-order-api";
import {
  isProtectedDataError,
  isUncertainMutationError,
  requestErrorMessage,
  type ClientApiError,
} from "@/lib/client-error";
import { formatVietnamPhone } from "@/lib/phone-number";
import { findSupportedShippingLocation, supportedShippingAreasOptions } from "@/lib/shipping-areas";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import { keepUnchangedOrderErrors, storeOrderCreateErrors } from "@/lib/store-order-create-errors";
import {
  blankStoreOrderDraft,
  changeStoreOrderStatus,
  MAX_ORDER_LINES,
  storeOrderDeliveryMinimum,
  storeOrderSameDayCutoffApplies,
  validateStoreOrderDraft,
  type StoreOrderDraft,
} from "@/lib/store-order-draft";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import type { StoreProduct } from "@/lib/types";
import { useStoreOrderCreation } from "@/lib/use-store-order-creation";

import styles from "./store-order-create.module.css";

const listPath = "/store-orders";
const routePath = `${listPath}/new`;

type OrderDraft = StoreOrderDraft<StoreProduct>;

function guestAreaKey({ province_code, ward_code }: StoreOrderGuest) {
  return `${province_code}:${ward_code}`;
}

function isUnsupportedAreaRejection(error: unknown) {
  return (
    error instanceof Error &&
    error.message === "store_shipping_area_unsupported" &&
    (error as ClientApiError).status !== 499 &&
    !isProtectedDataError(error) &&
    !isUncertainMutationError(error)
  );
}
type OrderReview = {
  input: StoreOrderQuoteInput;
  quote: StoreOrderQuote;
  addressChanged: boolean;
};

function useVietnamDay() {
  const [today, setToday] = useState(() => adminTodayIso());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      const now = new Date();
      const day = adminTodayIso(now);
      setToday(day);
      const midnight = new Date(`${day}T00:00:00+07:00`);
      const nextDay = midnight.getTime() + 24 * 60 * 60 * 1000;
      timer = setTimeout(refresh, Math.max(nextDay - now.getTime(), 1));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}

/**
 * A delivery fee that still follows the Backend's suggestion belongs to the address it was
 * suggested for. When the buyer or the area changes, drop it so a stale fee is never sent as
 * the confirmed one; the next suggestion fills it in again.
 */
function withFreshShippingFee(previous: OrderDraft, next: OrderDraft): OrderDraft {
  if (next.shippingFeeEdited || next.shippingFee === "") return next;
  const area = (draft: OrderDraft) =>
    draft.buyerType === "user" ? `user:${draft.userId}` : `guest:${guestAreaKey(draft.guest)}`;
  return area(previous) === area(next)
    ? next
    : { ...next, shippingFee: "", shippingFeeRejected: false };
}

function quoteChangedAddress(previous: StoreOrderGuest | null, next: StoreOrderGuest) {
  return (
    previous !== null &&
    (previous.recipient_name.trim() !== next.recipient_name ||
      formatVietnamPhone(previous.phone_number) !== formatVietnamPhone(next.phone_number) ||
      previous.address.trim() !== next.address ||
      previous.province_code !== next.province_code ||
      previous.ward_code !== next.ward_code)
  );
}

export function StoreOrderCreate() {
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const toast = useToast();
  const router = useRouter();
  const queryClient = useQueryClient();
  const scope = useAdminRecordScope(routePath);
  const [editableDraft, setDraft] = useState(() => blankStoreOrderDraft<StoreProduct>());
  const [showErrors, setShowErrors] = useState(false);
  const [picker, setPicker] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<unknown>();
  const [previousError, setPreviousError] = useState<{
    error: ClientApiError;
    draft: OrderDraft;
  }>();
  const [review, setReview] = useState<OrderReview | null>(null);
  const [rejectedGuestArea, setRejectedGuestArea] = useState<string>();
  const quotingRef = useRef(false);
  const submit = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const lastFocusedAttempt = useRef(0);
  const feedback = useRef<HTMLDivElement>(null);
  const recipientHeading = useId();
  function resetDraft() {
    scope.retire();
    quotingRef.current = false;
    setQuoting(false);
    setDraft(blankStoreOrderDraft<StoreProduct>());
    setReview(null);
    setShowErrors(false);
    setPicker(false);
    setPreviousError(undefined);
    setRejectedGuestArea(undefined);
  }

  const creation = useStoreOrderCreation({
    onConfirmed(id) {
      resetDraft();
      toast(copy.confirmed);
      router.replace(`${listPath}/${id}`);
    },
    onRejected(draft, issue) {
      setDraft(draft);
      setShowErrors(true);
      if (isUnsupportedAreaRejection(issue)) refreshRejectedArea(draft);
    },
    onAccessDenied: resetDraft,
  });

  const intent = creation.intent;
  const recovery = creation.unresolved;
  const draft = creation.draft ?? editableDraft;
  const currentDraft = useRef({ draft, locale });
  useLayoutEffect(() => {
    currentDraft.current = { draft, locale };
  }, [draft, locale]);
  const today = useVietnamDay();
  // Dates and times are compared with the real clock; `today` only re-renders at midnight.
  const now = new Date();
  const preview = validateStoreOrderDraft(draft, locale, now);
  const deliveryMinimum = storeOrderDeliveryMinimum(draft, now);
  const cutoffNote = storeOrderSameDayCutoffApplies(draft.status, now);
  const submitLabel = c.createOrder;
  const buyer = useStoreOrderBuyer(draft.buyerType === "user" ? draft.userId : null);
  const activeReview =
    review && preview.input && JSON.stringify(preview.input) === JSON.stringify(review.input)
      ? review
      : null;
  const busy = intent?.phase === "pending";
  const protectedError = quoteError && isProtectedDataError(quoteError);
  const locked = Boolean(intent || recovery || protectedError);
  const guestAddress = useAddressFields(draft.guest, draft.buyerType === "guest" && !locked);
  // The Backend proposes Farms, their stock and the delivery fee once the order is specific enough.
  const [suggestionKey] = useDebouncedValue(JSON.stringify(preview.suggestionInput), 400);
  const suggestionQuery = useQuery({
    queryKey: ["store-order-create", "suggestion", suggestionKey],
    enabled: preview.suggestionInput !== null && !locked && !review,
    retry: false,
    gcTime: 0,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => quoteAdminStoreOrder(JSON.parse(suggestionKey), signal),
  });
  const suggestion =
    suggestionQuery.data && suggestionQuery.isSuccess && preview.suggestionInput
      ? suggestionQuery.data
      : undefined;
  // The fee depends on the address. Only a proposal made for exactly the draft on screen may fill
  // it in: not a kept previous one, nor an earlier request that finishes after the buyer changed.
  const suggestedFee =
    suggestion &&
    !suggestionQuery.isPlaceholderData &&
    suggestionKey === JSON.stringify(preview.suggestionInput)
      ? suggestion.suggested_shipping_fee_vnd
      : undefined;
  useEffect(() => {
    if (!suggestion || locked) return;
    setDraft((current) => {
      let changed = false;
      const lines = current.lines.map((line) => {
        const row = suggestion.lines.find((candidate) => candidate.product_id === line.product.id);
        if (!row || current.status === "delivered") return line;
        if (row.farms.some((farm) => farm.farm_id === line.farmId)) return line;
        const farmId = row.suggested_farm_id ?? "";
        if (farmId === line.farmId) return line;
        changed = true;
        return { ...line, farmId };
      });
      const fee = suggestedFee;
      const followFee =
        !current.shippingFeeEdited &&
        fee !== undefined &&
        fee !== null &&
        current.shippingFee !== fee;
      if (!changed && !followFee) return current;
      return { ...current, lines, ...(followFee && { shippingFee: fee }) };
    });
  }, [suggestion, suggestedFee, locked]);
  const guestAreaRejected =
    draft.buyerType === "guest" && rejectedGuestArea === guestAreaKey(draft.guest);
  const storageError = creation.storage.status === "blocked" ? creation.storage.issue : undefined;

  function refreshRejectedArea(rejectedDraft: OrderDraft) {
    if (rejectedDraft.buyerType === "guest") {
      setRejectedGuestArea(guestAreaKey(rejectedDraft.guest));
    }
    void guestAddress.query.refetch({ cancelRefetch: false });
  }

  async function revalidateGuestArea(guest: StoreOrderGuest) {
    const options = supportedShippingAreasOptions(locale);
    if (
      !onlineManager.isOnline() ||
      queryClient.getQueryState(options.queryKey)?.fetchStatus === "paused"
    ) {
      setQuoteError(new Error("network_error"));
      return false;
    }
    try {
      // Force a network read even when the form's cache entry is still fresh.
      // TanStack shares any already pending read for this key.
      const areas = await queryClient.fetchQuery({ ...options, staleTime: 0 });
      return Boolean(findSupportedShippingLocation(areas, guest).ward);
    } catch {
      // The shared query exposes the read failure and retry on AddressFields.
      return false;
    }
  }

  function matchesCurrentInput(input: StoreOrderQuoteInput) {
    const latest = currentDraft.current;
    return (
      JSON.stringify(validateStoreOrderDraft(latest.draft, latest.locale).input) ===
      JSON.stringify(input)
    );
  }

  function update(change: (previous: OrderDraft) => OrderDraft) {
    if (!creation.canEdit() || protectedError) return;
    scope.retire();
    quotingRef.current = false;
    setQuoting(false);
    setReview(null);
    if (problem) setPreviousError({ error: problem, draft });
    setQuoteError(undefined);
    creation.clearIssue();
    setDraft((previous) => withFreshShippingFee(previous, change(previous)));
  }

  function changeStatus(status: StoreOrderInitialStatus) {
    if (!creation.canEdit() || protectedError || status === draft.status) return;
    update((previous) => changeStoreOrderStatus(previous, status));
  }

  async function reviewOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creation.canSubmit() || quotingRef.current || protectedError) return;
    setShowErrors(true);
    setQuoteError(undefined);
    setPreviousError(undefined);
    creation.clearIssue();
    setReview(null);
    const { input } = validateStoreOrderDraft(draft, locale);
    if (
      !input ||
      (draft.buyerType === "user" &&
        (!buyer.eligible ||
          (draft.status !== "delivered" && buyer.address?.is_supported === false)))
    ) {
      setValidationAttempt((version) => version + 1);
      return;
    }
    const read = scope.beginRead();
    quotingRef.current = true;
    setQuoting(true);
    try {
      if (input.guest) {
        const supported = await revalidateGuestArea(input.guest);
        if (!read.current() || !matchesCurrentInput(input) || !creation.canSubmit()) return;
        if (!supported) {
          setValidationAttempt((version) => version + 1);
          return;
        }
        if (guestAreaRejected) setRejectedGuestArea(undefined);
      }
      const quote = await quoteAdminStoreOrder(input, read.signal);
      if (read.current() && matchesCurrentInput(input)) {
        setReview({
          input,
          quote,
          addressChanged: quoteChangedAddress(buyer.address, quote.shipping_address),
        });
      }
    } catch (error) {
      if (read.current()) {
        setQuoteError(error);
        setValidationAttempt((version) => version + 1);
        if (isUnsupportedAreaRejection(error)) refreshRejectedArea(draft);
        if (isProtectedDataError(error)) {
          setDraft(blankStoreOrderDraft<StoreProduct>());
          setPicker(false);
        }
      }
    } finally {
      if (read.current()) {
        quotingRef.current = false;
        setQuoting(false);
      }
    }
  }

  function discardReview() {
    setReview(null);
    setShowErrors(true);
    setValidationAttempt((version) => version + 1);
  }

  async function create() {
    if (!activeReview || quotingRef.current || !creation.canSubmit()) return;
    const { input, quote } = activeReview;
    if (guestAreaRejected || !matchesCurrentInput(input)) {
      discardReview();
      return;
    }
    if (input.guest) {
      const current = scope.capture();
      quotingRef.current = true;
      setQuoting(true);
      try {
        const supported = await revalidateGuestArea(input.guest);
        if (!current()) return;
        if (!supported || !matchesCurrentInput(input) || !creation.canSubmit()) {
          discardReview();
          return;
        }
      } finally {
        if (current()) {
          quotingRef.current = false;
          setQuoting(false);
        }
      }
    }
    setReview(null);
    void creation.create(
      { ...input, confirmation: quote.confirmation, idempotency_key: crypto.randomUUID() },
      draft,
    );
  }

  const issue = creation.issue ?? quoteError;
  const problem: ClientApiError | undefined = issue instanceof Error ? issue : undefined;
  const issueCode = problem?.message ?? "";
  const validationError = problem ? { error: problem, draft } : previousError;
  const backendErrors = keepUnchangedOrderErrors(
    storeOrderCreateErrors(
      validationError?.error,
      validationError?.draft.lines.map(({ product }) => product) ?? [],
      copy.guestInvalid,
      (mode) => (mode === "weight" ? commerceWeightCopy(locale).quantityError : copy.quantityError),
      copy.moneyError,
      copy.productUnavailable,
      copy.stockChanged,
      copy.farmInvalid,
    ),
    validationError?.draft,
    draft,
  );
  const feedbackStage =
    intent?.phase ?? (recovery ? "unknown" : issue != null ? issueCode || "failed" : "");
  useLayoutEffect(() => {
    if (intent || recovery || protectedError) {
      feedback.current?.focus();
      return;
    }
    const attempted = validationAttempt !== lastFocusedAttempt.current;
    lastFocusedAttempt.current = validationAttempt;
    if (!attempted && !issue) return;
    const firstInvalid = form.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not([disabled]), [data-order-field-error]',
    );
    (firstInvalid ?? feedback.current)?.focus();
  }, [feedbackStage, intent, issue, protectedError, recovery, validationAttempt]);
  const businessErrors: Record<string, string> = {
    commerce_weight_disabled: commerceWeightCopy(locale).featureDisabled,
    store_requote_required: copy.requote,
    store_creation_closed: copy.creationClosed,
    store_recovered_request_closed: copy.recoveredRequestClosed,
    store_stock_changed: copy.stockChanged,
    store_product_changed: copy.productUnavailable,
    store_shipping_area_unsupported: copy.shippingUnsupported,
    store_membership_frozen: copy.memberFrozen,
    store_buyer_not_found: copy.buyerInvalid,
    store_buyer_ineligible: copy.buyerInvalid,
    store_shipping_address_required: copy.buyerInvalid,
    store_shipping_address_invalid: copy.buyerInvalid,
    store_phone_invalid: t.phoneInput.invalid,
    store_delivery_date_invalid: copy.dateInvalid.replace(
      "{date}",
      formatAdminDate(deliveryMinimum),
    ),
    store_placed_at_invalid: copy.placedAtInvalid,
    store_delivered_at_invalid: copy.deliveredAtInvalid,
    store_farm_invalid: copy.farmInvalid,
    store_payment_pending_requires_total: copy.zeroTotalError,
    store_order_amount_out_of_range: copy.totalError,
    store_duplicate_product: copy.productsRequired,
  };
  const guestErrors = { ...backendErrors.buyer };
  if (guestAreaRejected && guestAddress.ward) {
    guestErrors.ward_code ??= t.csaCustomers.shippingAreaUnsupported;
  }
  if (issueCode === "store_buyer_not_found" || issueCode === "store_buyer_ineligible") {
    guestErrors.user ??= copy.buyerInvalid;
  }
  if (showErrors) {
    for (const field of ["recipient_name", "province_code", "ward_code", "address"] as const) {
      const fieldIssue = preview.errors.guest[field];
      if (fieldIssue && !guestErrors[field])
        guestErrors[field] = fieldIssue === "required" ? copy.guestRequired : copy.guestInvalid;
    }
    if (preview.errors.guest.phone_number === "required")
      guestErrors.phone_number ??= t.phoneInput.required;
    if (preview.errors.user) guestErrors.user ??= copy.buyerRequired;
  }
  const dateError =
    showErrors && (preview.errors.deliveryDate || backendErrors.date)
      ? copy.dateInvalid.replace("{date}", formatAdminDate(deliveryMinimum))
      : undefined;
  const placedAtError =
    showErrors && (preview.errors.placedAt || backendErrors.placedAt)
      ? copy.placedAtInvalid
      : undefined;
  const deliveredAtError =
    showErrors && (preview.errors.deliveredAt || backendErrors.deliveredAt)
      ? copy.deliveredAtInvalid
      : undefined;
  const noteError =
    (showErrors && preview.errors.adminNote) || backendErrors.note
      ? copy.adminNoteInvalid
      : undefined;
  const detailPath =
    intent?.phase === "confirmed" && "id" in intent.receipt
      ? `${listPath}/${intent.receipt.id}`
      : null;

  return (
    <Stack gap="md" miw={0}>
      <AdminBreadcrumbForRoute
        pathname={routePath}
        items={[{ label: t.common.storeOrders, href: listPath }, { label: c.createOrder }]}
      />
      <PageHeading title={c.createOrder} visuallyHiddenTitle />
      {storageError !== undefined && (
        <RecoveryAlert
          message={
            storageError instanceof Error && storageError.message === "store_recovery_corrupt"
              ? copy.recoveryCorrupt
              : copy.recoveryUnavailable
          }
          retryLabel={t.common.retry}
          onRetry={creation.refreshStorage}
        />
      )}
      {intent?.phase === "retired" || protectedError ? (
        <Alert ref={feedback} tabIndex={-1} color="danger" role="alert">
          {t.common.forbidden}
        </Alert>
      ) : detailPath ? (
        <Paper p="md" ref={feedback} tabIndex={-1}>
          <Stack gap="sm" align="flex-start">
            <Text role="status">
              {intent?.phase === "confirmed" &&
              "id" in intent.receipt &&
              intent.receipt.conflictingKey
                ? copy.conflictResolved
                : copy.confirmed}
            </Text>
            <Group gap="xs">
              <Button component={AdminNavigationLink} href={detailPath}>
                {copy.openOrder}
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={async () => {
                  if (await creation.startAnother()) resetDraft();
                }}
              >
                {copy.startAnother}
              </Button>
            </Group>
          </Stack>
        </Paper>
      ) : (
        <Box
          component="form"
          ref={form}
          noValidate
          onSubmit={reviewOrder}
          className={styles.container}
        >
          <Stack gap="md">
            {feedbackStage && (
              <Stack ref={feedback} tabIndex={-1} gap="xs">
                {recovery && creation.storage.status === "ready" && (
                  <Stack gap="xs" align="flex-start">
                    <RecoveryAlert
                      message={
                        issueCode === "create_receipt_not_found"
                          ? copy.creationMissing
                          : recovery.conflictingKey
                            ? copy.creationConflict
                            : issueCode === "store_payment_unavailable"
                              ? copy.paymentUnavailable
                              : issueCode === "store_requote_required" ||
                                  issueCode === "store_stock_changed"
                                ? copy.replayRequote
                                : recovery.submission
                                  ? copy.creationUnknown
                                  : copy.recoveryOnly
                      }
                      retryLabel={copy.check}
                      onRetry={() => void creation.recover()}
                    />
                    {!recovery.conflictingKey && (
                      <Group gap="xs">
                        {recovery.submission && (
                          <Button
                            type="button"
                            variant="default"
                            onClick={() => void creation.replay()}
                          >
                            {copy.replay}
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="default"
                          onClick={() => void creation.close()}
                        >
                          {recovery.submission ? copy.closeRequest : copy.closeRecoveredRequest}
                        </Button>
                      </Group>
                    )}
                  </Stack>
                )}
                {busy && (
                  <Alert color="info" role="status">
                    {creation.operation === "recover"
                      ? copy.checking
                      : creation.operation === "close"
                        ? copy.closing
                        : copy.creating}
                  </Alert>
                )}
                {!intent && issue != null && (
                  <Alert color="warning" role="alert">
                    {businessErrors[issueCode] ??
                      requestErrorMessage(issue, t, {
                        initial_status: copy.startingStatus,
                        placed_at: copy.placedAt,
                        delivered_at: copy.deliveredAt,
                        payment_method: copy.paymentMethod,
                        admin_note: copy.adminNote,
                        farm_id: copy.farm,
                        delivery_date: c.deliveryDate,
                        buyer_user_id: c.recipient,
                        recipient_name: c.recipientName,
                        phone_number: c.phone,
                        province_code: t.addressFields.province,
                        ward_code: t.addressFields.ward,
                        address: t.addressFields.address,
                        lines: c.productsTitle,
                        quantity: c.quantity,
                        unit_price_vnd: copy.unitPrice,
                        shipping_fee_vnd: c.shippingFee,
                      })}
                  </Alert>
                )}
              </Stack>
            )}
            <div className={styles.sections}>
              <Paper component="section" aria-labelledby={recipientHeading} p="md" miw={0}>
                <Stack gap="sm">
                  <Title id={recipientHeading} order={2} size="md" fw={600}>
                    {c.recipient}
                  </Title>
                  <StoreOrderBuyerFields
                    status={draft.status}
                    userId={draft.userId}
                    onUserChange={(userId) => update((previous) => ({ ...previous, userId }))}
                    guest={draft.guest}
                    guestAddress={guestAddress}
                    onGuestChange={(change) =>
                      update((previous) => ({
                        ...previous,
                        guest: { ...previous.guest, ...change },
                      }))
                    }
                    guestPhoneEntry={draft.guestPhoneEntry}
                    onGuestPhoneChange={({ value, entry }) =>
                      update((previous) => ({
                        ...previous,
                        guest: { ...previous.guest, phone_number: value },
                        guestPhoneEntry: entry,
                      }))
                    }
                    buyerType={draft.buyerType}
                    onBuyerTypeChange={(buyerType) =>
                      update((previous) => ({ ...previous, buyerType }))
                    }
                    lookup={buyer}
                    disabled={locked}
                    errors={guestErrors}
                  />
                </Stack>
              </Paper>
              <div className={styles.products}>
                <StoreOrderCreateOrderFields
                  draft={draft}
                  disabled={locked}
                  today={today}
                  deliveryMinimum={deliveryMinimum}
                  cutoffNote={cutoffNote}
                  errors={{
                    status: backendErrors.status ? copy.guestInvalid : undefined,
                    placedAt: placedAtError,
                    deliveredAt: deliveredAtError,
                    deliveryDate: dateError,
                    note: noteError,
                  }}
                  onStatusChange={changeStatus}
                  onChange={(change) => update((previous) => ({ ...previous, ...change }))}
                />
                <StoreOrderCreateProducts
                  status={draft.status}
                  lines={draft.lines}
                  preview={preview}
                  suggestion={suggestion}
                  suggestionPending={suggestionQuery.isFetching}
                  showErrors={showErrors}
                  lineErrors={backendErrors.lines}
                  productsError={backendErrors.products ? copy.productsRequired : undefined}
                  disabled={locked}
                  onPicker={() => setPicker(true)}
                  onEdit={(id, values) =>
                    update((previous) => ({
                      ...previous,
                      lines: previous.lines.map((line) =>
                        line.product.id === id ? { ...line, ...values } : line,
                      ),
                    }))
                  }
                  onRemove={(id) =>
                    update((previous) => ({
                      ...previous,
                      lines: previous.lines.filter((line) => line.product.id !== id),
                    }))
                  }
                />
              </div>
              <StoreOrderCreatePricing
                status={draft.status}
                suggestedFee={suggestedFee}
                zeroTotalRejected={backendErrors.zeroTotal}
                rawShipping={draft.shippingFee}
                shippingRejected={draft.shippingFeeRejected}
                shippingError={backendErrors.shipping}
                disabled={locked}
                showErrors={showErrors}
                preview={preview}
                quote={activeReview?.quote}
                onShippingChange={(shippingFee, shippingFeeRejected = false) =>
                  update((previous) => ({
                    ...previous,
                    shippingFee,
                    shippingFeeRejected,
                    shippingFeeEdited: true,
                  }))
                }
              />
            </div>
            <Group component="footer" justify="flex-end" gap="xs">
              <Button component={AdminNavigationLink} href={listPath} variant="default">
                {copy.cancel}
              </Button>
              <Button
                ref={submit}
                type="submit"
                loading={quoting || busy}
                disabled={
                  locked ||
                  creation.storage.status !== "ready" ||
                  (draft.buyerType === "user" &&
                    Boolean(draft.userId) &&
                    (!buyer.eligible ||
                      (draft.status !== "delivered" && buyer.address?.is_supported === false)))
                }
              >
                {quoting ? copy.quoting : submitLabel}
              </Button>
            </Group>
          </Stack>
        </Box>
      )}
      <StoreOrderProductPicker
        opened={picker && !locked}
        onClose={() => setPicker(false)}
        status={draft.status}
        selected={draft.lines.map((line) => line.product)}
        onAdd={(products) => {
          update((previous) => {
            const ids = new Set(previous.lines.map((line) => line.product.id));
            const added = products.filter((product) => {
              if (ids.has(product.id) || ids.size >= MAX_ORDER_LINES) return false;
              ids.add(product.id);
              return true;
            });
            return {
              ...previous,
              lines: [
                ...previous.lines,
                ...added.map((product) => ({
                  product,
                  quantity:
                    product.sale_mode === "weight" && previous.status !== "delivered"
                      ? formatWeightKg(product.min_order_quantity ?? 100, locale, false)
                      : "1",
                  ...(product.sale_mode === "weight" && { quantityLocale: locale }),
                  // A discontinued product has no price to suggest.
                  unitPrice: product.status === "active" ? product.retail_price_vnd : "",
                  farmId: "",
                })),
              ],
            };
          });
          setPicker(false);
        }}
      />
      {activeReview && !locked && (
        <ConfirmationDialog
          title={copy.confirmTitle}
          cancelLabel={copy.cancel}
          confirmLabel={copy.confirm}
          busyLabel={copy.quoting}
          busy={quoting}
          returnFocusRef={submit}
          fallbackFocusRef={feedback}
          onCancel={() => setReview(null)}
          onConfirm={create}
        >
          <OrderReviewFields review={activeReview} />
        </ConfirmationDialog>
      )}
    </Stack>
  );
}
