"use client";
import { Alert, Button, Group, Paper, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminMoneyInput } from "@/components/admin-money-input";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { DataState, FormField, FormInput, FormSelect, Status } from "@/components/nfv-controls";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { api } from "@/lib/client-api";
import {
  couponDateTimeInput,
  couponDateTimeToApi,
  couponErrorMessage,
  requireAdminCoupon,
  type AdminCoupon,
  type CouponDiscountType,
  type CouponApplicationScope,
} from "@/lib/csa-coupons";
import { PageHeading } from "@/components/page-heading";
import { RecoveryAlert } from "@/components/recovery-alert";
import { parsePositiveInteger } from "@/lib/numeric-input";
import { isProtectedDataError, type ClientApiError } from "@/lib/client-error";
import { useNumericInputHandlers } from "@/lib/use-numeric-input-handlers";

type Draft = {
  application_scope: CouponApplicationScope;
  code: string;
  discount_type: CouponDiscountType;
  discount_value: string;
  maximum_discount_amount: string;
  usage_limit: string;
  starts_at: string;
  expires_at: string;
  minimum_amount: string;
};

const emptyDraft: Draft = {
  application_scope: "csa",
  code: "",
  discount_type: "percent",
  discount_value: "",
  maximum_discount_amount: "",
  usage_limit: "1",
  starts_at: "",
  expires_at: "",
  minimum_amount: "",
};

function draftFromCoupon(coupon: AdminCoupon): Draft {
  return {
    application_scope: coupon.application_scope ?? "csa",
    code: coupon.code,
    discount_type: coupon.discount_type,
    discount_value: coupon.discount_value.replace(/\.0+$/u, ""),
    maximum_discount_amount: coupon.maximum_discount_amount ?? "",
    usage_limit: String(coupon.usage_limit),
    starts_at: couponDateTimeInput(coupon.starts_at),
    expires_at: couponDateTimeInput(coupon.expires_at, { end: true }),
    minimum_amount: coupon.minimum_amount ?? "",
  };
}

function parsePercentHundredths(value: string): bigint | null {
  const match = /^(\d*)(?:\.(\d{0,2}))?$/u.exec(value);
  if (!match) return null;
  const whole = match[1] ? BigInt(match[1]) : 0n;
  const fraction = BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  return whole * 100n + fraction;
}

function timestampForPayload(value: string, previous?: string, end = false) {
  if (previous && value === couponDateTimeInput(previous, { end })) return previous;
  return couponDateTimeToApi(value);
}

export function CSACouponEditor({ couponId }: { couponId?: string }) {
  return <CouponRecord key={couponId ?? "new"} couponId={couponId} />;
}

