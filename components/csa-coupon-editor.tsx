"use client";
import { Alert, Button, Group, Input, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { AdminDateTimeInput } from "@/components/admin-date-time-input";
import { adminDateInputToIso } from "@/lib/admin-date";
import { isoToAdminDateTime, type AdminDateTimeValue } from "@/lib/admin-date-time";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminMoneyInput } from "@/components/admin-money-input";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { AdminQuantityInput } from "@/components/admin-quantity-input";
import {
  DataState,
  FormField,
  FormInput,
  FormSelect,
  Section,
  Status,
} from "@/components/nfv-controls";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { api } from "@/lib/client-api";
import {
  COUPON_CODE_MAX_LENGTH,
  couponDateTimeToApi,
  applicationScopes,
  couponErrorMessage,
  requireAdminCoupon,
  type AdminCoupon,
  type CouponDiscountType,
  type CouponApplicationScope,
} from "@/lib/csa-coupons";
import { PageHeading } from "@/components/page-heading";
import { RecoveryAlert } from "@/components/recovery-alert";
import { formatDecimalInput, parsePositiveInteger } from "@/lib/numeric-input";
import { isProtectedDataError, type ClientApiError } from "@/lib/client-error";
import { useNumericInputHandlers } from "@/lib/use-numeric-input-handlers";

type Draft = {
  application_scope: CouponApplicationScope;
  code: string;
  discount_type: CouponDiscountType;
  discount_value: string;
  maximum_discount_amount: string;
  usage_limit: string;
  starts_at: AdminDateTimeValue;
  expires_at: AdminDateTimeValue;
  minimum_amount: string;
};

const endOfDay = "23:59";

function expiryForCreate(date: string, time: string) {
  if (time !== endOfDay) return couponDateTimeToApi(`${date}T${time}`);
  // The API excludes the expiry instant. Include the entire last minute of the selected day.
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + 1);
  return couponDateTimeToApi(`${next.toISOString().split("T")[0]}T00:00`);
}

const emptyDraft: Draft = {
  application_scope: "csa",
  code: "",
  discount_type: "percent",
  discount_value: "",
  maximum_discount_amount: "",
  usage_limit: "1",
  starts_at: { date: "", time: "00:00" },
  expires_at: { date: "", time: endOfDay },
  minimum_amount: "",
};

function draftFromCoupon(coupon: AdminCoupon): Draft {
  return {
    application_scope: coupon.application_scope ?? "csa",
    code: coupon.code,
    discount_type: coupon.discount_type,
    discount_value: formatDecimalInput(coupon.discount_value),
    maximum_discount_amount: formatDecimalInput(coupon.maximum_discount_amount ?? ""),
    minimum_amount: formatDecimalInput(coupon.minimum_amount ?? ""),
    usage_limit: String(coupon.usage_limit),
    starts_at: isoToAdminDateTime(coupon.starts_at),
    expires_at: isoToAdminDateTime(coupon.expires_at),
  };
}

function parsePercentHundredths(value: string): bigint | null {
  const match = /^(\d*)(?:\.(\d{0,2}))?$/u.exec(value);
  if (!match) return null;
  const whole = match[1] ? BigInt(match[1]) : 0n;
  const fraction = BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  return whole * 100n + fraction;
}

export function CSACouponEditor({ couponId }: { couponId?: string }) {
  return <CouponRecord key={couponId ?? "new"} couponId={couponId} />;
}

