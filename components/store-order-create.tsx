"use client";

import AdminRouteLoading from "@/app/(admin)/loading";
import { commerceWeightCopy } from "@/lib/commerce-weight-copy";
import { Alert, Box, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { onlineManager, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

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
import { useVietnamDay } from "@/components/use-vietnam-day";
import { formatAdminDate } from "@/lib/admin-date";
import { useAdminUserCoins } from "@/lib/admin-users-query";
import {
  getAdminStoreOrderFarmOptions,
  storeOrderFarmOptionsKey,
  quoteAdminStoreOrder,
  type StoreOrderFarmOptionsInput,
  type StoreOrderInitialStatus,
  type StoreOrderGuest,
  type StoreOrderLinePoints,
  type StoreOrderQuote,
  type StoreOrderQuoteInput,
} from "@/lib/admin-store-order-api";
import {
  apiErrorContext,
  isProtectedDataError,
  isUncertainMutationError,
  requestErrorMessage,
  type ClientApiError,
} from "@/lib/client-error";
import { formatVietnamPhone } from "@/lib/phone-number";
import {
  findSupportedShippingLocation,
  quoteShippingFee,
  supportedShippingAreasOptions,
} from "@/lib/shipping-areas";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import { splitOrderFieldErrors } from "@/lib/store-order-field-errors";
import { keepUnchangedOrderErrors, storeOrderCreateErrors } from "@/lib/store-order-create-errors";
import {
  blankStoreOrderDraft,
  changeStoreOrderBuyer,
  changeStoreOrderStatus,
  giveStoreOrderAccount,
  MAX_ORDER_LINES,
  newStoreOrderProductLine,
  storeOrderDeliveryMinimum,
  storeOrderFeeAreaKey,
  storeOrderPointsBuyer,
  storeOrderTakesCoupon,
  validateStoreOrderDraft,
  type StoreOrderDraft,
} from "@/lib/store-order-draft";
import {
  followStoreOrderFarmOptions,
  readStoreOrderFarmsAgain,
} from "@/lib/store-order-farm-choice";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import type { StoreProduct } from "@/lib/types";
import { currentRejection, useOrderRejection } from "@/lib/use-order-rejection";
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
type OrderReviewRequest = {
  input: StoreOrderQuoteInput;
  shippingAreaKey: string;
};

type OrderReview = OrderReviewRequest & {
  quote: StoreOrderQuote;
  addressChanged: boolean;
};

type DeliveryChange = {
  kind: "address" | "fee";
  area: Pick<StoreOrderGuest, "province_code" | "ward_code">;
};

function matchesReviewRequest(
  request: OrderReviewRequest,
  input: StoreOrderQuoteInput | null,
  shippingAreaKey: string,
) {
  return (
    request.shippingAreaKey === shippingAreaKey &&
    input !== null &&
    JSON.stringify(input) === JSON.stringify(request.input)
  );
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

function withSuggestedShippingFee(draft: OrderDraft, fee = ""): OrderDraft {
  return {
    ...draft,
    shippingFee: fee,
    shippingFeeRejected: false,
    shippingFeeAreaKey: undefined,
  };
}

export function StoreOrderCreate({
  initialDraft,
  prefillNotice,
  publicOrigin = null,
}: {
  initialDraft?: OrderDraft;
  prefillNotice?: ReactNode;
  publicOrigin?: string | null;
}) {
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const toast = useToast();
  const router = useRouter();
  const queryClient = useQueryClient();
  const scope = useAdminRecordScope(routePath);
  const [editableDraft, setDraft] = useState(
    () => initialDraft ?? blankStoreOrderDraft<StoreProduct>(),
  );
  const [showPrefillNotice, setShowPrefillNotice] = useState(Boolean(prefillNotice));
  const [showErrors, setShowErrors] = useState(false);
  const [picker, setPicker] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const rejection = useOrderRejection();
  const { quoteError, report: reportQuoteError, forgetKept } = rejection;
  const [review, setReview] = useState<OrderReview | null>(null);
  const [deliveryChange, setDeliveryChange] = useState<DeliveryChange | null>(null);
  const [rejectedGuestArea, setRejectedGuestArea] = useState<string>();
  // Whether a buyer's package covers a Product, kept while a newer answer is on its way.
  const [eligibility, setEligibility] = useState<ReadonlyMap<string, boolean>>(new Map());
  const quotingRef = useRef(false);
  const submit = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [validationAttempt, setValidationAttempt] = useState(0);
  const lastFocusedAttempt = useRef(0);
  const feedback = useRef<HTMLDivElement>(null);
  const recipientHeading = useId();
  // True from the moment the order is recorded until the page moves on to it.
  const [leaving, setLeaving] = useState(false);
  const resetDraft = useCallback(() => {
    setLeaving(false);
    scope.retire();
    quotingRef.current = false;
    setQuoting(false);
    setDraft(blankStoreOrderDraft<StoreProduct>());
    setShowPrefillNotice(false);
    setReview(null);
    setDeliveryChange(null);
    setShowErrors(false);
    setPicker(false);
    forgetKept();
    setRejectedGuestArea(undefined);
    setEligibility(new Map());
  }, [forgetKept, scope]);
  const denyAccess = useCallback(
    (error: unknown) => {
      resetDraft();
      reportQuoteError(error);
    },
    [reportQuoteError, resetDraft],
  );

  const creation = useStoreOrderCreation({
    onConfirmed(id) {
      resetDraft();
      toast(copy.confirmed);
      setLeaving(true);
      router.replace(`${listPath}/${id}`);
    },
    onRejected(draft, issue) {
      setDraft(draft);
      setShowErrors(true);
      if (isUnsupportedAreaRejection(issue)) refreshRejectedArea(draft);
      refreshRejectedChoices(issue);
    },
    onAccessDenied: resetDraft,
  });

  const intent = creation.intent;
  const recovery = creation.unresolved;
  const baseDraft = creation.draft ?? editableDraft;
  const busy = intent?.phase === "pending";
  const protectedError = quoteError && isProtectedDataError(quoteError);
  const locked = Boolean(intent || recovery || protectedError);
  const buyer = useStoreOrderBuyer(baseDraft.buyerType === "user" ? baseDraft.userId : null);
  const coins = useAdminUserCoins(baseDraft.buyerType === "user" ? baseDraft.userId : null, 1);
  const guestAddress = useAddressFields(
    baseDraft.guest,
    baseDraft.buyerType === "guest" && !locked,
  );
  const shippingAddress = baseDraft.buyerType === "user" ? buyer.address : baseDraft.guest;
  const provinceCode = shippingAddress?.province_code ?? "";
  const wardCode = shippingAddress?.ward_code ?? "";
  const shippingAreaKey = storeOrderFeeAreaKey(
    baseDraft.buyerType,
    baseDraft.userId,
    provinceCode,
    wardCode,
  );
  const hasManualFee = baseDraft.shippingFeeAreaKey === shippingAreaKey;
  const feeQuery = useQuery({
    queryKey: ["store-order-create", "shipping-fee", provinceCode, wardCode],
    enabled: Boolean(provinceCode && wardCode && !locked),
    gcTime: 0,
    queryFn: ({ signal }) => quoteShippingFee(provinceCode, wardCode, signal),
  });
  const suggestedFee = feeQuery.isSuccess ? feeQuery.data : undefined;
  const useStoredFee = Boolean(creation.draft) || hasManualFee;
  const draft = useMemo(
    () => (useStoredFee ? baseDraft : withSuggestedShippingFee(baseDraft, suggestedFee ?? "")),
    [baseDraft, suggestedFee, useStoredFee],
  );
  useEffect(() => {
    setReview((current) =>
      current && current.shippingAreaKey !== shippingAreaKey ? null : current,
    );
    // A chosen account's area is unknown until the account is read.
    if (buyer.unread) return;
    setDraft((current) =>
      current.shippingFeeAreaKey === undefined || current.shippingFeeAreaKey === shippingAreaKey
        ? current
        : withSuggestedShippingFee(current),
    );
  }, [buyer.unread, shippingAreaKey, editableDraft.shippingFeeAreaKey]);
  const currentDraft = useRef({ draft, locale, shippingAreaKey });
  useLayoutEffect(() => {
    currentDraft.current = { draft, locale, shippingAreaKey };
  }, [draft, locale, shippingAreaKey]);
  const today = useVietnamDay();
  // Dates and times are compared with the real clock; `today` only re-renders at midnight.
  const now = new Date();
  const preview = validateStoreOrderDraft(draft, locale, now);
  const deliveryMinimum = storeOrderDeliveryMinimum(draft, now);
  const submitLabel = c.createOrder;
  const activeReview =
    review && matchesReviewRequest(review, preview.input, shippingAreaKey) ? review : null;
  // Farms depend only on the Products and their quantities (today's batches).
  const farmOptionsKey = JSON.stringify(preview.farmOptionsInput);
  const [suggestionKey] = useDebouncedValue(farmOptionsKey, 400);
  const suggestionInput = useMemo(
    () =>
      suggestionKey === farmOptionsKey
        ? (JSON.parse(suggestionKey) as StoreOrderFarmOptionsInput | null)
        : null,
    [farmOptionsKey, suggestionKey],
  );
  const suggestionQueryKey = [...storeOrderFarmOptionsKey, today, suggestionKey] as const;
  const suggestionQuery = useQuery({
    queryKey: suggestionQueryKey,
    enabled: !locked && !activeReview,
    retry: false,
    gcTime: 0,
    queryFn: suggestionInput
      ? ({ signal }) => getAdminStoreOrderFarmOptions(suggestionInput, signal)
      : skipToken,
  });
  // A rejected source needs a fresh Farm list before review.
  const recheckingFarmOptions =
    suggestionQuery.fetchStatus !== "idle" &&
    queryClient.getQueryState(suggestionQueryKey)?.isInvalidated;
  const suggestionPending = Boolean(
    preview.farmOptionsInput &&
    (!suggestionInput || suggestionQuery.isPending || recheckingFarmOptions),
  );
  const suggestion =
    suggestionInput && suggestionQuery.isSuccess && !suggestionPending
      ? suggestionQuery.data
      : undefined;
  const suggestionIssue =
    suggestionInput && !locked && suggestionQuery.isError ? suggestionQuery.error : undefined;
  const pointsBuyer = storeOrderPointsBuyer(draft);
  useLayoutEffect(() => {
    const buyerId = suggestionInput?.buyer_user_id;
    if (!buyerId || !suggestion) return;
    setEligibility((current) => {
      const next = new Map(current);
      for (const row of suggestion.lines)
        next.set(`${buyerId}:${row.product_id}`, Boolean(row.quota_eligible));
      return next;
    });
  }, [suggestion, suggestionInput]);
  const points = new Map<string, StoreOrderLinePoints>();
  const covered = new Map<string, number>();
  if (pointsBuyer) {
    for (const { product } of draft.lines) {
      const row = suggestion?.lines.find((candidate) => candidate.product_id === product.id);
      points.set(product.id, {
        quota_eligible: eligibility.get(`${pointsBuyer}:${product.id}`),
        quota_quantity: row?.quota_quantity,
        quota_units: row?.quota_units,
      });
      if (row?.quota_quantity !== undefined) covered.set(product.id, row.quota_quantity);
    }
  }
  const amounts = validateStoreOrderDraft(draft, locale, now, covered);
  const farmSelectionBlocked =
    Boolean(preview.farmOptionsInput && !suggestion) ||
    draft.lines.some((line) => line.rejectedFarmId);
  useLayoutEffect(() => {
    if (isProtectedDataError(suggestionIssue)) denyAccess(suggestionIssue);
  }, [denyAccess, suggestionIssue]);
  useLayoutEffect(() => {
    if (!suggestionInput || !suggestion || locked) return;
    const quantities = new Map(
      suggestionInput.lines.map((line) => [line.product_id, line.quantity]),
    );
    setDraft((current) => {
      let changed = false;
      const lines = current.lines.map((line) => {
        if (current.status === "delivered") return line;
        const next = followStoreOrderFarmOptions(
          line,
          suggestion.lines.find((candidate) => candidate.product_id === line.product.id),
          quantities.get(line.product.id),
        );
        if (next !== line) changed = true;
        return next;
      });
      return changed ? { ...current, lines } : current;
    });
  }, [suggestion, suggestionInput, locked]);
  const guestAreaRejected =
    draft.buyerType === "guest" && rejectedGuestArea === guestAreaKey(draft.guest);
  const storageError = creation.storage.status === "blocked" ? creation.storage.issue : undefined;

  function refreshRejectedArea(rejectedDraft: OrderDraft) {
    if (rejectedDraft.buyerType === "guest") {
      setRejectedGuestArea(guestAreaKey(rejectedDraft.guest));
    }
    void guestAddress.query.refetch({ cancelRefetch: false });
  }

  function refreshRejectedChoices(error: unknown) {
    if (!(error instanceof Error) || isProtectedDataError(error)) return;
    if (error.message === "store_requote_required" && draft.useCoins) void coins.refetch();
    if (
      error.message === "store_stock_changed" ||
      error.message === "store_farm_invalid" ||
      error.message === "store_quota_unavailable" ||
      (error.message === "store_requote_required" &&
        ["stock_changed", "quota_changed", "confirmation_changed"].includes(
          apiErrorContext<{ reason?: string }>(error)?.reason ?? "",
        ))
    ) {
      void queryClient.invalidateQueries({ queryKey: storeOrderFarmOptionsKey });
    }
  }

  async function revalidateGuestArea(guest: StoreOrderGuest) {
    const options = supportedShippingAreasOptions(locale);
    if (
      !onlineManager.isOnline() ||
      queryClient.getQueryState(options.queryKey)?.fetchStatus === "paused"
    ) {
      reportQuoteError(new Error("network_error"));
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

  function matchesCurrentInput(request: OrderReviewRequest) {
    const latest = currentDraft.current;
    return matchesReviewRequest(
      request,
      validateStoreOrderDraft(latest.draft, latest.locale).input,
      latest.shippingAreaKey,
    );
  }

  function update(change: (previous: OrderDraft) => OrderDraft) {
    if (!creation.canEdit() || protectedError) return;
    scope.retire();
    quotingRef.current = false;
    setQuoting(false);
    setReview(null);
    rejection.keep(problem, draft);
    creation.clearIssue();
    setDraft(change);
  }

  /** The tick is no part of the order, so a review or an earlier answer stays as it is. */
  function setSaveGuestContact(saveGuestContact: boolean) {
    if (!creation.canEdit() || protectedError) return;
    setDraft((previous) => ({ ...previous, saveGuestContact }));
  }

  function changeStatus(status: StoreOrderInitialStatus) {
    if (!creation.canEdit() || protectedError || status === draft.status) return;
    update((previous) => changeStoreOrderStatus(previous, status));
  }

  function showQuoteError(error: unknown) {
    if (isProtectedDataError(error)) return denyAccess(error);
    reportQuoteError(error);
    setValidationAttempt((version) => version + 1);
    if (isUnsupportedAreaRejection(error)) refreshRejectedArea(draft);
    refreshRejectedChoices(error);
  }

  async function reviewOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creation.canSubmit() || quotingRef.current || protectedError || farmSelectionBlocked)
      return;
    setShowErrors(true);
    rejection.clear();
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
    const request = { input, shippingAreaKey };
    const read = scope.beginRead();
    quotingRef.current = true;
    setQuoting(true);
    try {
      if (input.guest) {
        const supported = await revalidateGuestArea(input.guest);
        if (!read.current() || !matchesCurrentInput(request) || !creation.canSubmit()) return;
        if (!supported) {
          setValidationAttempt((version) => version + 1);
          return;
        }
        if (guestAreaRejected) setRejectedGuestArea(undefined);
      }
      const quote = await quoteAdminStoreOrder(input, read.signal);
      if (read.current() && matchesCurrentInput(request)) {
        setReview({
          ...request,
          quote,
          addressChanged: quoteChangedAddress(buyer.address, quote.shipping_address),
        });
      }
    } catch (error) {
      if (read.current()) showQuoteError(error);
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
    if (guestAreaRejected || !matchesCurrentInput(activeReview)) {
      discardReview();
      return;
    }
    const read = scope.beginRead();
    quotingRef.current = true;
    setQuoting(true);
    try {
      if (input.guest) {
        const supported = await revalidateGuestArea(input.guest);
        if (!read.current()) return;
        if (!supported || !matchesCurrentInput(activeReview) || !creation.canSubmit()) {
          discardReview();
          return;
        }
      }
      // A guest address is entered in this draft. A registered user's saved address may change elsewhere.
      if (!hasManualFee || !input.guest) {
        const latest = await quoteAdminStoreOrder(input, read.signal);
        if (!read.current() || !matchesCurrentInput(activeReview) || !creation.canSubmit()) return;
        const addressChanged =
          quoteChangedAddress(shippingAddress, latest.shipping_address) ||
          quoteChangedAddress(quote.shipping_address, latest.shipping_address);
        const feeChanged =
          !hasManualFee && latest.suggested_shipping_fee_vnd !== quote.shipping_fee_vnd;
        if (addressChanged || feeChanged) {
          setReview(null);
          setDeliveryChange({
            kind: addressChanged ? "address" : "fee",
            area: latest.shipping_address,
          });
          return;
        }
      }
      setReview(null);
      // The original confirmation still protects all the other details the Admin reviewed.
      void creation.create(
        {
          ...input,
          confirmation: quote.confirmation,
          idempotency_key: crypto.randomUUID(),
          ...(input.guest && draft.saveGuestContact && { save_guest_contact: true as const }),
        },
        draft,
      );
    } catch (error) {
      if (read.current()) {
        setReview(null);
        showQuoteError(error);
      }
    } finally {
      if (read.current()) {
        quotingRef.current = false;
        setQuoting(false);
      }
    }
  }

  async function reloadDeliveryDetails() {
    if (!deliveryChange || quotingRef.current) return;
    const { area } = deliveryChange;
    const current = scope.capture();
    quotingRef.current = true;
    setQuoting(true);
    setDeliveryChange(null);
    await Promise.allSettled([
      draft.buyerType === "user" ? buyer.refetch() : undefined,
      !hasManualFee && area.province_code === provinceCode && area.ward_code === wardCode
        ? feeQuery.refetch()
        : undefined,
    ]);
    // A different ward gets a fresh fee when the saved address query updates the selected area.
    if (current()) {
      quotingRef.current = false;
      setQuoting(false);
    }
  }

  const {
    issue,
    problem,
    issueCode,
    refused: validationError,
  } = currentRejection(creation.issue, rejection, draft);
  function readOrderErrors(error: ClientApiError | undefined, source: OrderDraft | undefined) {
    return storeOrderCreateErrors(
      error,
      source?.lines.map(({ product }) => product) ?? [],
      copy.guestInvalid,
      (mode) => (mode === "weight" ? commerceWeightCopy(locale).quantityError : copy.quantityError),
      copy.moneyError,
      copy.productUnavailable,
      copy.stockChanged,
      copy.farmInvalid,
    );
  }
  const backendErrors = keepUnchangedOrderErrors(
    readOrderErrors(validationError?.error, validationError?.draft),
    validationError?.draft,
    draft,
  );
  const suggestionLineErrors = suggestionIssue ? readOrderErrors(suggestionIssue, draft).lines : {};
  const businessErrors: Record<string, string> = {
    // A refused code reads as it does in the coupon screens.
    ...t.csaCoupons.errors,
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
    store_order_amount_out_of_range: copy.totalError,
    store_duplicate_product: copy.productsRequired,
  };
  const suggestionError =
    suggestionIssue && Object.keys(suggestionLineErrors).length === 0
      ? (businessErrors[suggestionIssue.message] ?? requestErrorMessage(suggestionIssue, t))
      : undefined;
  const fieldErrors = splitOrderFieldErrors({
    refused: backendErrors,
    mistakes: preview.errors,
    showMistakes: showErrors,
    suggestionLines: suggestionLineErrors,
    areaRejected: guestAreaRejected && Boolean(guestAddress.ward),
    buyerRefused: issueCode === "store_buyer_not_found" || issueCode === "store_buyer_ineligible",
    copy: {
      guestRequired: copy.guestRequired,
      guestInvalid: copy.guestInvalid,
      phoneRequired: t.phoneInput.required,
      buyerRequired: copy.buyerRequired,
      shippingAreaUnsupported: t.csaCustomers.shippingAreaUnsupported,
      date: copy.dateInvalid.replace("{date}", formatAdminDate(deliveryMinimum)),
      placedAt: copy.placedAtInvalid,
      deliveredAt: copy.deliveredAtInvalid,
      adminNote: copy.adminNoteInvalid,
      customerNote: copy.customerNoteInvalid,
      coupon:
        businessErrors[validationError?.error.message ?? ""] ?? t.csaCoupons.errors.coupon_invalid,
      products: copy.productsRequired,
    },
  });
  const fieldLabels = {
    initial_status: copy.startingStatus,
    placed_at: copy.placedAt,
    delivered_at: copy.deliveredAt,
    admin_note: copy.adminNote,
    customer_note: c.customerNote,
    coupon_code: copy.couponField,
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
  };
  const refusedMessages = fieldErrors.messages;
  const businessWarning = issue != null ? businessErrors[issueCode] : undefined;
  const warning =
    businessWarning ??
    (refusedMessages.length > 0 ? (
      <Stack gap={2}>
        {refusedMessages.map((message) => (
          <Text key={message} size="sm">
            {message}
          </Text>
        ))}
      </Stack>
    ) : issue != null ? (
      requestErrorMessage(issue, t, fieldLabels)
    ) : null);
  const feedbackStage =
    intent?.phase ??
    (recovery ? "unknown" : issue != null || refusedMessages.length ? issueCode || "failed" : "");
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
    // Core's refusal is told in the warning, so that is where the Admin lands first.
    (issue != null ? feedback.current : (firstInvalid ?? feedback.current))?.focus();
  }, [feedbackStage, intent, issue, protectedError, recovery, validationAttempt]);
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
      {showPrefillNotice && !locked && prefillNotice}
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
      ) : leaving ? (
        // The page is moving on to the new order; show the shared loading state meanwhile.
        <AdminRouteLoading />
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
                  if (!(await creation.startAnother())) return;
                  resetDraft();
                  if (initialDraft) router.replace(routePath);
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
                {!intent && warning && (
                  <Alert color="warning" role="alert">
                    {warning}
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
                    onUserChange={(userId) =>
                      update((previous) => changeStoreOrderBuyer(previous, { userId }))
                    }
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
                      update((previous) => changeStoreOrderBuyer(previous, { buyerType }))
                    }
                    saveGuest={draft.saveGuestContact}
                    onSaveGuestChange={setSaveGuestContact}
                    publicOrigin={publicOrigin}
                    onAccount={(userId) =>
                      update((previous) => giveStoreOrderAccount(previous, userId))
                    }
                    lookup={buyer}
                    disabled={locked}
                    errors={fieldErrors.buyer}
                  />
                </Stack>
              </Paper>
              <div className={styles.products}>
                <StoreOrderCreateOrderFields
                  draft={draft}
                  disabled={locked}
                  today={today}
                  deliveryMinimum={deliveryMinimum}
                  errors={{
                    status: fieldErrors.status,
                    placedAt: fieldErrors.placedAt,
                    deliveredAt: fieldErrors.deliveredAt,
                    deliveryDate: fieldErrors.deliveryDate,
                    note: fieldErrors.adminNote,
                    customerNote: fieldErrors.customerNote,
                  }}
                  onStatusChange={changeStatus}
                  onChange={(change) => update((previous) => ({ ...previous, ...change }))}
                />
                <StoreOrderCreateProducts
                  status={draft.status}
                  lines={draft.lines}
                  preview={amounts}
                  suggestion={suggestion}
                  points={points}
                  suggestionPending={suggestionPending}
                  suggestionFeedback={
                    suggestionError && (
                      <RecoveryAlert
                        message={suggestionError}
                        retryLabel={t.common.retry}
                        loading={suggestionQuery.isFetching}
                        onRetry={() => void suggestionQuery.refetch({ cancelRefetch: false })}
                      />
                    )
                  }
                  showErrors={showErrors}
                  lineErrors={fieldErrors.lines}
                  productsError={fieldErrors.products}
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
                  onStockReceived={() =>
                    readStoreOrderFarmsAgain(queryClient, storeOrderFarmOptionsKey)
                  }
                />
              </div>
              <Stack gap="sm">
                <StoreOrderCreatePricing
                  status={draft.status}
                  rawShipping={draft.shippingFee}
                  shippingRejected={draft.shippingFeeRejected}
                  shippingError={fieldErrors.shipping}
                  disabled={locked}
                  showErrors={showErrors}
                  preview={amounts}
                  quote={activeReview?.quote}
                  couponCode={draft.couponCode}
                  couponInvalid={fieldErrors.coupon}
                  onCouponChange={
                    storeOrderTakesCoupon(draft)
                      ? (couponCode) => update((previous) => ({ ...previous, couponCode }))
                      : undefined
                  }
                  coinBalance={coins.data?.meta.balance}
                  useCoins={draft.useCoins}
                  onUseCoinsChange={(useCoins) => update((previous) => ({ ...previous, useCoins }))}
                  onShippingChange={(shippingFee, shippingFeeRejected = false) =>
                    update((previous) => ({
                      ...previous,
                      shippingFee,
                      shippingFeeRejected,
                      shippingFeeAreaKey: shippingAreaKey,
                    }))
                  }
                />
                {feeQuery.error && !locked && !hasManualFee && (
                  <RecoveryAlert
                    message={copy.shippingFeeLoadError}
                    retryLabel={t.common.retry}
                    loading={feeQuery.isFetching}
                    onRetry={() => void feeQuery.refetch()}
                  />
                )}
                {coins.error && !locked && (
                  <RecoveryAlert
                    message={copy.coinsLoadError}
                    retryLabel={t.common.retry}
                    loading={coins.isFetching}
                    onRetry={() => void coins.refetch()}
                  />
                )}
              </Stack>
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
                  farmSelectionBlocked ||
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
                ...added.map((product) =>
                  newStoreOrderProductLine(product, previous.status, locale),
                ),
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
      {deliveryChange && !locked && (
        <ConfirmationDialog
          title={
            deliveryChange.kind === "address"
              ? copy.deliveryAddressChanged
              : copy.deliveryFeeChanged
          }
          cancelLabel={t.common.close}
          busy={false}
          returnFocusRef={submit}
          fallbackFocusRef={feedback}
          onCancel={() => void reloadDeliveryDetails()}
        >
          <Text size="sm">{copy.reloadDeliveryDetails}</Text>
        </ConfirmationDialog>
      )}
    </Stack>
  );
}