function CouponRecord({ couponId }: { couponId?: string }) {
  const router = useRouter();
  const scope = useAdminRecordScope(couponId ?? "new-voucher");
  const { locale, t } = useAdminI18n();
  const copy = t.csaCoupons;
  const busyRef = useRef(false);
  const savedId = useRef<string | null>(couponId ?? null);
  const [coupon, setCoupon] = useState<AdminCoupon | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [loading, setLoading] = useState(Boolean(couponId));
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const retire = useCallback(
    (caught: unknown) => {
      if (!isProtectedDataError(caught) && (caught as ClientApiError | null)?.status !== 404)
        return false;
      scope.retire();
      setCoupon(null);
      setDraft(emptyDraft);
      setConfirmDeactivate(false);
      setLoadError(couponErrorMessage(caught, t));
      setLoading(false);
      busyRef.current = false;
      setBusy(false);
      return true;
    },
    [scope, t],
  );
  const reload = useCallback(async () => {
    const { signal, current } = scope.beginRead();
    setLoadError("");
    try {
      const id = savedId.current;
      const latest = id
        ? requireAdminCoupon(await api<AdminCoupon>(`admin/vouchers/${id}`, { signal }), id)
        : null;
      if (!current()) return;
      if (latest) {
        setCoupon(latest);
        setDraft(draftFromCoupon(latest));
      }
      setNeedsReload(false);
      setSubmitError("");
      if (!couponId && latest) router.replace(`/csa-coupons/${latest.id}`);
    } catch (error) {
      if (current() && !retire(error)) setLoadError(couponErrorMessage(error, t));
    } finally {
      if (current()) setLoading(false);
    }
  }, [couponId, retire, router, scope, t]);

  const initialLoad = useRef(reload);
  useEffect(() => {
    void initialLoad.current();
  }, []);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => ({ ...current, [key]: "" }));
  }

  const percentInputHandlers = useNumericInputHandlers({
    display: draft.discount_value,
    invalidCharacter: /[^0-9.]/u,
    isValidValue: (value) => parsePercentHundredths(value) !== null,
    onValueChange: (value) => {
      update("discount_value", value);
      if ((parsePercentHundredths(value) ?? 0n) > 10000n) {
        setFieldErrors((current) => ({ ...current, discount_value: copy.valueInvalid }));
      }
    },
  });

  const used = Boolean(coupon?.used_count);
  // The current API exposes no historical-use/editability flag. A zero count
  // can mean all uses were returned, so existing economics stay read-only.
  const locked = Boolean(coupon || savedId.current);

  function getValidationErrors(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!/^[A-Z0-9][A-Z0-9_-]{0,63}$/u.test(draft.code.trim().toUpperCase()))
      errors.code = copy.errors.coupon_invalid;
    if (draft.discount_type === "percent") {
      const scaled = parsePercentHundredths(draft.discount_value);
      if (scaled === null || scaled === 0n || scaled > 10000n)
        errors.discount_value = copy.valueInvalid;
    } else if (!/^[1-9]\d*$/u.test(draft.discount_value)) {
      errors.discount_value = copy.valueInvalid;
    }
    if (parsePositiveInteger(draft.usage_limit).error) errors.usage_limit = copy.numberInvalid;
    else if (used && Number(draft.usage_limit) < (coupon?.used_count ?? 0))
      errors.usage_limit = copy.usageLimitBelowUsed;
    if (draft.minimum_amount && !/^[1-9]\d*$/u.test(draft.minimum_amount))
      errors.minimum_amount = copy.numberInvalid;
    if (draft.maximum_discount_amount && !/^[1-9]\d*$/u.test(draft.maximum_discount_amount))
      errors.maximum_discount_amount = copy.numberInvalid;
    if (draft.discount_type !== "percent" && draft.maximum_discount_amount)
      errors.maximum_discount_amount = copy.valueInvalid;
    const start = timestampForPayload(draft.starts_at, coupon?.starts_at);
    const end = timestampForPayload(draft.expires_at, coupon?.expires_at, true);
    if (!start) errors.starts_at = copy.dateInvalid;
    if (!end) errors.expires_at = copy.dateInvalid;
    const startDate = draft.starts_at.slice(0, 10);
    const endDate = draft.expires_at.slice(0, 10);
    if (startDate && endDate && endDate < startDate) errors.expires_at = copy.dateOrderInvalid;
    else if (start && end && Date.parse(end) <= Date.parse(start))
      errors.expires_at = copy.dateRangeInvalid;
    return errors;
  }

  const validationErrors = getValidationErrors();
  const formIsValid = Object.keys(validationErrors).length === 0;
  const visibleEndError =
    fieldErrors.expires_at ||
    (timestampForPayload(draft.starts_at) && timestampForPayload(draft.expires_at)
      ? validationErrors.expires_at
      : "");
  const visibleUsageLimitError =
    fieldErrors.usage_limit || (used ? validationErrors.usage_limit : "");

  function focusFirstError(errors: Record<string, string>) {
    const first = Object.keys(errors)[0];
    const targetId = {
      code: "coupon-code",
      discount_value: "coupon-value",
      usage_limit: "coupon-limit",
      maximum_discount_amount: "coupon-maximum-discount",
      starts_at: "coupon-start",
      expires_at: "coupon-end",
    }[first];
    if (targetId) document.getElementById(targetId)?.focus();
  }

  function payload() {
    return {
      application_scope: draft.application_scope,
      code: draft.code.trim().toUpperCase(),
      discount_type: draft.discount_type,
      discount_value: draft.discount_value,
      usage_limit: Number(draft.usage_limit),
      starts_at: timestampForPayload(draft.starts_at, coupon?.starts_at),
      expires_at: timestampForPayload(draft.expires_at, coupon?.expires_at, true),
      minimum_amount: draft.minimum_amount || null,
      maximum_discount_amount:
        draft.discount_type === "percent" ? draft.maximum_discount_amount || null : null,
      ...(draft.application_scope === "store"
        ? {}
        : {
            package_ids: [],
            price_option_ids: [],
            payment_types: [],
            installment_counts: [],
          }),
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = getValidationErrors();
    setFieldErrors(errors);
    const current = scope.capture();
    if (!current() || busyRef.current || loadError || Object.keys(errors).length) {
      focusFirstError(errors);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setSubmitError("");
    try {
      const saved = await api<AdminCoupon>(
        savedId.current ? `admin/vouchers/${savedId.current}` : "admin/vouchers",
        {
          method: savedId.current ? "PATCH" : "POST",
          body: JSON.stringify(locked ? { usage_limit: Number(draft.usage_limit) } : payload()),
        },
      );
      if (!current()) return;
      savedId.current = requireAdminCoupon(saved, savedId.current ?? undefined).id;
      setNeedsReload(true);
      try {
        const { signal, current: reading } = scope.beginRead();
        const latest = requireAdminCoupon(
          await api<AdminCoupon>(`admin/vouchers/${saved.id}`, { signal }),
          saved.id,
        );
        if (!reading()) return;
        setCoupon(latest);
        setDraft(draftFromCoupon(latest));
        setNeedsReload(false);
        if (!couponId) router.replace(`/csa-coupons/${saved.id}`);
      } catch (caught) {
        if (current() && !retire(caught)) setSubmitError(copy.reloadFailed);
      }
    } catch (error) {
      if (current() && !retire(error)) setSubmitError(couponErrorMessage(error, t));
    } finally {
      if (current()) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  async function deactivate() {
    const current = scope.capture();
    if (!current() || !coupon || busyRef.current || loadError) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const saved = await api<AdminCoupon>(`admin/vouchers/${coupon.id}/deactivate`, {
        method: "POST",
        body: "{}",
      });
      if (!current()) return;
      requireAdminCoupon(saved, coupon.id);
      setConfirmDeactivate(false);
      setNeedsReload(true);
      try {
        const { signal, current: reading } = scope.beginRead();
        const latest = requireAdminCoupon(
          await api<AdminCoupon>(`admin/vouchers/${coupon.id}`, { signal }),
          coupon.id,
        );
        if (!reading()) return;
        setCoupon(latest);
        setDraft(draftFromCoupon(latest));
        setNeedsReload(false);
      } catch (caught) {
        if (current() && !retire(caught)) setSubmitError(copy.reloadFailed);
      }
    } catch (error) {
      if (current() && !retire(error)) {
        setSubmitError(couponErrorMessage(error, t));
        setConfirmDeactivate(false);
      }
    } finally {
      if (current()) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  async function activate() {
    const current = scope.capture();
    if (!current() || !coupon || busyRef.current || loadError) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const saved = await api<AdminCoupon>(`admin/vouchers/${coupon.id}/activate`, {
        method: "POST",
        body: "{}",
      });
      if (!current()) return;
      requireAdminCoupon(saved, coupon.id);
      setNeedsReload(true);
      await reload();
    } catch (error) {
      if (current() && !retire(error)) setSubmitError(couponErrorMessage(error, t));
    } finally {
      if (current()) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  const headingTitle = couponId ? copy.editTitle : copy.createTitle;
  const header = <PageHeading title={headingTitle} visuallyHiddenTitle />;

  if (loading)
    return (
      <>
        {header}
        <DataState kind="loading" title={copy.loading} />
      </>
    );
  if (couponId && !coupon && loadError)
    return (
      <>
        {header}
        <DataState
          kind="error"
          title={loadError}
          action={{ label: copy.retry, onClick: () => void reload() }}
        />
      </>
    );

  return (
    <Stack gap="md" w="100%" maw={760} miw={0}>
      {header}
      {locked && (
        <Alert color="warning" role="note">
          {used ? copy.readOnly : copy.historyUnknown}
        </Alert>
      )}
      {needsReload && (
        <RecoveryAlert
          message={copy.reloadFailed}
          retryLabel={copy.retry}
          onRetry={() => void reload()}
          loading={busy}
        />
      )}
      {loadError && !needsReload && (
        <Alert color="danger" role="alert">
          {loadError}
        </Alert>
      )}
      {submitError && !needsReload && (
        <Alert color="danger" role="alert">
          {submitError}
        </Alert>
      )}
      <form aria-busy={busy || loading} noValidate onSubmit={submit}>
        <Stack gap="md">
          <Paper withBorder p="md">
            <Stack gap="md">
              {coupon && (
                <Group justify="flex-end">
                  <Status
                    domain="voucher"
                    status={coupon.status}
                    label={copy.statuses[coupon.status]}
                  />
                </Group>
              )}
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <FormSelect
                  label={`${copy.applicationScope} *`}
                  id="coupon-scope"
                  value={draft.application_scope}
                  disabled={locked || busy}
                  onChange={(value) => {
                    const scope = value as CouponApplicationScope;
                    setDraft((current) => ({ ...current, application_scope: scope }));
                    setFieldErrors({});
                  }}
                  data={Array.from(
                    new Set<CouponApplicationScope>(["csa", draft.application_scope]),
                  ).map((value) => ({ value, label: copy.applicationScopes[value] }))}
                />
                <FormField label={`${copy.code} *`} error={fieldErrors.code}>
                  <FormInput
                    id="coupon-code"
                    disabled={busy}
                    maxLength={64}
                    readOnly={locked}
                    type="text"
                    value={draft.code}
                    onChange={(event) => update("code", event.target.value.toUpperCase())}
                  />
                </FormField>
                <FormSelect
                  label={`${copy.discountType} *`}
                  id="coupon-type"
                  disabled={locked || busy}
                  onChange={(value) => {
                    update("discount_type", value as CouponDiscountType);
                    update("discount_value", "");
                    update("maximum_discount_amount", "");
                  }}
                  value={draft.discount_type}
                  data={[
                    { value: "percent", label: copy.types.percent },
                    { value: "fixed", label: copy.types.fixed },
                  ]}
                />
                {draft.discount_type === "fixed" ? (
                  <AdminMoneyInput
                    label={`${copy.discountValue} *`}
                    disabled={locked || busy}
                    id="coupon-value"
                    value={draft.discount_value}
                    error={fieldErrors.discount_value || undefined}
                    errorProps={{ role: "alert" }}
                    onValueChange={(value) => update("discount_value", value)}
                  />
                ) : (
                  <TextInput
                    {...percentInputHandlers}
                    label={`${copy.discountValue} *`}
                    error={fieldErrors.discount_value || undefined}
                    errorProps={{ role: "alert" }}
                    disabled={locked || busy}
                    id="coupon-value"
                    inputMode="decimal"
                    type="text"
                    value={draft.discount_value}
                    rightSection={
                      <Text span size="sm" c="dimmed" aria-hidden>
                        %
                      </Text>
                    }
                    rightSectionPointerEvents="none"
                  />
                )}
                {draft.discount_type === "percent" && (
                  <AdminMoneyInput
                    label={copy.maximumDiscountAmount}
                    disabled={locked || busy}
                    id="coupon-maximum-discount"
                    value={draft.maximum_discount_amount}
                    error={fieldErrors.maximum_discount_amount || undefined}
                    errorProps={{ role: "alert" }}
                    onValueChange={(value) => update("maximum_discount_amount", value)}
                  />
                )}
                <AdminQuantityInput
                  label={`${copy.usageLimit} *`}
                  error={visibleUsageLimitError || undefined}
                  errorProps={{ id: "coupon-limit-error", role: "alert" }}
                  disabled={busy}
                  id="coupon-limit"
                  onValueChange={(value) => update("usage_limit", value)}
                  value={draft.usage_limit}
                />
                <AdminMoneyInput
                  label={copy.minimumAmount}
                  disabled={locked || busy}
                  id="coupon-minimum"
                  value={draft.minimum_amount}
                  error={fieldErrors.minimum_amount || undefined}
                  errorProps={{ role: "alert" }}
                  onValueChange={(value) => update("minimum_amount", value)}
                />
              </SimpleGrid>
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <FormField label={`${copy.startsAt} *`} error={fieldErrors.starts_at}>
                  <FormInput
                    disabled={locked || busy}
                    id="coupon-start"
                    lang={locale}
                    onChange={(event) => update("starts_at", event.target.value)}
                    step={60}
                    type="datetime-local"
                    value={draft.starts_at}
                  />
                </FormField>
                <FormField label={`${copy.expiresAt} *`} error={visibleEndError}>
                  <FormInput
                    disabled={locked || busy}
                    id="coupon-end"
                    lang={locale}
                    min={draft.starts_at || undefined}
                    onChange={(event) => update("expires_at", event.target.value)}
                    step={60}
                    type="datetime-local"
                    value={draft.expires_at}
                  />
                </FormField>
              </SimpleGrid>
              <Text size="sm" c="dimmed">
                {copy.timeZone}
              </Text>
            </Stack>
          </Paper>
          <Group justify="space-between" gap="sm">
            {coupon &&
              (coupon.is_active ? (
                <Button
                  color="danger"
                  variant="light"
                  disabled={busy || needsReload}
                  onClick={() => setConfirmDeactivate(true)}
                  type="button"
                >
                  {copy.deactivate}
                </Button>
              ) : (
                <Button
                  variant="default"
                  disabled={busy || needsReload}
                  onClick={() => void activate()}
                  type="button"
                >
                  {copy.activate}
                </Button>
              ))}
            <Group gap="sm" ml="auto">
              <Button
                variant="default"
                disabled={busy}
                onClick={() => router.push("/csa-coupons")}
                type="button"
              >
                {copy.cancel}
              </Button>
              <Button
                loading={busy}
                disabled={busy || needsReload || loading || !formIsValid}
                type="submit"
              >
                {busy ? copy.saving : coupon ? copy.saveChanges : copy.save}
              </Button>
            </Group>
          </Group>
        </Stack>
      </form>
      {confirmDeactivate && (
        <ConfirmationDialog
          busy={busy}
          busyLabel={copy.saving}
          cancelLabel={copy.cancel}
          confirmLabel={copy.deactivate}
          danger
          onCancel={() => setConfirmDeactivate(false)}
          onConfirm={() => void deactivate()}
          title={copy.deactivate}
        >
          <Text size="sm">{copy.confirmDeactivate}</Text>
        </ConfirmationDialog>
      )}
    </Stack>
  );
}
