"use client";

import { Alert, Button, Checkbox, Group, Paper, Stack } from "@mantine/core";
import { DataState, FormField, FormInput, FormSelect } from "@/components/nfv-controls";

import { FormEvent, useEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useToast } from "@/components/toast-provider";
import { api } from "@/lib/client-api";
import { apiErrorFields, requestErrorMessage } from "@/lib/client-error";
import type { MembershipBank, MembershipPaymentSettings } from "@/lib/types";

type FieldErrors = Partial<Record<"bank" | "accountNumber" | "accountName", string>>;

export function MembershipPaymentSettingsForm() {
  const { t } = useAdminI18n();
  const toast = useToast();
  const savingRef = useRef(false);
  const [data, setData] = useState<MembershipPaymentSettings | null>(null);
  const [banks, setBanks] = useState<MembershipBank[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      api<MembershipPaymentSettings>("admin/membership-payment-settings"),
      api<MembershipBank[]>("admin/membership-banks"),
    ])
      .then(([settings, supportedBanks]) => {
        setData(settings);
        setBanks(supportedBanks);
      })
      .catch((caught) =>
        setLoadError(
          caught instanceof Error && caught.message === "membership_bank_directory_unavailable"
            ? t.paymentSettings.banksUnavailable
            : requestErrorMessage(caught, t),
        ),
      );
  }, [t]);

  function validate(current: MembershipPaymentSettings) {
    const next: FieldErrors = {};
    if (!current.bank_bin || !banks?.some((bank) => bank.bin === current.bank_bin))
      next.bank = t.paymentSettings.bankRequired;
    if (!/^\d{6,19}$/.test(current.account_number))
      next.accountNumber = t.paymentSettings.accountNumberRequired;
    if (!current.account_name.trim()) next.accountName = t.paymentSettings.accountNameRequired;
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || savingRef.current || !validate(data)) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await api<MembershipPaymentSettings>("admin/membership-payment-settings", {
        method: "PATCH",
        body: JSON.stringify({
          bank_bin: data.bank_bin,
          bank_name: data.bank_name,
          account_number: data.account_number,
          account_name: data.account_name.trim(),
          direct_transfer_enabled: data.direct_transfer_enabled,
        }),
      });
      setData(saved);
      setErrors({});
      toast(t.paymentSettings.saved);
    } catch (caught) {
      const backendFields = apiErrorFields(caught);
      const backendErrors: FieldErrors = {};
      if (backendFields.bank_bin || backendFields.bank_name)
        backendErrors.bank = t.paymentSettings.bankInvalid;
      if (backendFields.account_number)
        backendErrors.accountNumber = t.paymentSettings.accountNumberRequired;
      if (backendFields.account_name)
        backendErrors.accountName = t.paymentSettings.accountNameRequired;
      if (Object.keys(backendErrors).length) {
        setErrors(backendErrors);
        return;
      }
      toast(requestErrorMessage(caught, t), "error");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (!data || !banks) {
    return (
      <DataState
        kind={loadError ? "error" : "loading"}
        title={loadError || t.paymentSettings.loading}
      />
    );
  }

  return (
    <form noValidate onSubmit={submit}>
      <Stack gap="md" w="100%" maw={760} miw={0}>
        <Alert color="warning" variant="light" role="note">
          {t.paymentSettings.warning}
        </Alert>
        <Paper component="section" aria-label={t.paymentSettings.title} withBorder p="md">
          <Stack gap="md">
            <FormSelect
              id="payment-bank"
              role="combobox"
              label={t.paymentSettings.bank}
              error={errors.bank}
              onChange={(selectedValue) => {
                const bank = banks.find((item) => item.bin === (selectedValue ?? ""));
                setData({ ...data, bank_bin: bank?.bin ?? "", bank_name: bank?.name ?? "" });
                setErrors((current) => ({ ...current, bank: undefined }));
              }}
              value={data.bank_bin}
              data={[
                { value: "", label: t.paymentSettings.chooseBank },
                ...banks.map((bank) => ({
                  value: bank.bin,
                  label: bank.short_name + "—" + bank.name,
                })),
              ]}
            />
            <FormField label={t.paymentSettings.accountNumber} error={errors.accountNumber}>
              <FormInput
                id="payment-account-number"
                inputMode="numeric"
                onChange={(event) => setData({ ...data, account_number: event.target.value })}
                value={data.account_number}
              />
            </FormField>
            <FormField label={t.paymentSettings.accountName} error={errors.accountName}>
              <FormInput
                id="payment-account-name"
                onChange={(event) => setData({ ...data, account_name: event.target.value })}
                value={data.account_name}
              />
            </FormField>
            <Checkbox
              checked={data.direct_transfer_enabled}
              onChange={(event) =>
                setData({ ...data, direct_transfer_enabled: event.target.checked })
              }
              label={t.paymentSettings.directTransfer}
            />
          </Stack>
        </Paper>
        <Group justify="flex-end">
          <Button disabled={saving} loading={saving} type="submit">
            {saving ? t.paymentSettings.saving : t.paymentSettings.save}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