function CouponRecord({ couponId }: { couponId?: string }) {
  const router = useRouter();
  const scope = useAdminRecordScope(couponId ?? "new-voucher");
  const { t } = useAdminI18n();
  const copy = t.csaCoupons;
  const busyRef = useRef(false);
  const savedId = useRef<string | null>(couponId ?? null);
  const [coupon, setCoupon] = useState<AdminCoupon | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [loading, setLoading] = useState(Boolean(couponId));
  const [loadError, setLoadError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsReload, setNeedsReload] = useState(false);
  const pendingLimit = useRef<string | undefined>(undefined);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const retire = useCallback(
    (caught: unknown) => {
      if (!isProtectedDataError(caught) && (caught as ClientApiError | null)?.status !== 404)
        return false;
      scope.retire();
      pendingLimit.current = undefined;
      setNeedsReload(false);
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
        const next = draftFromCoupon(latest);
        if (pendingLimit.current !== undefined) next.usage_limit = pendingLimit.current;
        pendingLimit.current = undefined;
        setDraft(next);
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
  }

  const percentInputHandlers = useNumericInputHandlers({
    display: draft.discount_value,
    invalidCharacter: /[^0-9.]/u,
    isValidValue: (value) => parsePercentHundredths(value) !== null,
    onValueChange: (value) => update("discount_value", value),
  });

  // The current API exposes no historical-use/editability flag. A zero count
  // can mean all uses were returned, so existing economics stay read-only.
  const locked = Boolean(coupon || savedId.current);

  const startDate = adminDateInputToIso(draft.starts_at.date);
  const endDate = adminDateInputToIso(draft.expires_at.date);
  const start = startDate && couponDateTimeToApi(`${startDate}T${draft.starts_at.time}`);
  const end = !locked && endDate ? expiryForCreate(endDate, draft.expires_at.time) : null;

  function getValidationErrors() {
    const errors: Partial<Record<keyof Draft, string>> = {};
    if (parsePositiveInteger(draft.usage_limit).error) errors.usage_limit = copy.numberInvalid;
    else if (coupon && Number(draft.usage_limit) < coupon.used_count)
      errors.usage_limit = copy.usageLimitBelowUsed;
    if (locked) return errors;
    if (!/^[A-Z0-9][A-Z0-9_-]{0,63}$/u.test(draft.code.trim().toUpperCase()))
      errors.code = copy.errors.coupon_invalid;
    if (draft.discount_type === "percent") {
      const scaled = parsePercentHundredths(draft.discount_value);
      if (scaled === null || scaled === 0n || scaled > 10000n)
        errors.discount_value = copy.valueInvalid;
    } else if (!/^[1-9]\d*$/u.test(draft.discount_value)) {
      errors.discount_value = copy.valueInvalid;
    }
    if (draft.minimum_amount && !/^[1-9]\d*$/u.test(draft.minimum_amount))
      errors.minimum_amount = copy.numberInvalid;
    if (draft.maximum_discount_amount && !/^[1-9]\d*$/u.test(draft.maximum_discount_amount))
      errors.maximum_discount_amount = copy.numberInvalid;
    if (!start) errors.starts_at = copy.dateInvalid;
    if (!end) errors.expires_at = copy.dateInvalid;
    if (startDate && endDate && endDate < startDate) errors.expires_at = copy.dateOrderInvalid;
    else if (start && end && Date.parse(end) <= Date.parse(start))
      errors.expires_at = copy.dateRangeInvalid;
    return errors;
  }

  const fieldErrors = getValidationErrors();
  const pending = busy || needsReload;
  const limitChanged = coupon !== null && Number(draft.usage_limit) !== coupon.usage_limit;
  const canSave =
    !pending && !loadError && Object.keys(fieldErrors).length === 0 && (!coupon || limitChanged);

  // Empty required fields block saving without showing errors on the initial form.
  const startError =
    draft.starts_at.date.length === 10 || !draft.starts_at.time ? fieldErrors.starts_at : undefined;
  const endError =
    draft.expires_at.date.length === 10 || !draft.expires_at.time
      ? fieldErrors.expires_at
      : undefined;
  const discountError = draft.discount_value ? fieldErrors.discount_value : undefined;

  function payload() {
    return {
      application_scope: draft.application_scope,
      code: draft.code.trim().toUpperCase(),
      discount_type: draft.discount_type,
      discount_value: draft.discount_value,
      usage_limit: Number(draft.usage_limit),
      starts_at: start,
      expires_at: end,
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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) void writeCoupon("save");
  }

  async function writeCoupon(action: "save" | "activate" | "deactivate") {
    const current = scope.capture();
    if (!current() || busyRef.current || needsReload || loadError) return;
    const id = savedId.current;
    const changingStatus = action !== "save";
    if (changingStatus && !coupon) return;
    busyRef.current = true;
    setBusy(true);
    setSubmitError("");
    try {
      const path = id ? `admin/vouchers/${id}` : "admin/vouchers";
      const saved = await api<AdminCoupon>(changingStatus ? `${path}/${action}` : path, {
        method: id && !changingStatus ? "PATCH" : "POST",
        body: JSON.stringify(
          changingStatus ? {} : id ? { usage_limit: Number(draft.usage_limit) } : payload(),
        ),
      });
      if (!current()) return;
      savedId.current = requireAdminCoupon(saved, id ?? undefined).id;
      // A status change must not discard an unsaved limit, including on a reload retry.
      pendingLimit.current = changingStatus && limitChanged ? draft.usage_limit : undefined;
      setConfirmDeactivate(false);
      setNeedsReload(true);
      await reload();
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

  const headingTitle = couponId ? copy.editTitle : copy.createTitle;
  const header = <PageHeading title={headingTitle} visuallyHiddenTitle />;

  if (loading)
    return (
      <>
        {header}
        <DataState kind="loading" title={copy.loading} />
      </>
    );
  if (savedId.current && !coupon && loadError && !needsReload)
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

  const settingsDisabled = locked || pending;
  return (
    <Stack gap="md" w="100%" miw={0}>
      {header}
      {needsReload && loadError && (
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
          <Section
            title={copy.information}
            actions={
              coupon && (
                <>
                  <Status
                    domain="voucher"
                    status={coupon.status}
                    label={copy.statuses[coupon.status]}
                  />
                  {coupon.is_active ? (
                    <Button
                      color="danger"
                      variant="light"
                      disabled={pending}
                      onClick={() => setConfirmDeactivate(true)}
                      type="button"
                    >
                      {copy.deactivate}
                    </Button>
                  ) : (
                    <Button
                      variant="default"
                      disabled={pending}
                      onClick={() => void writeCoupon("activate")}
                      type="button"
                    >
                      {copy.activate}
                    </Button>
                  )}
                </>
              )
            }
          >
            <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="md">
              <FormField label={`${copy.code} *`} error={draft.code ? fieldErrors.code : undefined}>
                <FormInput
                  id="coupon-code"
                  disabled={settingsDisabled}
                  maxLength={COUPON_CODE_MAX_LENGTH}
                  title={draft.code || undefined}
                  type="text"
                  value={draft.code}
                  onChange={(event) => update("code", event.target.value.toUpperCase())}
                />
              </FormField>
              <FormSelect
                label={`${copy.applicationScope} *`}
                id="coupon-scope"
                value={draft.application_scope}
                disabled={settingsDisabled}
                onChange={(value) => update("application_scope", value as CouponApplicationScope)}
                data={applicationScopes.map((value) => ({
                  value,
                  label: copy.applicationScopes[value],
                }))}
              />
              <AdminQuantityInput
                label={`${copy.usageLimit} *`}
                error={fieldErrors.usage_limit}
                errorProps={{ id: "coupon-limit-error", role: "alert" }}
                disabled={pending}
                description={
                  coupon ? copy.usageCount.replace("{count}", String(coupon.used_count)) : undefined
                }
                inputWrapperOrder={["label", "input", "description", "error"]}
                id="coupon-limit"
                onValueChange={(value) => update("usage_limit", value)}
                value={draft.usage_limit}
              />
            </SimpleGrid>
          </Section>
          <Section title={copy.offer}>
            <SimpleGrid
              cols={{ base: 1, sm: 2, md: draft.discount_type === "percent" ? 2 : 3 }}
              spacing="md"
            >
              <FormSelect
                label={`${copy.discountType} *`}
                id="coupon-type"
                disabled={settingsDisabled}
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
                  disabled={settingsDisabled}
                  id="coupon-value"
                  value={draft.discount_value}
                  error={discountError}
                  errorProps={{ role: "alert" }}
                  onValueChange={(value) => update("discount_value", value)}
                />
              ) : (
                <TextInput
                  {...percentInputHandlers}
                  label={`${copy.discountValue} *`}
                  error={discountError}
                  errorProps={{ role: "alert" }}
                  disabled={settingsDisabled}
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
                  disabled={settingsDisabled}
                  id="coupon-maximum-discount"
                  value={draft.maximum_discount_amount}
                  error={fieldErrors.maximum_discount_amount}
                  errorProps={{ role: "alert" }}
                  onValueChange={(value) => update("maximum_discount_amount", value)}
                />
              )}
              <AdminMoneyInput
                label={copy.minimumAmount}
                disabled={settingsDisabled}
                id="coupon-minimum"
                value={draft.minimum_amount}
                error={fieldErrors.minimum_amount}
                errorProps={{ role: "alert" }}
                onValueChange={(value) => update("minimum_amount", value)}
              />
            </SimpleGrid>
          </Section>
          <Section title={copy.validity} description={copy.timeZone}>
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
              <Input.Wrapper id="coupon-start" label={copy.startsAt} required error={startError}>
                <AdminDateTimeInput
                  id="coupon-start"
                  required
                  disabled={settingsDisabled}
                  value={draft.starts_at}
                  pickerLabel={copy.startPicker}
                  timeLabel={copy.startTime}
                  invalid={Boolean(startError)}
                  describedBy={startError ? "coupon-start-error" : undefined}
                  onValueChange={(value) => update("starts_at", value)}
                />
              </Input.Wrapper>
              <Input.Wrapper
                id="coupon-end"
                label={copy.expiresAt}
                required
                error={endError}
                description={
                  !locked && draft.expires_at.time === endOfDay ? copy.inclusiveEnd : undefined
                }
                inputWrapperOrder={["label", "input", "description", "error"]}
              >
                <AdminDateTimeInput
                  id="coupon-end"
                  required
                  disabled={settingsDisabled}
                  value={draft.expires_at}
                  pickerLabel={copy.endPicker}
                  timeLabel={copy.endTime}
                  min={startDate ?? undefined}
                  invalid={Boolean(endError)}
                  describedBy={endError ? "coupon-end-error" : undefined}
                  onValueChange={(value) => update("expires_at", value)}
                />
              </Input.Wrapper>
            </SimpleGrid>
          </Section>
          <Group gap="sm" justify="flex-end">
            <Button
              variant="default"
              disabled={busy}
              onClick={() => router.push("/csa-coupons")}
              type="button"
            >
              {copy.cancel}
            </Button>
            <Button loading={busy} disabled={!canSave} type="submit">
              {busy ? copy.saving : coupon ? copy.saveChanges : copy.save}
            </Button>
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
          onConfirm={() => void writeCoupon("deactivate")}
          title={copy.deactivate}
        >
          <Text size="sm">{copy.confirmDeactivate}</Text>
        </ConfirmationDialog>
      )}
    </Stack>
  );
}
