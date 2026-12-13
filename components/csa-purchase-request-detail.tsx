"use client";

import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import {
  Alert,
  Anchor,
  Box,
  Button,
  Divider,
  Group,
  Input,
  Paper,
  Stack,
  Text,
  Textarea,
  VisuallyHidden,
} from "@mantine/core";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { AdminDateInput } from "@/components/admin-date-input";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminMoneyInput } from "@/components/admin-money-input";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import {
  useAdminRecordScope,
  useIsAdminQueryScopeCurrent,
} from "@/components/admin-query-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { CSAPurchaseStatusBadge } from "@/components/csa-purchase-request-list";
import { DataState, Status } from "@/components/nfv-controls";
import { RecordDetailField } from "@/components/record-detail-fields";
import { RecoveryAlert } from "@/components/recovery-alert";
import { useToast } from "@/components/toast-provider";
import {
  adminDateInputToIso,
  adminTodayIso,
  formatAdminDate,
  formatAdminDateTime,
  isoDateToAdminInput,
} from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { useAdminMutationIntent } from "@/lib/admin-mutation-intent";
import { refreshAdminMembershipOwner } from "@/lib/admin-users-query";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { api } from "@/lib/client-api";
import { requireResponseEntity } from "@/lib/api-response";
import {
  invalidApiResponse,
  isProtectedDataError,
  isUncertainMutationError,
  requestErrorMessage,
  type ClientApiError,
} from "@/lib/client-error";
import { requireMembershipOwner } from "@/lib/csa-customers-query";
import { formatMembershipDuration, formatMembershipMoney } from "@/lib/membership-format";
import { formatVietnamPhone } from "@/lib/phone-number";
import type { AdminMembership, CSAPurchasePayment, CSAPurchaseRequest } from "@/lib/types";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";
import styles from "./csa-purchase-request-detail.module.css";

type ApprovalRequest = {
  purchaserId: string;
  startDate: string;
  replayDateRejected?: true;
  approvalRecorded?: true;
};

// Keep only the evidence needed to recognize a Dashboard change on readback.
type PurchaseChange = "reject" | { paymentId: string } | "other";

type Action = "approve" | "reject" | "mark-refunded";
const sectionTitle = { c: "var(--heading)", size: "md", fw: 600 } as const;

function requireApprovedMembershipId(item: CSAPurchaseRequest, purchaserId: string) {
  const id = item.membership_id;
  if (
    item.status !== "approved" ||
    item.user?.id !== purchaserId ||
    !id ||
    !UUID_PATH_SEGMENT.test(id)
  ) {
    throw invalidApiResponse();
  }
  return id;
}

async function readApprovedStartDate(
  id: string,
  purchaserId: string,
  locale: AdminLocale,
  signal?: AbortSignal,
) {
  const membership = requireMembershipOwner(
    requireResponseEntity(
      await api<AdminMembership>(`admin/memberships/${id}?locale=${locale}`, { signal }),
      id,
    ),
    purchaserId,
  );
  if (typeof membership.start_date !== "string" || !isoDateToAdminInput(membership.start_date)) {
    throw invalidApiResponse();
  }
  return membership.start_date;
}

export function CSAPurchaseRequestDetail({
  requestId,
  backHref = "/csa-purchase-requests",
}: {
  requestId: string;
  backHref?: string;
}) {
  return <PurchaseRequestRecord key={requestId} requestId={requestId} backHref={backHref} />;
}

