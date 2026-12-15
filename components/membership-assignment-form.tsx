"use client";

import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import {
  Alert,
  Box,
  Button,
  Group,
  Input,
  Paper,
  Radio,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
  VisuallyHidden,
} from "@mantine/core";
import { onlineManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { AdminDateInput } from "@/components/admin-date-input";
import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import {
  useAdminRecordScope,
  useIsAdminQueryScopeCurrent,
} from "@/components/admin-query-provider";
import { UserShippingAddressSection } from "@/components/user-shipping-address";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { DataState, Section } from "@/components/nfv-controls";
import { PageHeading } from "@/components/page-heading";
import { Pagination } from "@/components/pagination";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { RecoveryAlert } from "@/components/recovery-alert";
import { useToast } from "@/components/toast-provider";
import {
  adminDateInputToIso,
  adminTodayIso,
  formatAdminDate,
  isoDateToAdminInput,
  membershipLastReceiptDate,
} from "@/lib/admin-date";
import { api, apiEnvelope } from "@/lib/client-api";
import {
  requirePaginatedList,
  requireResponseEntity,
  requireResponseList,
} from "@/lib/api-response";
import {
  invalidApiResponse,
  isUncertainMutationError,
  isProtectedDataError,
  requestErrorMessage,
  type ClientApiError,
} from "@/lib/client-error";
import { useAdminMutationIntent } from "@/lib/admin-mutation-intent";
import {
  csaCustomerPath,
  fetchAdminUserMemberships,
  requireMembershipOwner,
} from "@/lib/csa-customers-query";
import { USER_INTERNAL_TEXT_FIELDS, userInternalTextLabels } from "@/lib/admin-users";
import {
  refreshAdminMembershipOwner,
  useAdminUserDetail,
  useAdminUserMemberships,
  useAdminUsersMutationAccess,
} from "@/lib/admin-users-query";
import { formatMembershipMoney } from "@/lib/membership-format";
import { localizedCatalogTranslation } from "@/lib/membership-translations";
import { addMonthsToDate } from "@/lib/membership-schedule";
import { formatVietnamPhone, normalizeVietnamPhone } from "@/lib/phone-number";
import type {
  AdminMembership,
  AdminUserDetail,
  MembershipPackage,
  PaginationMeta,
} from "@/lib/types";

function assignmentContactReady(user: AdminUserDetail) {
  return Boolean(
    user.name.trim() &&
    user.name.trim() !== "—" &&
    normalizeVietnamPhone(user.login_phone_number ?? ""),
  );
}

function assignmentAddressReady(user: AdminUserDetail) {
  return Boolean(user.shipping_address?.is_supported && assignmentContactReady(user));
}

type AssignmentRequest = {
  user_id: string;
  package_id: string;
  price_option_id: string;
  start_date: string;
  farmbrite_order_reference: string;
};

type AssignmentAttempt = {
  body: AssignmentRequest;
  durationMonths: number;
  totalPrice: string;
  monthlyPrice: string;
};

type AssignmentReview = AssignmentAttempt & {
  userName: string;
  packageName: string;
  lastReceiptDate: string | null;
  addressVersion: string | null;
  suggestedStart: string | null;
};

function matchesAssignment(membership: AdminMembership, expected: AssignmentRequest) {
  return (
    membership.user_id === expected.user_id &&
    membership.farmbrite_order_reference === expected.farmbrite_order_reference &&
    membership.package_id === expected.package_id &&
    membership.price_option_id === expected.price_option_id &&
    membership.start_date === expected.start_date
  );
}

const START_DATE_ID = "membership-start-date";
const START_DATE_HINT_ID = `${START_DATE_ID}-hint`;
const START_DATE_ERROR_ID = `${START_DATE_ID}-error`;

type AssignmentProps = {
  userId?: string;
  first?: boolean;
  successHref?: string;
  listHref?: string;
  returnHref?: string;
};

export function MembershipAssignmentForm(props: AssignmentProps) {
  return (
    <Box w="100%" maw={760} miw={0}>
      <MembershipAssignment key={`${props.userId ?? ""}:${Boolean(props.first)}`} {...props} />
    </Box>
  );
}

function MembershipAssignment({
  userId,
  first = false,
  successHref,
  listHref = csaCustomerPath,
  returnHref,
}: AssignmentProps) {
  const { locale, t } = useAdminI18n();
  const copy = t.memberships;
  const router = useRouter();
  const search = useSearchParams();
  const client = useQueryClient();
  const recordScope = useAdminRecordScope(userId ?? "assignment");
  const isScopeCurrent = useIsAdminQueryScopeCurrent();
  const { intent, controls } = useAdminMutationIntent<AssignmentAttempt, string>(
    "membership-assignment",
    userId?.toLowerCase() ?? "",
  );
  const { canMutate, captureMutationAccess } = useAdminUsersMutationAccess();
  const toast = useToast();
  const formRef = useRef<HTMLDivElement>(null);
  const assignButtonRef = useRef<HTMLButtonElement>(null);
  const orderReferenceRef = useRef<HTMLInputElement>(null);
  const preflight = useRef<AbortController | null>(null);
  const recoveryRead = useRef<AbortController | null>(null);
  const [packagePage, setPackagePage] = useState(1);
  const [priceOptionId, setPriceOptionId] = useState("");
  const [orderReference, setOrderReference] = useState("");
  const [orderReferenceError, setOrderReferenceError] = useState("");
  const [editedStartDate, setStartDateInput] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [review, setReview] = useState<AssignmentReview | null>(null);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkingReceipt, setCheckingReceipt] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");
  const [nextReceiptPage, setNextReceiptPage] = useState(1);
  const [rejectedAddress, setRejectedAddress] = useState<{ version: string | null } | null>(null);
  const [shippingSaving, setShippingSaving] = useState(false);
  const unknownOutcome = intent?.phase === "unknown";
  const userQuery = useAdminUserDetail(userId ?? null, locale);
  const userError = userQuery.error;
  const customer =
    userQuery.accessDenied || (userError as ClientApiError | null)?.status === 404
      ? undefined
      : userQuery.data?.data;
  const title = first ? t.csaCustomers.assignPackage : copy.assignmentTitle;
  const returnLabel = customer?.name || copy.customerDetails;
  const breadcrumbs = useMemo(
    () => [
      { label: t.csaCustomers.title, href: listHref },
      ...(returnHref ? [{ label: returnLabel, href: returnHref }] : []),
      { label: title },
    ],
    [listHref, returnHref, returnLabel, t.csaCustomers.title, title],
  );
  const userReadBlocked =
    Boolean(userError) || userQuery.isFetching || userQuery.waitingForConnection;
  const hasExpectedHistory = customer?.has_csa_membership === !first;
  const eligible = customer?.status === "active" && hasExpectedHistory;
  const addressVersion = customer?.shipping_address?.updated_at ?? null;
  const addressRejected = rejectedAddress !== null && rejectedAddress.version === addressVersion;
  const addressReady = Boolean(customer && !addressRejected && assignmentAddressReady(customer));
  const schedule = useAdminUserMemberships(userId ?? null, locale, "ongoing", 1, eligible);
  const packageQuery = useQuery({
    queryKey: ["csa-assignment-packages", packagePage],
    enabled: eligible,
    queryFn: async ({ signal }) => {
      const result = await apiEnvelope<MembershipPackage[], PaginationMeta>(
        `admin/membership-packages?active=true&page=${packagePage}`,
        { signal },
      );
      return requirePaginatedList(
        result,
        (item) => {
          requireResponseEntity(item);
          if (typeof item.is_active !== "boolean" || typeof item.name !== "string")
            throw invalidApiResponse();
          requireResponseList(item.translations);
          requireResponseList(item.price_options, (option) => {
            requireResponseEntity(option);
            if (
              !Number.isSafeInteger(option.duration_months) ||
              option.duration_months <= 0 ||
              typeof option.is_active !== "boolean" ||
              typeof option.monthly_price_vnd !== "string" ||
              typeof option.total_price_vnd !== "string"
            )
              throw invalidApiResponse();
          });
        },
        packagePage,
      );
    },
  });
  const packageMeta = packageQuery.error ? undefined : packageQuery.data?.meta;
  const packages = packageQuery.error
    ? undefined
    : packageQuery.data?.data.filter((item) => item.is_active);
  const packagesOffline = packageQuery.fetchStatus === "paused";
  const packagesLoading = packageQuery.isPending && !packageQuery.error && !packagesOffline;
  useEffect(() => {
    if (!packageMeta) return;
    const last = Math.max(1, Math.ceil(packageMeta.total / packageMeta.page_size));
    if (packagePage > last) setPackagePage(last);
  }, [packageMeta, packagePage]);
  useEffect(() => {
    if (isProtectedDataError(packageQuery.error)) {
      setPriceOptionId("");
      client.removeQueries({
        queryKey: ["csa-assignment-packages"],
        type: "inactive",
      });
    }
  }, [client, packageQuery.error]);
  const selectedPackage = packages?.find((item) =>
    item.price_options.some((option) => option.id === priceOptionId && option.is_active),
  );
  const selectedOption = selectedPackage?.price_options.find(
    (option) => option.id === priceOptionId && option.is_active,
  );
  const showConfirmation = Boolean(review && eligible && selectedOption);
  useEffect(() => {
    // Refreshed packages can invalidate a review while the draft stays editable.
    if (eligible && selectedOption) return;
    if (preflight.current && !controls.read()) {
      preflight.current.abort();
      preflight.current = null;
      setChecking(false);
    }
    setReview(null);
  }, [controls, eligible, selectedOption]);
  const selectedPackageName =
    localizedCatalogTranslation(selectedPackage?.translations ?? [], locale)?.name ||
    selectedPackage?.name ||
    "";
  const suggestedStart = schedule.data?.meta.next_available_start_date;
  const startDateInput = editedStartDate ?? isoDateToAdminInput(suggestedStart);
  const startDate = adminDateInputToIso(startDateInput) ?? "";
  const startDateInvalid = startDateInput.length === 10 && !startDate;
  const printEndDate =
    selectedOption && startDate
      ? membershipLastReceiptDate(addMonthsToDate(startDate, selectedOption.duration_months))
      : null;
  const today = adminTodayIso();
  const startDateError = startDateInvalid
    ? copy.invalidStartDate
    : startDate && startDate < today
      ? copy.startDateMinimum.replace("{date}", formatAdminDate(today))
      : "";
  const formReady = Boolean(
    eligible &&
    addressReady &&
    suggestedStart &&
    canMutate &&
    !intent &&
    !shippingSaving &&
    selectedPackage &&
    selectedOption &&
    orderReference.trim() &&
    startDate &&
    !startDateError &&
    !userReadBlocked &&
    !schedule.isFetching &&
    !schedule.error &&
    !schedule.waitingForConnection &&
    packageQuery.fetchStatus === "idle",
  );
  const priceSummary = (months: number, monthly: string) =>
    t.membershipCatalog.priceOptionSummary
      .replace("{months}", String(months))
      .replace("{price}", formatMembershipMoney(monthly, locale));

  function closeConfirmation() {
    preflight.current?.abort();
    preflight.current = null;
    setChecking(false);
    setReview(null);
  }

  function showAssignment(
    membership: AdminMembership,
    expected: AssignmentAttempt,
    recovered = false,
  ) {
    const pricingMatches =
      membership.duration_months === expected.durationMonths &&
      membership.total_price_vnd === expected.totalPrice &&
      membership.monthly_price_vnd === expected.monthlyPrice;
    const message = recovered
      ? pricingMatches
        ? copy.assignmentFound
        : copy.assignmentFoundPriceChanged
      : pricingMatches
        ? copy.assignmentCreated
        : copy.assignmentPriceChanged;
    toast(message, pricingMatches ? "success" : "error");
    router.replace(successHref ?? `${csaCustomerPath}/${encodeURIComponent(membership.user_id)}`);
  }

  function openConfirmation() {
    if (!formReady || !customer || !selectedPackage || !selectedOption) return;
    setFormError("");
    setReview({
      body: {
        user_id: customer.id,
        package_id: selectedPackage.id,
        price_option_id: selectedOption.id,
        start_date: startDate,
        farmbrite_order_reference: orderReference.trim(),
      },
      userName: customer.name,
      packageName: selectedPackageName,
      lastReceiptDate: printEndDate,
      addressVersion,
      suggestedStart: editedStartDate === null ? (suggestedStart ?? null) : null,
      durationMonths: selectedOption.duration_months,
      totalPrice: selectedOption.total_price_vnd,
      monthlyPrice: selectedOption.monthly_price_vnd,
    });
  }

  async function recheckAddress() {
    const current = recordScope.capture();
    const rejected = rejectedAddress;
    try {
      const fresh = await userQuery.refreshData();
      if (!current() || !fresh || !assignmentAddressReady(fresh)) return;
      setRejectedAddress((latest) => (latest === rejected ? null : latest));
      setFormError("");
    } catch {
      // The User query exposes the failed read and retains this account's draft.
    }
  }

  async function checkAssignment() {
    const pending = controls.read();
    const current = recordScope.capture();
    const accessCurrent = captureMutationAccess();
    if (pending?.phase !== "unknown" || !current() || !accessCurrent || recoveryRead.current)
      return;

    const controller = new AbortController();
    recoveryRead.current = controller;
    setCheckingReceipt(true);
    setRecoveryError("");
    const changed = captureDashboardChange();
    const expected = pending.payload;
    try {
      const result = await fetchAdminUserMemberships(
        expected.body.user_id,
        locale,
        nextReceiptPage,
        undefined,
        expected.body.farmbrite_order_reference,
        controller.signal,
      );
      if (
        controller.signal.aborted ||
        !current() ||
        !accessCurrent() ||
        controls.read() !== pending
      )
        return;
      const match = result.data.find((membership) => matchesAssignment(membership, expected.body));
      if (!match) {
        const remaining = nextReceiptPage * result.meta.page_size < result.meta.total;
        setNextReceiptPage(remaining ? nextReceiptPage + 1 : 1);
        setRecoveryError(remaining ? copy.assignmentMoreResults : copy.assignmentUnconfirmed);
        return;
      }
      controls.clear();
      changed();
      void refreshAdminMembershipOwner(client, expected.body.user_id);
      showAssignment(match, expected, true);
    } catch (error) {
      if (!current() || controller.signal.aborted) return;
      if (isProtectedDataError(error)) userQuery.retireAccess();
      else setRecoveryError(requestErrorMessage(error, t));
    } finally {
      if (recoveryRead.current === controller) {
        recoveryRead.current = null;
        if (current()) setCheckingReceipt(false);
      }
    }
  }

  async function assign() {
    const current = recordScope.capture();
    const accessCurrent = captureMutationAccess();
    if (
      !formReady ||
      !review ||
      preflight.current ||
      !current() ||
      !accessCurrent ||
      !onlineManager.isOnline() ||
      controls.read()
    )
      return;
    const controller = new AbortController();
    preflight.current = controller;
    setChecking(true);
    setFormError("");
    let attempt: ReturnType<typeof controls.begin> = null;
    try {
      const fresh = await userQuery.refreshData();
      if (controller.signal.aborted || !current() || !accessCurrent()) return;
      if (!fresh) {
        closeConfirmation();
        setFormError(t.common.forbidden);
        return;
      }
      if (
        fresh.status !== "active" ||
        fresh.has_csa_membership !== !first ||
        !assignmentAddressReady(fresh)
      ) {
        closeConfirmation();
        return;
      }
      if ((fresh.shipping_address?.updated_at ?? null) !== review.addressVersion) {
        closeConfirmation();
        setFormError(copy.reviewAddress);
        return;
      }
      if (!onlineManager.isOnline()) {
        closeConfirmation();
        setFormError(t.users.offline);
        return;
      }
      const { body, durationMonths, totalPrice, monthlyPrice } = review;
      const latestPackage = requireResponseEntity(
        (
          await apiEnvelope<MembershipPackage>(
            `admin/membership-packages/${encodeURIComponent(body.package_id)}`,
            { signal: controller.signal },
            { shouldRedirectToLogin: current },
          )
        ).data,
        body.package_id,
      );
      if (controller.signal.aborted || !current() || !accessCurrent()) return;
      const currentOption = requireResponseList(latestPackage.price_options).find(
        (option) => option.id === body.price_option_id && option.is_active,
      );
      if (
        !latestPackage.is_active ||
        !currentOption ||
        currentOption.duration_months !== durationMonths ||
        currentOption.total_price_vnd !== totalPrice ||
        currentOption.monthly_price_vnd !== monthlyPrice
      ) {
        closeConfirmation();
        setFormError(copy.reviewAssignmentPrice);
        void packageQuery.refetch();
        return;
      }
      if (review.suggestedStart !== null) {
        const latestStart = await schedule.refreshSuggestedStartDate();
        if (controller.signal.aborted || !current() || !accessCurrent()) return;
        if (latestStart !== review.suggestedStart) {
          closeConfirmation();
          setFormError(copy.reviewAssignmentDate);
          return;
        }
      }
      const latestUser = userQuery.readCurrentData();
      if (
        !latestUser ||
        latestUser.status !== "active" ||
        latestUser.has_csa_membership !== !first
      ) {
        closeConfirmation();
        setFormError(copy.reviewAssignmentAccount);
        return;
      }
      if (
        !assignmentAddressReady(latestUser) ||
        latestUser.shipping_address?.updated_at !== review.addressVersion
      ) {
        closeConfirmation();
        setFormError(copy.reviewAddress);
        return;
      }
      if (!onlineManager.isOnline() || controls.read()) return;
      attempt = controls.begin({ body, durationMonths, totalPrice, monthlyPrice });
      if (!attempt) return;
      setChecking(false);
      setSaving(true);
      const membership = await api<AdminMembership>(
        `admin/memberships?locale=${locale}`,
        { method: "POST", body: JSON.stringify(body) },
        { shouldRedirectToLogin: current },
      );
      requireMembershipOwner(membership, fresh.id);
      if (!matchesAssignment(membership, body)) throw invalidApiResponse();
      if (
        !isScopeCurrent() ||
        !controls.settle(attempt, { phase: "confirmed", receipt: membership.id })
      )
        return;
      void refreshAdminMembershipOwner(client, fresh.id, first);
      if (current() && accessCurrent()) showAssignment(membership, attempt.payload);
      else controls.clear();
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "";
      const contractRollback = code === "csa_contract_pdf_storage_error";
      const uncertain = attempt !== null && !contractRollback && isUncertainMutationError(caught);
      if (attempt && isScopeCurrent()) {
        controls.settle(attempt, uncertain ? { phase: "unknown", payload: attempt.payload } : null);
      }
      if (controller.signal.aborted || !current()) return;
      setReview(null);
      if (isProtectedDataError(caught)) {
        userQuery.retireAccess();
        setOrderReference("");
        setStartDateInput(null);
        setPriceOptionId("");
        return;
      }
      if (uncertain) {
        setRecoveryError("");
        setNextReceiptPage(1);
        return;
      }
      if (contractRollback) {
        setFormError(copy.assignmentContractRollback);
        return;
      }
      if (code === "duplicate_farmbrite_order_reference") {
        setOrderReferenceError(copy.duplicateOrderReference);
        window.setTimeout(() => {
          if (current()) orderReferenceRef.current?.focus();
        }, 0);
        return;
      }
      if (code === "membership_shipping_address_unavailable") {
        setRejectedAddress({ version: review.addressVersion });
        void userQuery.refetch();
        return;
      }
      if (code === "membership_user_unavailable") {
        void userQuery.refetch();
      }
      setFormError(
        code === "membership_overlap"
          ? copy.activeMembershipConflict
          : code === "membership_user_unavailable" || code === "membership_user_required"
            ? copy.userUnavailable
            : code === "price_option_unavailable"
              ? copy.inactivePriceConflict
              : code === "package_unavailable"
                ? copy.packageUnavailable
                : requestErrorMessage(caught, t, {
                    start_date: copy.startDate,
                    farmbrite_order_reference: copy.orderReference,
                    price_option_id: copy.priceOption,
                  }),
      );
    } finally {
      if (preflight.current === controller) {
        preflight.current = null;
        if (current()) {
          setChecking(false);
          setSaving(false);
        }
      }
    }
  }

  useEffect(
    () => () => {
      preflight.current?.abort();
      recoveryRead.current?.abort();
      if (controls.read()?.phase === "confirmed") controls.clear();
    },
    [controls],
  );

  const heading = (
    <>
      <AdminBreadcrumbForRoute
        pathname="/memberships/assign"
        search={search?.toString()}
        items={breadcrumbs}
      />
      <PageHeading title={title} visuallyHiddenTitle />
    </>
  );

  if (!userId || !customer) {
    return (
      <>
        {heading}
        <Paper component="section" withBorder p="md">
          {!userId ? (
            <DataState kind="empty" title={copy.customerRequired} />
          ) : userError || userQuery.accessDenied || userQuery.waitingForConnection ? (
            <RecoveryAlert
              message={
                userQuery.accessDenied
                  ? t.common.forbidden
                  : userError
                    ? requestErrorMessage(userError, t)
                    : t.users.offline
              }
              onRetry={() => void userQuery.refetch({ cancelRefetch: false })}
              retryLabel={t.common.retry}
              loading={userQuery.isFetching}
            />
          ) : (
            <Stack gap="sm" aria-busy="true">
              <VisuallyHidden role="status">{t.csaCustomers.detailLoading}</VisuallyHidden>
              <Skeleton width="45%" height={18} />
              <Skeleton height={40} />
              <Skeleton height={40} />
            </Stack>
          )}
        </Paper>
      </>
    );
  }

  const contact = [formatVietnamPhone(customer.phone), customer.email].filter(Boolean).join(" · ");

  return (
    <>
      {heading}
      <Stack gap="md" ref={formRef} tabIndex={-1} inert={showConfirmation || undefined}>
        <Paper component="section" withBorder p="md">
          <Stack gap="sm">
            <Group justify="space-between" align="center" gap="sm">
              <Stack gap={4} miw={0} style={{ flex: "1 1 15rem" }}>
                <Title order={2} size="h3" fw={600} lh={1.25}>
                  {customer.name || copy.customer}
                </Title>
                {contact && (
                  <Text size="sm" c="dimmed">
                    {contact}
                  </Text>
                )}
              </Stack>
              {eligible && (
                <Button
                  ref={assignButtonRef}
                  ml="auto"
                  disabled={!formReady || saving}
                  onClick={openConfirmation}
                  type="button"
                >
                  {copy.confirmAssignment}
                </Button>
              )}
            </Group>
            {eligible && (
              <UserShippingAddressSection
                embedded
                feedback={
                  addressRejected ? (
                    <RecoveryAlert
                      message={copy.addressRequired}
                      retryLabel={copy.checkAddress}
                      loading={userQuery.isFetching}
                      onRetry={() => void recheckAddress()}
                    />
                  ) : (
                    <>
                      {!customer.shipping_address?.is_supported && (
                        <Text size="sm" c="warning" role="status">
                          {customer.shipping_address
                            ? t.csaCustomers.shippingAreaUnsupported
                            : copy.assignmentShippingRequired}
                        </Text>
                      )}
                      {!assignmentContactReady(customer) && (
                        <Text size="sm" c="warning" role="status">
                          {copy.assignmentContactRequired}
                        </Text>
                      )}
                    </>
                  )
                }
                userId={customer.id}
                address={customer.shipping_address ?? null}
                canEdit={
                  customer.can_edit_shipping_address === true &&
                  (addressRejected || !customer.shipping_address?.is_supported)
                }
                disabled={
                  customer.can_edit_shipping_address !== true ||
                  !canMutate ||
                  userReadBlocked ||
                  checking ||
                  saving ||
                  unknownOutcome
                }
                refresh={() => userQuery.refetch()}
                onSavingChange={setShippingSaving}
                onAddressSaved={(address, expectedVersion) => {
                  setRejectedAddress(null);
                  setFormError("");
                  void userQuery.applyShippingAddress(address, expectedVersion);
                }}
                onProtectedTarget={() => {
                  setFormError(copy.userUnavailable);
                  void userQuery.refetch({ cancelRefetch: false });
                }}
              />
            )}
            {USER_INTERNAL_TEXT_FIELDS.map(
              (field) =>
                customer[field].trim() && (
                  <Box key={field} component="dl" m={0}>
                    <RecordDetailField label={userInternalTextLabels(t)[field]}>
                      <Text size="md" style={{ whiteSpace: "pre-wrap" }}>
                        {customer[field]}
                      </Text>
                    </RecordDetailField>
                  </Box>
                ),
            )}
          </Stack>
        </Paper>

        {unknownOutcome && (
          <Alert color="warning" role="status">
            <Stack gap="xs" align="flex-start">
              <Text size="sm">{copy.unknownOutcome}</Text>
              <Text size="sm">
                {copy.orderReference}: {intent.payload.body.farmbrite_order_reference}
              </Text>
              {recoveryError && (
                <Text size="sm" role="alert">
                  {recoveryError}
                </Text>
              )}
              <Button
                variant="default"
                loading={checkingReceipt}
                disabled={!canMutate || userQuery.waitingForConnection}
                onClick={() => void checkAssignment()}
              >
                {nextReceiptPage > 1 ? t.common.next : copy.checkAssignment}
              </Button>
            </Stack>
          </Alert>
        )}
        {(userError || userQuery.waitingForConnection) && (
          <RecoveryAlert
            message={userError ? requestErrorMessage(userError, t) : t.users.offline}
            retryLabel={t.common.retry}
            loading={userQuery.isFetching}
            onRetry={() => void userQuery.refetch({ cancelRefetch: false })}
          />
        )}
        {!eligible ? (
          <Alert color="warning" role="status">
            <Stack gap="xs" align="flex-start">
              {customer.status !== "active"
                ? copy.userUnavailable
                : first
                  ? copy.firstAlreadyAssigned
                  : t.csaCustomers.noHistory}
              {customer.has_csa_membership && (
                <Button
                  component={AdminNavigationLink}
                  href={successHref ?? `${csaCustomerPath}/${customer.id}`}
                  variant="default"
                >
                  {t.csaCustomers.view}
                </Button>
              )}
            </Stack>
          </Alert>
        ) : (
          <>
            {(schedule.error || schedule.waitingForConnection) && (
              <RecoveryAlert
                message={schedule.error ? requestErrorMessage(schedule.error, t) : t.users.offline}
                retryLabel={t.common.retry}
                loading={schedule.isFetching}
                onRetry={() => void schedule.refetch()}
              />
            )}
            <SimpleGrid
              type="container"
              cols={{ base: 1, "38rem": 2 }}
              spacing="md"
              style={{ alignItems: "start" }}
            >
              <Section
                compactTitle
                title={copy.assignmentDetails}
                description={copy.assignmentDescription}
              >
                {packagesOffline && (
                  <Text size="sm" c="dimmed" role="status">
                    {t.users.offline}
                  </Text>
                )}
                {packageQuery.error ? (
                  <RecoveryAlert
                    message={requestErrorMessage(packageQuery.error, t)}
                    onRetry={() => void packageQuery.refetch()}
                    retryLabel={t.common.retry}
                    loading={packageQuery.isFetching}
                  />
                ) : packagesLoading ? (
                  <Stack gap="xs" aria-busy="true">
                    <VisuallyHidden role="status">{copy.loadingPackages}</VisuallyHidden>
                    <Skeleton height={68} />
                    <Skeleton height={68} />
                  </Stack>
                ) : !packages ? null : packages.length === 0 ? (
                  <DataState kind="empty" title={copy.noPackages} compact />
                ) : (
                  <Radio.Group
                    name="membership-price-option"
                    label={copy.assignmentDetails}
                    labelProps={{ display: "none" }}
                    value={priceOptionId}
                    onChange={(value) => {
                      setPriceOptionId(value);
                      setFormError("");
                    }}
                  >
                    <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
                      {packages?.map((item, index) => {
                        const activeOptions = item.price_options.filter(
                          (option) => option.is_active,
                        );
                        const translation = localizedCatalogTranslation(item.translations, locale);
                        const name = translation?.name || item.name;
                        const description = translation?.description || item.description;
                        return (
                          <Box
                            key={item.id}
                            style={
                              index > 0
                                ? { borderBlockStart: "1px solid var(--border)" }
                                : undefined
                            }
                          >
                            <Stack gap={4} px="sm" pt="sm" pb="xs">
                              <Title order={3} size="sm" fw={600}>
                                {name}
                              </Title>
                              {description && (
                                <Text
                                  size="sm"
                                  c="dimmed"
                                  lineClamp={selectedPackage?.id === item.id ? undefined : 2}
                                >
                                  {description}
                                </Text>
                              )}
                            </Stack>
                            {activeOptions.length ? (
                              activeOptions.map((option) => {
                                const summary = priceSummary(
                                  option.duration_months,
                                  option.monthly_price_vnd,
                                );
                                const total = `${copy.totalPrice} ${formatMembershipMoney(option.total_price_vnd, locale)}`;
                                return (
                                  <Radio
                                    key={option.id}
                                    value={option.id}
                                    aria-label={`${name} · ${summary} · ${total}`}
                                    px="sm"
                                    py="xs"
                                    bg={
                                      priceOptionId === option.id
                                        ? "var(--surface-selected)"
                                        : undefined
                                    }
                                    styles={{ labelWrapper: { flex: 1, minWidth: 0 } }}
                                    label={
                                      <Stack component="span" gap={2}>
                                        <Text component="span" size="sm" fw={600}>
                                          {summary}
                                        </Text>
                                        <Text component="span" size="sm" c="dimmed">
                                          {total}
                                        </Text>
                                      </Stack>
                                    }
                                  />
                                );
                              })
                            ) : (
                              <Text size="sm" c="dimmed" px="sm" pb="sm">
                                {copy.packageNoActiveOptions}
                              </Text>
                            )}
                          </Box>
                        );
                      })}
                    </Paper>
                  </Radio.Group>
                )}
                {packageMeta ? (
                  <Pagination
                    page={packageMeta.page}
                    pageSize={packageMeta.page_size}
                    total={packageMeta.total}
                    onPage={setPackagePage}
                    previousLabel={t.common.previous}
                    nextLabel={t.common.next}
                    summary={t.common.pagination}
                    disabled={packageQuery.isFetching || saving}
                  />
                ) : packagePage > 1 &&
                  !packageQuery.isFetching &&
                  !isProtectedDataError(packageQuery.error) ? (
                  <Button
                    variant="default"
                    type="button"
                    onClick={() => setPackagePage(packagePage - 1)}
                  >
                    {t.common.previous}
                  </Button>
                ) : null}
              </Section>
              <Section compactTitle title={copy.assignmentOrder}>
                {formError && (
                  <Alert color="danger" role="alert">
                    {formError}
                  </Alert>
                )}
                <TextInput
                  label={copy.orderReference}
                  description={orderReferenceError ? undefined : copy.orderReferenceHelp}
                  inputWrapperOrder={["label", "input", "description", "error"]}
                  error={orderReferenceError && <span role="alert">{orderReferenceError}</span>}
                  required
                  maxLength={120}
                  ref={orderReferenceRef}
                  value={orderReference}
                  onBlur={() => {
                    if (!orderReference.trim()) setOrderReferenceError(copy.orderReferenceRequired);
                  }}
                  onChange={(event) => {
                    setOrderReference(event.currentTarget.value);
                    setOrderReferenceError("");
                  }}
                />
                <Box>
                  <Input.Label htmlFor={START_DATE_ID} required>
                    {copy.startDate}
                  </Input.Label>
                  <AdminDateInput
                    aria-describedby={startDateError ? START_DATE_ERROR_ID : START_DATE_HINT_ID}
                    aria-invalid={Boolean(startDateError)}
                    disabled={!selectedOption || !suggestedStart}
                    id={START_DATE_ID}
                    required
                    onValueChange={(value) => {
                      setStartDateInput(value);
                      setFormError("");
                    }}
                    pickerLabel={copy.openStartDatePicker}
                    pickerMin={today}
                    value={startDateInput}
                  />
                  {startDateError ? (
                    <Input.Error id={START_DATE_ERROR_ID} role="alert" mt={4}>
                      {startDateError}
                    </Input.Error>
                  ) : (
                    <Input.Description id={START_DATE_HINT_ID} mt={4}>
                      {printEndDate
                        ? t.csaCustomers.schedulePreview
                            .replace("{start}", formatAdminDate(startDate))
                            .replace("{end}", formatAdminDate(printEndDate))
                        : suggestedStart &&
                          copy.suggestedStartDate.replace(
                            "{date}",
                            formatAdminDate(suggestedStart),
                          )}
                    </Input.Description>
                  )}
                </Box>
              </Section>
            </SimpleGrid>
          </>
        )}
      </Stack>
      {review && showConfirmation && (
        <ConfirmationDialog
          busy={saving}
          busyLabel={copy.assigning}
          cancelLabel={copy.cancel}
          confirmDisabled={!formReady || checking}
          confirmLabel={copy.confirmAssignment}
          fallbackFocusRef={formRef}
          returnFocusRef={assignButtonRef}
          onCancel={closeConfirmation}
          onConfirm={assign}
          title={copy.assignmentDialogTitle}
        >
          <RecordDetailFields>
            <RecordDetailField label={copy.customer}>{review.userName}</RecordDetailField>
            <RecordDetailField label={copy.package}>{review.packageName}</RecordDetailField>
            <RecordDetailField label={copy.priceOption}>
              {priceSummary(review.durationMonths, review.monthlyPrice)}
            </RecordDetailField>
            <RecordDetailField label={copy.totalPrice}>
              {formatMembershipMoney(review.totalPrice, locale)}
            </RecordDetailField>
            <RecordDetailField label={copy.orderReference}>
              {review.body.farmbrite_order_reference}
            </RecordDetailField>
            <RecordDetailField label={copy.startDate}>
              {formatAdminDate(review.body.start_date)}
            </RecordDetailField>
            <RecordDetailField label={copy.lastReceiptDate}>
              {formatAdminDate(review.lastReceiptDate)}
            </RecordDetailField>
          </RecordDetailFields>
        </ConfirmationDialog>
      )}
    </>
  );
}