function PurchaseRequestRecord({ requestId, backHref }: { requestId: string; backHref: string }) {
  const { locale, t } = useAdminI18n();
  const scope = useAdminRecordScope(requestId);
  const isSessionCurrent = useIsAdminQueryScopeCurrent();
  const { intent: approval, controls: approvalControls } = useAdminMutationIntent<ApprovalRequest>(
    "csa-purchase-approval",
    requestId.toLowerCase(),
  );
  const { intent: write, controls: writeControls } = useAdminMutationIntent<PurchaseChange>(
    "csa-purchase-write",
    requestId.toLowerCase(),
  );
  const client = useQueryClient();
  const search = useSearchParams()?.toString();
  const copy = t.csaPurchases;
  const toast = useToast();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const scheduleHeadingRef = useRef<HTMLHeadingElement>(null);
  const savingRef = useRef(false);
  const activeRead = useRef<AbortSignal | null>(null);
  const [item, setItem] = useState<CSAPurchaseRequest | null>(null);
  const recordTitle = item?.request_code || copy.detailTitle;
  const breadcrumbs = useMemo(
    () => [{ label: t.common.csaPurchaseRequests, href: backHref }, { label: recordTitle }],
    [backHref, recordTitle, t.common.csaPurchaseRequests],
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [startDateInput, setStartDateInput] = useState(() => isoDateToAdminInput(adminTodayIso()));
  const [rejectionReason, setRejectionReason] = useState("");
  const [refundNote, setRefundNote] = useState("");
  const [refundFeedback, setRefundFeedback] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [actionError, setActionError] = useState("");
  const [approvalFeedback, setApprovalFeedback] = useState("");
  const [writeDiffers, setWriteDiffers] = useState(false);
  const [verifiedReplay, setVerifiedReplay] = useState<ApprovalRequest | null>(null);
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [saving, setSaving] = useState(false);
  const paymentSavingRef = useRef(false);
  const [paymentAction, setPaymentAction] = useState<{
    sequence: number;
    kind: "confirm" | "reject";
  } | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentAmountRejected, setPaymentAmountRejected] = useState(false);
  const [paymentNote, setPaymentNote] = useState("");
  const [paymentReason, setPaymentReason] = useState("");
  const [paymentFieldError, setPaymentFieldError] = useState("");
  const [paymentActionError, setPaymentActionError] = useState("");
  const [paymentFeedback, setPaymentFeedback] = useState("");
  const [paymentSaving, setPaymentSaving] = useState(false);
  const installmentCopy = copy.installments;
  const selectedPayment = item?.payments?.find(
    (payment) => payment.installment_sequence === paymentAction?.sequence,
  );
  const amountReceived = paymentAmount.trim();
  const reason = paymentReason.trim();
  const paymentValidation =
    paymentAction?.kind === "confirm"
      ? paymentAmountRejected
        ? t.common.numericInput.editRejected
        : !/^[1-9]\d*$/u.test(amountReceived)
          ? installmentCopy.amountRequired
          : amountReceived !== selectedPayment?.amount_due
            ? installmentCopy.amountMismatch
            : ""
      : paymentAction?.kind === "reject" && !reason
        ? installmentCopy.reasonRequired
        : "";
  const { provinceName, wardName } = useAdministrativeUnitNames(
    item?.province_code ?? null,
    item?.ward_code ?? null,
    locale,
  );
  const unresolved = approval?.phase === "unknown" ? approval.payload : null;
  const replayReady = unresolved !== null && unresolved === verifiedReplay;
  const startDate = unresolved?.startDate ?? adminDateInputToIso(startDateInput) ?? "";
  const startDateInvalid = startDateInput.length === 10 && !startDate;
  const startDateBeforeToday = Boolean(startDate && startDate < adminTodayIso());
  const clientStartDateError = startDateInvalid
    ? t.memberships.invalidStartDate
    : startDateBeforeToday
      ? t.csaPurchases.startDateError
      : "";
  const displayedStartDateError = fieldError || clientStartDateError;
  const unverifiedApproval = item?.status === "approved" && unresolved !== null;
  const recordReadBlocked = loading || Boolean(loadError) || unverifiedApproval || Boolean(write);

  const retire = useCallback(
    (caught: unknown) => {
      if (!isProtectedDataError(caught) && (caught as ClientApiError | null)?.status !== 404)
        return false;
      scope.retire();
      setItem(null);
      setAction(null);
      setApprovalFeedback("");
      setWriteDiffers(false);
      setCheckingApproval(false);
      setVerifiedReplay(null);
      setPaymentAction(null);
      setPaymentAmount("");
      setPaymentNote("");
      setPaymentReason("");
      savingRef.current = false;
      paymentSavingRef.current = false;
      setSaving(false);
      setPaymentSaving(false);
      setLoading(false);
      setLoadError(requestErrorMessage(caught, t));
      return true;
    },
    [scope, t],
  );

  const load = useCallback(
    async (onReadError?: (message: string) => void) => {
      const { signal, current } = scope.beginRead();
      activeRead.current = signal;
      const pendingWrite = writeControls.read();
      const changed = captureDashboardChange();
      setLoading(true);
      let checkingMembership = false;
      try {
        const latest = requireResponseEntity(
          await api<CSAPurchaseRequest>(`admin/csa-purchase-requests/${requestId}`, { signal }),
          requestId,
        );
        if (!current()) return;
        const pending = approvalControls.read();
        if (pending?.phase === "unknown") {
          const purchaserId = pending.payload.purchaserId;
          const approved = latest.status === "approved";
          let actualStartDate: string | undefined;
          if (approved) {
            checkingMembership = true;
            actualStartDate = await readApprovedStartDate(
              requireApprovedMembershipId(latest, purchaserId),
              purchaserId,
              locale,
              signal,
            );
            if (!current() || approvalControls.read() !== pending) return;
          }
          if (
            approved ||
            (latest.user?.id === purchaserId &&
              (latest.status === "expired" || latest.status === "rejected"))
          ) {
            if (approvalControls.settle(pending, null) && !pending.payload.approvalRecorded)
              changed();
            setVerifiedReplay(null);
            setActionError("");
            setAction(null);
            if (actualStartDate) {
              if (actualStartDate !== pending.payload.startDate) {
                setApprovalFeedback(
                  copy.approvalStartDateMismatch.replace(
                    "{date}",
                    formatAdminDate(actualStartDate),
                  ),
                );
              }
              void refreshAdminMembershipOwner(client, purchaserId);
            }
          }
        }
        setItem(latest);
        if (pendingWrite?.phase === "unknown" && writeControls.settle(pendingWrite, null)) {
          const expected = pendingWrite.payload;
          if (
            expected === "reject"
              ? latest.status === "rejected"
              : expected !== "other" &&
                latest.status === "approved" &&
                Array.isArray(latest.payments) &&
                latest.payments.some(
                  (payment) => payment?.id === expected.paymentId && payment.status === "confirmed",
                )
          )
            changed();
        }
        setLoadError("");
        return latest;
      } catch (caught) {
        const membershipNotFound =
          checkingMembership && (caught as ClientApiError | null)?.status === 404;
        if (current() && (membershipNotFound || !retire(caught))) {
          const error = requestErrorMessage(caught, t);
          const message = checkingMembership ? `${copy.approvalReadFailed} ${error}` : error;
          setLoadError(message);
          onReadError?.(error);
        }
      } finally {
        if (activeRead.current === signal) activeRead.current = null;
        if (current()) setLoading(false);
      }
    },
    [approvalControls, client, copy, locale, requestId, retire, scope, t, writeControls],
  );

  useEffect(() => {
    if (!savingRef.current && !paymentSavingRef.current) void load();
  }, [load]);

  function openAction(next: Action) {
    if (
      activeRead.current ||
      recordReadBlocked ||
      writeControls.read() ||
      savingRef.current ||
      paymentSavingRef.current
    )
      return;
    setAction(next);
    setFieldError("");
    setActionError(
      next === "approve" && unresolved
        ? unresolved.replayDateRejected
          ? copy.approvalDateRejected
          : copy.approvalUnconfirmed
        : "",
    );
    setRejectionReason("");
    setRefundNote("");
    setRefundFeedback("");
  }

  function closeAction() {
    if (saving) return;
    setAction(null);
    setActionError("");
    setFieldError("");
  }

  async function postPurchaseChange(
    endpoint: string,
    payload: Record<string, string>,
    change: PurchaseChange,
    matches: (saved: CSAPurchaseRequest) => boolean,
  ) {
    const current = scope.capture();
    const attempt = writeControls.begin(change);
    if (!attempt) return;
    setWriteDiffers(false);
    try {
      const saved = requireResponseEntity(
        await api<CSAPurchaseRequest>(`admin/csa-purchase-requests/${requestId}/${endpoint}`, {
          method: "POST",
          body: JSON.stringify(payload),
        }),
        requestId,
      );
      if (!isSessionCurrent()) return;
      if (!current()) {
        writeControls.settle(attempt, { phase: "unknown", payload: "other" });
        return;
      }
      const matchesSubmission = matches(saved);
      if (!writeControls.settle(attempt, null)) return;
      setItem(saved);
      setWriteDiffers(!matchesSubmission);
      return matchesSubmission;
    } catch (error) {
      const uncertain = isUncertainMutationError(error);
      if (isSessionCurrent()) {
        writeControls.settle(attempt, uncertain ? { phase: "unknown", payload: change } : null);
      }
      if (!uncertain) throw error;
      if (current()) {
        setAction(null);
        setPaymentAction(null);
      }
    }
  }

  async function checkApproval() {
    const pending = approvalControls.read();
    const current = scope.capture();
    if (pending?.phase !== "unknown" || !current() || checkingApproval || activeRead.current)
      return;
    setCheckingApproval(true);
    setVerifiedReplay(null);
    setActionError(
      pending.payload.replayDateRejected ? copy.approvalDateRejected : copy.approvalUnconfirmed,
    );
    try {
      const latest = await load((message) =>
        setActionError(`${copy.approvalReadFailed} ${message}`),
      );
      if (
        !current() ||
        !latest ||
        latest.user?.id !== pending.payload.purchaserId ||
        approvalControls.read() !== pending
      )
        return;
      if (
        latest.status === "payment_confirmed" &&
        !pending.payload.replayDateRejected &&
        !pending.payload.approvalRecorded
      ) {
        // An early read can still show the pre-commit state. Keep the original request for replay.
        setVerifiedReplay(pending.payload);
        setActionError(copy.replayOriginalApproval);
      }
    } finally {
      if (current()) setCheckingApproval(false);
    }
  }

  async function confirmAction() {
    const current = scope.capture();
    if (
      !current() ||
      !item ||
      !action ||
      activeRead.current ||
      recordReadBlocked ||
      writeControls.read() ||
      savingRef.current ||
      paymentSavingRef.current
    )
      return;
    if (
      action === "mark-refunded" &&
      (item.status !== "rejected" || item.refund_status !== "pending")
    )
      return;
    const outstanding = approvalControls.read();
    if (action === "reject" && outstanding) return;
    let attempt: ReturnType<typeof approvalControls.begin> = null;
    if (action === "approve") {
      if (
        item.status !== "payment_confirmed" ||
        !item.user ||
        !UUID_PATH_SEGMENT.test(item.user.id)
      )
        return;
      if (outstanding) {
        if (
          outstanding.phase !== "unknown" ||
          outstanding.payload.replayDateRejected ||
          outstanding.payload.approvalRecorded ||
          outstanding.payload !== verifiedReplay ||
          outstanding.payload.purchaserId !== item.user.id
        )
          return;
        attempt = approvalControls.begin();
      } else {
        if (!startDateInput) {
          setFieldError(copy.startDateRequired);
          return;
        }
        if (!startDate || startDateBeforeToday) {
          setFieldError(clientStartDateError || t.memberships.invalidStartDate);
          return;
        }
        attempt = approvalControls.begin({ purchaserId: item.user.id, startDate });
      }
      if (!attempt) return;
    }
    if (action === "reject" && !rejectionReason.trim()) {
      setFieldError(t.csaPurchases.rejectReasonRequired);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFieldError("");
    setActionError("");
    let checkingMembership = false;
    try {
      if (action !== "approve") {
        const rejecting = action === "reject";
        const note = (rejecting ? rejectionReason : refundNote).trim();
        const matched = await postPurchaseChange(
          action,
          rejecting ? { rejection_reason: note } : { refund_note: note },
          rejecting ? "reject" : "other",
          (saved) =>
            saved.status === "rejected" &&
            (rejecting
              ? saved.rejection_reason === note
              : saved.refund_status === "completed" && (saved.refund_note ?? "") === note),
        );
        if (matched === undefined || !current()) return;
        setAction(null);
        if (matched) toast(rejecting ? copy.rejectSuccess : copy.markRefundedSuccess);
        return;
      }
      if (!attempt) return;
      const saved = await api<CSAPurchaseRequest>(
        `admin/csa-purchase-requests/${item.id}/${action}`,
        { method: "POST", body: JSON.stringify({ start_date: attempt.payload.startDate }) },
      );
      requireResponseEntity(saved, requestId);
      const purchaserId = attempt.payload.purchaserId;
      const membershipId = requireApprovedMembershipId(saved, purchaserId);
      checkingMembership = true;
      const actualStartDate = current()
        ? await readApprovedStartDate(membershipId, purchaserId, locale)
        : undefined;
      const outcome = current()
        ? null
        : {
            phase: "unknown" as const,
            payload: { ...attempt.payload, approvalRecorded: true as const },
          };
      if (!isSessionCurrent() || !approvalControls.settle(attempt, outcome)) return;
      void refreshAdminMembershipOwner(client, purchaserId);
      if (!current()) return;
      setItem(saved);
      setAction(null);
      setRefundFeedback("");
      if (actualStartDate !== attempt.payload.startDate) {
        setApprovalFeedback(
          copy.approvalStartDateMismatch.replace("{date}", formatAdminDate(actualStartDate)),
        );
        return;
      }
      toast(copy.approveSuccess);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "";
      const contractError =
        code === "csa_contract_pdf_snapshot_incomplete" ||
        code === "csa_contract_pdf_error" ||
        code === "csa_contract_pdf_storage_error";
      const uncertain = Boolean(
        attempt && (checkingMembership || (isUncertainMutationError(caught) && !contractError)),
      );
      const replay = attempt !== null && outstanding?.phase === "unknown";
      const replayDateRejected =
        replay &&
        (code === "membership_overlap" || code === "csa_purchase_start_date_before_next_available");
      const keepIntent = uncertain || replay;
      if (attempt && isSessionCurrent()) {
        approvalControls.settle(
          attempt,
          keepIntent
            ? {
                phase: "unknown",
                payload: checkingMembership
                  ? { ...attempt.payload, approvalRecorded: true }
                  : replayDateRejected
                    ? { ...attempt.payload, replayDateRejected: true }
                    : attempt.payload,
              }
            : null,
        );
      }
      if (!current()) return;
      if (attempt) setVerifiedReplay(null);
      if (checkingMembership) {
        if (isProtectedDataError(caught) && retire(caught)) return;
        setActionError(`${copy.approvalReadFailed} ${requestErrorMessage(caught, t)}`);
        return;
      }
      if (action === "approve" && code === "account_inactive") {
        setActionError(t.memberships.userUnavailable);
        return;
      }
      if (retire(caught)) return;
      if (action === "mark-refunded") {
        if (
          code === "csa_purchase_refund_state_conflict" ||
          code === "csa_purchase_request_expired"
        ) {
          setAction(null);
          setRefundFeedback(t.csaPurchases.markRefundedError);
          await load();
        } else {
          setActionError(t.csaPurchases.markRefundedError);
        }
      } else if (replayDateRejected) {
        setActionError(copy.approvalDateRejected);
      } else if (code === "membership_overlap") {
        setFieldError(t.csaPurchases.overlapError);
      } else if (code === "csa_purchase_start_date_before_next_available") {
        setFieldError(t.csaPurchases.startDateError);
      } else if (code === "csa_purchase_request_state_conflict") {
        setActionError(t.csaPurchases.stateConflict);
        if (replay) await checkApproval();
        else await load();
      } else if (code === "csa_purchase_request_expired") {
        setAction(null);
        toast(t.csaPurchases.expiredConflict);
        if (replay) await checkApproval();
        else await load();
      } else if (code === "membership_user_unavailable") {
        setActionError(t.memberships.userUnavailable);
      } else if (
        code === "membership_shipping_address_unavailable" ||
        code === "csa_purchase_auth_account_incomplete"
      ) {
        setActionError(t.memberships.addressRequired);
      } else if (code === "package_unavailable") {
        setActionError(t.memberships.packageUnavailable);
      } else if (code === "price_option_unavailable") {
        setActionError(t.memberships.inactivePriceConflict);
      } else if (uncertain || (replay && contractError)) {
        setActionError(copy.approvalUnconfirmed);
        await checkApproval();
      } else if (contractError) {
        setActionError(
          code === "csa_contract_pdf_snapshot_incomplete"
            ? copy.contractSnapshotError
            : copy.contractPdfError,
        );
      } else {
        setActionError(requestErrorMessage(caught, t));
      }
    } finally {
      if (current()) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  function openPaymentAction(payment: CSAPurchasePayment, kind: "confirm" | "reject") {
    if (
      activeRead.current ||
      recordReadBlocked ||
      writeControls.read() ||
      savingRef.current ||
      paymentSavingRef.current ||
      item?.status !== "approved" ||
      payment.status !== "reported"
    )
      return;
    setPaymentAction({ sequence: payment.installment_sequence, kind });
    setPaymentAmount("");
    setPaymentAmountRejected(false);
    setPaymentNote("");
    setPaymentReason("");
    setPaymentFieldError("");
    setPaymentActionError("");
    setPaymentFeedback("");
  }

  async function submitPaymentAction() {
    const current = scope.capture();
    if (
      !current() ||
      !item ||
      !paymentAction ||
      activeRead.current ||
      recordReadBlocked ||
      writeControls.read() ||
      savingRef.current ||
      paymentSavingRef.current
    )
      return;
    if (item.status !== "approved" || selectedPayment?.status !== "reported") return;
    const labels = installmentCopy;
    if (paymentValidation) {
      setPaymentFieldError(paymentValidation);
      return;
    }
    paymentSavingRef.current = true;
    setPaymentSaving(true);
    setPaymentFieldError("");
    setPaymentActionError("");
    try {
      const note = paymentNote.trim();
      const payload: Record<string, string> =
        paymentAction.kind === "confirm"
          ? { amount_paid: amountReceived, note }
          : { rejection_reason: reason };
      const matched = await postPurchaseChange(
        `payments/${paymentAction.sequence}/${paymentAction.kind}`,
        payload,
        paymentAction.kind === "confirm" ? { paymentId: selectedPayment.id } : "other",
        (saved) => {
          const payment = saved.payments?.find(
            (entry) =>
              entry.id === selectedPayment.id &&
              entry.installment_sequence === paymentAction.sequence,
          );
          return (
            saved.status === "approved" &&
            (paymentAction.kind === "confirm"
              ? payment?.status === "confirmed" &&
                payment.amount_paid === amountReceived &&
                (payment.note ?? "") === note
              : payment?.status === "rejected" && payment.rejection_reason === reason)
          );
        },
      );
      if (matched === undefined || !current()) return;
      setPaymentAction(null);
      if (matched)
        toast(paymentAction.kind === "confirm" ? labels.confirmSuccess : labels.rejectSuccess);
    } catch (caught) {
      if (!current() || retire(caught)) return;
      const code = caught instanceof Error ? caught.message : "";
      if (code === "csa_payment_state_conflict" || code === "csa_payment_unavailable") {
        setPaymentAction(null);
        setPaymentFeedback(labels.stateConflict);
        await load();
      } else if (code === "csa_payment_amount_mismatch") {
        setPaymentFieldError(labels.amountMismatch);
      } else {
        setPaymentActionError(labels.actionError);
      }
    } finally {
      if (current()) {
        paymentSavingRef.current = false;
        setPaymentSaving(false);
      }
    }
  }

  const heading = (
    <>
      <AdminBreadcrumbForRoute
        pathname={`/csa-purchase-requests/${encodeURIComponent(requestId)}`}
        search={search}
        items={breadcrumbs}
      />
      <VisuallyHidden component="h1" ref={headingRef} tabIndex={-1}>
        {recordTitle}
      </VisuallyHidden>
    </>
  );

  if (!item) {
    return (
      <>
        {heading}
        {loadError ? (
          <RecoveryAlert
            message={loadError}
            retryLabel={t.common.retry}
            loading={loading}
            onRetry={() => void load()}
          />
        ) : (
          <Paper withBorder p="md">
            <DataState kind="loading" title={copy.loadingDetail} compact />
          </Paper>
        )}
      </>
    );
  }

  const purchaserId = item.user?.id;
  const hasPurchaser = UUID_PATH_SEGMENT.test(purchaserId ?? "");
  const purchaserName = (hasPurchaser && item.user?.name.trim()) || item.name;
  const canApprove = item.status === "payment_confirmed" && hasPurchaser;
  const needsTransferReview = item.status === "pending" || item.status === "payment_confirmed";
  const canReject = !approval && needsTransferReview;
  const canMarkRefunded = item.status === "rejected" && item.refund_status === "pending";
  const canProcessInstallments = item.status === "approved";
  const purchaserAddress = [item.address, wardName, provinceName].filter(Boolean).join(", ");
  const paymentSummary = item.payment_summary;
  const paymentMethod =
    item.payment_plan?.payment_type === "installment"
      ? installmentCopy.installment.replace("{count}", String(item.payment_plan.installment_count))
      : installmentCopy.full;
  const orderedPayments = [...(item.payments ?? [])].sort((left, right) => {
    if (canProcessInstallments && (left.status === "reported") !== (right.status === "reported")) {
      return left.status === "reported" ? -1 : 1;
    }
    return left.installment_sequence - right.installment_sequence;
  });
  const singlePayment = orderedPayments.length === 1;
  const hasPaymentSchedule =
    orderedPayments.length > 0 || Boolean(paymentSummary || paymentFeedback);
  const initialAmount =
    item.initial_payment_amount !== undefined
      ? item.initial_payment_amount
      : item.payment_plan
        ? item.payment_plan.initial_payment_amount
        : item.amount;
  const totalAmount = new Intl.NumberFormat(locale === "vi" ? "vi-VN" : "en-US", {
    style: "currency",
    currency: item.currency,
    maximumFractionDigits: 0,
  }).format(Number(item.amount));

  const paymentSchedule = (
    <Stack component="section" gap="sm">
      <Text component="h2" ref={scheduleHeadingRef} tabIndex={-1} {...sectionTitle}>
        {installmentCopy.payments}
      </Text>
      {paymentFeedback && (
        <Alert color="red" role="alert">
          {paymentFeedback}
        </Alert>
      )}
      {orderedPayments.length > 0 ? (
        <Stack
          component="ul"
          role="list"
          aria-label={installmentCopy.payments}
          gap={0}
          m={0}
          p={0}
          className={styles.paymentList}
        >
          {orderedPayments.map((payment) => {
            const paymentHeadingId = `purchase-${requestId}-payment-${payment.installment_sequence}`;
            const dueAmount = formatMembershipMoney(payment.amount_due, locale);
            const paymentDetails = [
              [
                installmentCopy.confirmedAt,
                payment.confirmed_at && formatAdminDateTime(payment.confirmed_at),
              ],
              [installmentCopy.confirmedBy, payment.confirmed_by?.name],
              [
                installmentCopy.rejectedAt,
                payment.rejected_at && formatAdminDateTime(payment.rejected_at),
              ],
              [installmentCopy.rejectionReason, payment.rejection_reason],
              [installmentCopy.note, payment.note],
            ] as const;
            return (
              <Stack component="li" key={payment.id} gap="xs" miw={0}>
                <Group align="baseline" gap="xs">
                  <Text component="h3" id={paymentHeadingId} {...sectionTitle}>
                    {singlePayment
                      ? dueAmount
                      : installmentCopy.installmentNumber.replace(
                          "{count}",
                          String(payment.installment_sequence),
                        )}
                  </Text>
                  <Status
                    domain="installment"
                    status={payment.status}
                    label={installmentCopy.statuses[payment.status]}
                  />
                </Group>
                <Stack gap={4} className={styles.paymentMetadata}>
                  {(!singlePayment || payment.due_at) && (
                    <Group align="baseline" gap="xs">
                      {!singlePayment && (
                        <Text size="sm">
                          {installmentCopy.dueAmount} ·{" "}
                          <Text component="span" inherit fw={600}>
                            {dueAmount}
                          </Text>
                        </Text>
                      )}
                      {payment.due_at && (
                        <Text size="sm" c="dimmed">
                          {installmentCopy.dueAt} ·{" "}
                          <time dateTime={payment.due_at}>
                            {formatAdminDateTime(payment.due_at)}
                          </time>
                        </Text>
                      )}
                    </Group>
                  )}
                  {payment.amount_paid &&
                    (!singlePayment || payment.amount_paid !== payment.amount_due) && (
                      <Text size="sm" c="dimmed">
                        {installmentCopy.paidAmount} ·{" "}
                        {formatMembershipMoney(payment.amount_paid, locale)}
                      </Text>
                    )}
                  {payment.cycle_count > 0 && payment.status !== "rejected" && (
                    <Text size="sm" c="dimmed">
                      {installmentCopy.coveredCycles.replace(
                        "{count}",
                        String(payment.cycle_count),
                      )}
                    </Text>
                  )}
                  {paymentDetails.map(
                    ([label, value]) =>
                      value && (
                        <Text key={label} size="sm" c="dimmed" className={styles.note}>
                          {label}: {value}
                        </Text>
                      ),
                  )}
                </Stack>
                {canProcessInstallments && payment.status === "reported" && (
                  <Group gap="xs" className={styles.actions}>
                    <Button
                      aria-describedby={paymentHeadingId}
                      color="red"
                      variant="light"
                      disabled={paymentSaving || recordReadBlocked}
                      onClick={() => openPaymentAction(payment, "reject")}
                      type="button"
                    >
                      {installmentCopy.reject}
                    </Button>
                    <Button
                      aria-describedby={paymentHeadingId}
                      disabled={paymentSaving || recordReadBlocked}
                      onClick={() => openPaymentAction(payment, "confirm")}
                      type="button"
                    >
                      {installmentCopy.confirm}
                    </Button>
                  </Group>
                )}
              </Stack>
            );
          })}
        </Stack>
      ) : (
        <Text size="sm" c="dimmed">
          {installmentCopy.noPayments}
        </Text>
      )}
      {paymentSummary && !singlePayment && (
        <>
          <Divider />
          <Group align="baseline" gap="sm">
            <Text size="sm">
              {installmentCopy.paid} · {formatMembershipMoney(paymentSummary.paid_amount, locale)}
            </Text>
            <Text size="sm">
              {installmentCopy.remaining} ·{" "}
              {formatMembershipMoney(paymentSummary.remaining_amount, locale)}
            </Text>
          </Group>
        </>
      )}
    </Stack>
  );

  return (
    <>
      {heading}
      <Stack gap="md" miw={0} className={styles.layout}>
        <Group component="header" justify="space-between" align="baseline" gap="xs">
          <CSAPurchaseStatusBadge status={item.status} />
          <Text size="sm" c="dimmed">
            {copy.createdAt}{" "}
            <time dateTime={item.created_at}>{formatAdminDateTime(item.created_at)}</time>
          </Text>
        </Group>
        {(loadError || unverifiedApproval || write?.phase === "unknown") &&
          !action &&
          !paymentAction && (
            <RecoveryAlert
              message={
                loadError ||
                (write?.phase === "unknown" ? copy.writeUnconfirmed : copy.approvalUnconfirmed)
              }
              retryLabel={
                write?.phase === "unknown"
                  ? copy.checkWrite
                  : unverifiedApproval
                    ? copy.checkApproval
                    : t.common.retry
              }
              loading={loading}
              onRetry={() => void load()}
            />
          )}
        {refundFeedback && (
          <Alert color="red" role="alert">
            {refundFeedback}
          </Alert>
        )}
        {approvalFeedback && (
          <Alert color="warning" role="status">
            {approvalFeedback}
          </Alert>
        )}
        {writeDiffers && (
          <Alert color="warning" role="status">
            {copy.writeDiffers}
          </Alert>
        )}
        <Box className={styles.detailGrid}>
          <Paper p="md" miw={0}>
            <Stack gap="md">
              <Stack component="section" gap="sm">
                <Text component="h2" {...sectionTitle}>
                  {copy.transferInformation}
                </Text>
                {needsTransferReview && (
                  <Box component="dl" m={0}>
                    <RecordDetailField label={copy.reconciliationAmount}>
                      <Text size="lg" fw={600}>
                        {initialAmount === null
                          ? "—"
                          : formatMembershipMoney(initialAmount, locale)}
                      </Text>
                    </RecordDetailField>
                  </Box>
                )}
                <Stack
                  component="dl"
                  display="grid"
                  gap="xs"
                  m={0}
                  className={styles.alignedFields}
                >
                  <RecordDetailField label={copy.transferContent}>
                    <Text fw={600}>{item.transfer_content || "—"}</Text>
                  </RecordDetailField>
                  {!paymentSummary && (!needsTransferReview || initialAmount !== item.amount) && (
                    <RecordDetailField label={copy.amount}>{totalAmount}</RecordDetailField>
                  )}
                  <RecordDetailField label={copy.bank}>
                    {item.bank_name} ({item.bank_bin})
                  </RecordDetailField>
                  <RecordDetailField label={copy.accountNumber}>
                    {item.account_number}
                  </RecordDetailField>
                  <RecordDetailField label={copy.accountName}>
                    {item.account_name}
                  </RecordDetailField>
                </Stack>
                {(canApprove || canReject || canMarkRefunded) && (
                  <Group gap="xs" role="group" aria-label={copy.actions} className={styles.actions}>
                    {canReject && (
                      <Button
                        color="red"
                        variant="light"
                        disabled={saving || recordReadBlocked}
                        onClick={() => openAction("reject")}
                        type="button"
                      >
                        {copy.reject}
                      </Button>
                    )}
                    {canApprove && (
                      <Button
                        disabled={saving || recordReadBlocked || approval?.phase === "pending"}
                        onClick={() => openAction("approve")}
                        type="button"
                      >
                        {copy.approve}
                      </Button>
                    )}
                    {canMarkRefunded && (
                      <Button
                        variant="default"
                        disabled={saving || recordReadBlocked}
                        onClick={() => openAction("mark-refunded")}
                        type="button"
                      >
                        {copy.markRefunded}
                      </Button>
                    )}
                  </Group>
                )}
              </Stack>
              {hasPaymentSchedule && (
                <>
                  <Divider />
                  {paymentSchedule}
                </>
              )}
            </Stack>
          </Paper>
          <Paper p="md" miw={0} className={styles.profile}>
            <Stack gap="md">
              <Stack component="section" gap="sm">
                <Text component="h2" {...sectionTitle}>
                  {copy.buyerInformation}
                </Text>
                <Stack component="dl" gap="xs" m={0} className={styles.compactFields}>
                  <RecordDetailField label={copy.name}>
                    {hasPurchaser &&
                    purchaserId &&
                    purchaserName &&
                    item.membership_id &&
                    UUID_PATH_SEGMENT.test(item.membership_id) ? (
                      <Anchor
                        component={AdminNavigationLink}
                        href={`/csa-customers/${encodeURIComponent(purchaserId)}`}
                      >
                        {purchaserName}
                      </Anchor>
                    ) : (
                      purchaserName
                    )}
                  </RecordDetailField>
                  <RecordDetailField label={copy.phone}>
                    {formatVietnamPhone(item.phone)}
                  </RecordDetailField>
                  <RecordDetailField label={copy.address}>{purchaserAddress}</RecordDetailField>
                </Stack>
              </Stack>
              <Divider />
              <Stack component="section" gap="sm">
                <Text component="h2" {...sectionTitle}>
                  {copy.packageSnapshot}
                </Text>
                <Stack component="dl" gap="xs" m={0} className={styles.compactFields}>
                  <RecordDetailField label={t.membershipCatalog.package}>
                    {item.package_snapshot.name}
                  </RecordDetailField>
                  <RecordDetailField label={copy.duration}>
                    {formatMembershipDuration(item.price_option_snapshot.duration_months, locale)}
                  </RecordDetailField>
                  <RecordDetailField label={installmentCopy.method}>
                    {paymentMethod}
                  </RecordDetailField>
                </Stack>
              </Stack>
            </Stack>
          </Paper>
          <Paper p="md" miw={0}>
            <Stack component="section" gap="sm">
              <Text component="h2" {...sectionTitle}>
                {copy.workflow}
              </Text>
              <Stack component="dl" display="grid" gap="xs" m={0} className={styles.alignedFields}>
                {item.expires_at && (
                  <RecordDetailField label={copy.expiresAt}>
                    {formatAdminDateTime(item.expires_at)}
                  </RecordDetailField>
                )}
                {item.status === "expired" && (item.expired_at || item.expired_reason) && (
                  <RecordDetailField label={copy.expiredAt}>
                    <Group align="baseline" gap="xs">
                      {item.expired_at && (
                        <Text component="time" dateTime={item.expired_at}>
                          {formatAdminDateTime(item.expired_at)}
                        </Text>
                      )}
                      {item.expired_reason && (
                        <Text className={styles.note}>
                          <Text component="span" size="sm" c="dimmed">
                            {copy.expiredReason} ·{" "}
                          </Text>
                          {item.expired_reason === "request_expiry_elapsed"
                            ? copy.expiryElapsed
                            : item.expired_reason === "customer_cancelled"
                              ? copy.customerCancelled
                              : item.expired_reason}
                        </Text>
                      )}
                    </Group>
                  </RecordDetailField>
                )}
                {item.payment_confirmed_at && (
                  <RecordDetailField label={copy.paymentConfirmedAt}>
                    {formatAdminDateTime(item.payment_confirmed_at)}
                  </RecordDetailField>
                )}
                {(item.approved_at || item.approved_by?.name) && (
                  <RecordDetailField label={copy.approvedAt}>
                    <Group align="baseline" gap="xs">
                      {item.approved_at && (
                        <Text component="time" dateTime={item.approved_at}>
                          {formatAdminDateTime(item.approved_at)}
                        </Text>
                      )}
                      {item.approved_by?.name && (
                        <Text size="sm" c="dimmed">
                          {copy.processedBy} · {item.approved_by.name}
                        </Text>
                      )}
                    </Group>
                  </RecordDetailField>
                )}
                {(item.rejected_at || item.rejected_by?.name || item.rejection_reason) && (
                  <RecordDetailField label={copy.rejectedAt}>
                    <Group align="baseline" gap="xs">
                      {item.rejected_at && (
                        <Text component="time" dateTime={item.rejected_at}>
                          {formatAdminDateTime(item.rejected_at)}
                        </Text>
                      )}
                      {item.rejected_by?.name && (
                        <Text size="sm" c="dimmed">
                          {copy.processedBy} · {item.rejected_by.name}
                        </Text>
                      )}
                      {item.rejection_reason && (
                        <Text className={styles.note}>
                          <Text component="span" size="sm" c="dimmed">
                            {copy.rejectionReason} ·{" "}
                          </Text>
                          {item.rejection_reason}
                        </Text>
                      )}
                    </Group>
                  </RecordDetailField>
                )}
                {item.status === "rejected" && item.refund_status === "pending" && (
                  <RecordDetailField label={copy.refundStatus}>
                    {copy.refundPending}
                  </RecordDetailField>
                )}
                {item.status === "rejected" && item.refund_status === "completed" && (
                  <RecordDetailField label={copy.refundStatus}>
                    <Group align="baseline" gap="xs">
                      <Text>{copy.refundCompleted}</Text>
                      {item.refund_marked_at && (
                        <Text size="sm" c="dimmed">
                          {copy.refundMarkedAt} ·{" "}
                          <time dateTime={item.refund_marked_at}>
                            {formatAdminDateTime(item.refund_marked_at)}
                          </time>
                        </Text>
                      )}
                      {item.refund_marked_by?.name && (
                        <Text size="sm" c="dimmed">
                          {copy.refundMarkedBy} · {item.refund_marked_by.name}
                        </Text>
                      )}
                      {item.refund_note && (
                        <Text className={styles.note}>
                          <Text component="span" size="sm" c="dimmed">
                            {copy.refundNote} ·{" "}
                          </Text>
                          {item.refund_note}
                        </Text>
                      )}
                    </Group>
                  </RecordDetailField>
                )}
                {item.membership_id && (
                  <RecordDetailField label={copy.membershipLink}>
                    <Anchor
                      component={AdminNavigationLink}
                      href={`/memberships/${item.membership_id}`}
                    >
                      {item.membership_id}
                    </Anchor>
                  </RecordDetailField>
                )}
                {item.status === "approved" && item.membership_id && item.contract && (
                  <RecordDetailField label={copy.contractLink}>
                    <Anchor
                      component={AdminNavigationLink}
                      href={`/memberships/${item.membership_id}`}
                    >
                      {item.contract.reference_code}
                    </Anchor>
                  </RecordDetailField>
                )}
              </Stack>
            </Stack>
          </Paper>
        </Box>
      </Stack>

      {action && (
        <ConfirmationDialog
          busy={saving || (action === "approve" && checkingApproval)}
          alternateLabel={action === "approve" && unresolved ? copy.checkApproval : undefined}
          onAlternate={action === "approve" && unresolved ? () => void checkApproval() : undefined}
          busyLabel={
            action === "mark-refunded"
              ? copy.markingRefunded
              : action === "reject"
                ? copy.rejecting
                : copy.approving
          }
          cancelLabel={t.memberships.cancel}
          confirmDisabled={
            recordReadBlocked ||
            (action === "reject"
              ? !rejectionReason.trim()
              : action === "approve" &&
                (!canApprove ||
                  (unresolved
                    ? !replayReady
                    : Boolean(approval) || !startDate || startDateBeforeToday)))
          }
          confirmLabel={
            action === "mark-refunded"
              ? copy.confirmMarkRefunded
              : action === "reject"
                ? copy.confirmReject
                : copy.confirmApprove
          }
          danger={action === "reject"}
          error={actionError}
          fallbackFocusRef={headingRef}
          onCancel={closeAction}
          onConfirm={() => void confirmAction()}
          title={
            action === "mark-refunded"
              ? copy.markRefundedTitle
              : action === "reject"
                ? copy.rejectTitle
                : copy.approveTitle
          }
        >
          {action === "mark-refunded" ? (
            <Textarea
              disabled={saving}
              id="purchase-refund-note"
              label={copy.refundNote}
              maxLength={1000}
              onChange={(event) => setRefundNote(event.currentTarget.value)}
              value={refundNote}
            />
          ) : (
            <>
              {action === "approve" && (
                <Box>
                  <Input.Label htmlFor="purchase-start-date">{copy.startDate}</Input.Label>
                  <AdminDateInput
                    aria-describedby={
                      displayedStartDateError ? "purchase-start-date-error" : undefined
                    }
                    aria-invalid={Boolean(displayedStartDateError)}
                    disabled={saving || checkingApproval || Boolean(unresolved)}
                    id="purchase-start-date"
                    onValueChange={(value) => {
                      setStartDateInput(value);
                      setFieldError("");
                    }}
                    pickerLabel={t.memberships.openStartDatePicker}
                    pickerMin={adminTodayIso()}
                    value={unresolved ? isoDateToAdminInput(unresolved.startDate) : startDateInput}
                  />
                  {displayedStartDateError && (
                    <Input.Error
                      className="field-error"
                      id="purchase-start-date-error"
                      role="alert"
                      mt={4}
                    >
                      {displayedStartDateError}
                    </Input.Error>
                  )}
                </Box>
              )}
              {action === "reject" && (
                <Textarea
                  aria-invalid={Boolean(fieldError)}
                  autoFocus
                  disabled={saving}
                  error={fieldError || undefined}
                  id="purchase-rejection-reason"
                  label={copy.rejectReason}
                  maxLength={1000}
                  onChange={(event) => {
                    setRejectionReason(event.currentTarget.value);
                    setFieldError("");
                  }}
                  value={rejectionReason}
                />
              )}
            </>
          )}
        </ConfirmationDialog>
      )}
      {paymentAction && selectedPayment && (
        <ConfirmationDialog
          busy={paymentSaving}
          busyLabel={
            paymentAction.kind === "confirm"
              ? installmentCopy.confirming
              : installmentCopy.rejecting
          }
          cancelLabel={t.memberships.cancel}
          confirmDisabled={recordReadBlocked || Boolean(paymentValidation)}
          confirmLabel={
            paymentAction.kind === "confirm" ? installmentCopy.confirm : installmentCopy.reject
          }
          danger={paymentAction.kind === "reject"}
          error={paymentActionError}
          fallbackFocusRef={scheduleHeadingRef}
          onCancel={() => {
            if (!paymentSaving) setPaymentAction(null);
          }}
          onConfirm={() => void submitPaymentAction()}
          title={
            paymentAction.kind === "confirm"
              ? installmentCopy.confirmTitle
              : installmentCopy.rejectTitle
          }
        >
          {paymentAction.kind === "confirm" ? (
            <>
              <AdminMoneyInput
                disabled={paymentSaving}
                error={(paymentAmountRejected ? paymentValidation : paymentFieldError) || undefined}
                id="installment-amount-received"
                label={installmentCopy.amountReceived}
                maxLength={19}
                rejected={paymentAmountRejected}
                onRejectedEdit={() => setPaymentAmountRejected(true)}
                onBlur={() => setPaymentFieldError(paymentValidation)}
                onValueChange={(value) => {
                  setPaymentAmount(value);
                  setPaymentAmountRejected(false);
                  setPaymentFieldError("");
                }}
                value={paymentAmount}
              />
              <Textarea
                disabled={paymentSaving}
                id="installment-payment-note"
                label={installmentCopy.note}
                maxLength={1000}
                onChange={(event) => setPaymentNote(event.currentTarget.value)}
                value={paymentNote}
              />
            </>
          ) : (
            <Textarea
              aria-invalid={Boolean(paymentFieldError)}
              disabled={paymentSaving}
              error={paymentFieldError || undefined}
              id="installment-rejection-reason"
              label={installmentCopy.rejectionReason}
              maxLength={1000}
              onBlur={() => setPaymentFieldError(paymentValidation)}
              onChange={(event) => {
                setPaymentReason(event.currentTarget.value);
                setPaymentFieldError("");
              }}
              value={paymentReason}
            />
          )}
        </ConfirmationDialog>
      )}
    </>
  );
}
