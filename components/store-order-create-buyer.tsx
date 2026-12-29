"use client";

import {
  Button,
  Checkbox,
  Divider,
  Group,
  Radio,
  Skeleton,
  Stack,
  Text,
  Title,
  VisuallyHidden,
} from "@mantine/core";
import { useId, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import type { useAddressFields } from "@/components/address-fields";
import { UserPicker } from "@/components/admin-user-picker";
import { GuestAccountDialog } from "@/components/guest-account-dialog";
import { GuestContactPicker } from "@/components/guest-contact-picker";
import { GuestDetailFields } from "@/components/guest-detail-fields";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { RecoveryAlert } from "@/components/recovery-alert";
import type { StoreOrderGuest, StoreOrderInitialStatus } from "@/lib/admin-store-order-api";
import { guestMistakeText, type BuyerFieldErrors } from "@/lib/store-order-field-errors";
import { useAdminUserDetail } from "@/lib/admin-users-query";
import { requestErrorMessage } from "@/lib/client-error";
import { guestContactsCopy } from "@/lib/guest-contacts-copy";
import { useSavedGuest } from "@/lib/guest-contacts-query";
import { formatVietnamPhone, normalizeVietnamPhone, type EditablePhone } from "@/lib/phone-number";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import {
  editableStoreOrderGuest,
  storeOrderGuestPayload,
  type GuestIssues,
  type OrderBuyerType,
} from "@/lib/store-order-draft";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import type { UserShippingAddress } from "@/lib/types";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";

const buyerCopy = {
  vi: {
    buyerType: "Loại người nhận",
    user: "User hệ thống",
    guest: "Khách vãng lai",
    ineligible: "Tài khoản này không đủ điều kiện đặt hàng.",
    addressMissing: "Tài khoản chưa có địa chỉ và tên người nhận hợp lệ.",
  },
  en: {
    buyerType: "Recipient type",
    user: "System user",
    guest: "Guest",
    ineligible: "This account is ineligible to place orders.",
    addressMissing: "This account needs a valid recipient name and shipping address.",
  },
} as const;

type GuestDetailsChange = Partial<Omit<StoreOrderGuest, "phone_number">>;

export function useStoreOrderBuyer(userId: string | null) {
  const { locale } = useAdminI18n();
  const query = useAdminUserDetail(userId, locale);
  const user = query.data?.data;
  const address = user?.shipping_address ?? null;
  let issue: "ineligible" | "address_missing" | "phone_invalid" | null = null;
  if (user) {
    if (user.status !== "active") issue = "ineligible";
    else if (
      !address ||
      address.recipient_name === "—" ||
      ![address.recipient_name, address.province_code, address.ward_code, address.address].every(
        (value) => value.trim(),
      )
    )
      issue = "address_missing";
    else if (!normalizeVietnamPhone(address.phone_number)) issue = "phone_invalid";
  }

  return {
    address,
    userName: user?.name,
    eligible: Boolean(user && !issue && !query.error && !query.accessDenied),
    /** Nothing is known of the chosen account yet, also after a failed or offline read. */
    unread: Boolean(userId && !user),
    loading: Boolean(userId && !user && query.isFetching),
    refreshing: query.isFetching,
    issue,
    error: query.error,
    accessDenied: query.accessDenied,
    waitingForConnection: query.waitingForConnection,
    refetch: query.refetch,
  };
}

export function StoreOrderBuyerFields({
  status,
  buyerType,
  onBuyerTypeChange,
  userId,
  onUserChange,
  guest,
  guestAddress,
  onGuestChange,
  guestPhoneEntry,
  onGuestPhoneChange,
  saveGuest,
  onSaveGuestChange,
  publicOrigin,
  onAccount,
  lookup,
  disabled = false,
  errors = {},
}: {
  status: StoreOrderInitialStatus;
  buyerType: OrderBuyerType;
  onBuyerTypeChange: (type: OrderBuyerType) => void;
  userId: string | null;
  onUserChange: (userId: string | null) => void;
  guest: StoreOrderGuest;
  guestAddress: ReturnType<typeof useAddressFields>;
  onGuestChange: (change: GuestDetailsChange) => void;
  guestPhoneEntry: EditablePhone["entry"];
  onGuestPhoneChange: (phone: EditablePhone) => void;
  saveGuest: boolean;
  onSaveGuestChange: (save: boolean) => void;
  /** The website a new customer signs in to; `null` leaves it out of their message. */
  publicOrigin: string | null;
  /** The saved guest now buys with this account. */
  onAccount: (userId: string) => void;
  lookup: ReturnType<typeof useStoreOrderBuyer>;
  disabled?: boolean;
  errors?: BuyerFieldErrors;
}) {
  const { locale, t } = useAdminI18n();
  const copy = buyerCopy[locale];
  const userRadio = useRef<HTMLInputElement>(null);
  // Held here because the guest fields go away as soon as the account is chosen.
  const [account, setAccount] = useState<{ contactId: string; guest: StoreOrderGuest }>();
  const detailError = lookup.accessDenied
    ? t.common.forbidden
    : lookup.error
      ? requestErrorMessage(lookup.error, t)
      : lookup.waitingForConnection
        ? t.users.offline
        : "";
  const issue =
    lookup.issue === "ineligible"
      ? copy.ineligible
      : lookup.issue === "address_missing"
        ? copy.addressMissing
        : lookup.issue === "phone_invalid"
          ? t.csaCustomers.invalidPhone
          : status !== "delivered" && lookup.address?.is_supported === false
            ? t.csaCustomers.shippingAreaUnsupported
            : "";

  return (
    <Stack gap="sm">
      <Radio.Group
        label={copy.buyerType}
        value={buyerType}
        onChange={(value) => {
          if (value === "user" || value === "guest") onBuyerTypeChange(value);
        }}
      >
        <Group gap="md" mt="xs">
          <Radio ref={userRadio} value="user" label={copy.user} disabled={disabled} />
          <Radio value="guest" label={copy.guest} disabled={disabled} />
        </Group>
      </Radio.Group>
      {buyerType === "guest" ? (
        <GuestFields
          guest={guest}
          addressState={guestAddress}
          onChange={onGuestChange}
          phone={{ value: guest.phone_number, entry: guestPhoneEntry }}
          onPhoneChange={onGuestPhoneChange}
          save={saveGuest}
          onSaveChange={onSaveGuestChange}
          onCreateAccount={(contactId, guest) => setAccount({ contactId, guest })}
          disabled={disabled}
          errors={errors}
        />
      ) : (
        <>
          <UserPicker
            userId={userId}
            name={lookup.userName}
            onChange={onUserChange}
            disabled={disabled}
            error={errors.user ?? (issue || undefined)}
          />
          {userId && detailError && (
            <RecoveryAlert
              message={detailError}
              retryLabel={t.common.retry}
              loading={lookup.refreshing}
              onRetry={() => void lookup.refetch()}
            />
          )}
          {userId && lookup.loading && !detailError && (
            <Stack gap="xs" role="status">
              <VisuallyHidden>{t.csaCustomers.loadingAccount}</VisuallyHidden>
              <Skeleton h={24} aria-hidden />
              <Skeleton h={24} w="75%" aria-hidden />
            </Stack>
          )}
          {userId && lookup.address && <BuyerAddress address={lookup.address} />}
        </>
      )}
      {account && (
        <GuestAccountDialog
          {...account}
          publicOrigin={publicOrigin}
          fallbackFocusRef={userRadio}
          onAccount={onAccount}
          onClose={() => setAccount(undefined)}
        />
      )}
    </Stack>
  );
}

function BuyerAddress({ address }: { address: UserShippingAddress }) {
  const { locale, t } = useAdminI18n();
  const headingId = useId();
  const copy = storeOrdersCopy(locale);
  const { provinceName, wardName } = useAdministrativeUnitNames(
    address.province_code,
    address.ward_code,
    locale,
  );
  return (
    <>
      <Divider />
      <Stack component="section" aria-labelledby={headingId} gap="xs">
        <Title id={headingId} order={3} size="sm" fw={600}>
          {t.csaCustomers.deliveryAddress}
        </Title>
        <RecordDetailFields>
          <RecordDetailField label={copy.recipientName}>{address.recipient_name}</RecordDetailField>
          <RecordDetailField label={copy.phone}>
            {formatVietnamPhone(address.phone_number)}
          </RecordDetailField>
          <RecordDetailField label={copy.province}>
            {provinceName ?? address.province_code}
          </RecordDetailField>
          <RecordDetailField label={copy.ward}>{wardName ?? address.ward_code}</RecordDetailField>
          <RecordDetailField label={copy.address}>{address.address}</RecordDetailField>
        </RecordDetailFields>
      </Stack>
    </>
  );
}

function GuestFields({
  guest,
  addressState,
  onChange,
  phone,
  onPhoneChange,
  save,
  onSaveChange,
  onCreateAccount,
  disabled,
  errors,
}: {
  guest: StoreOrderGuest;
  addressState: ReturnType<typeof useAddressFields>;
  onChange: (change: GuestDetailsChange) => void;
  phone: EditablePhone;
  onPhoneChange: (phone: EditablePhone) => void;
  save: boolean;
  onSaveChange: (save: boolean) => void;
  onCreateAccount: (contactId: string, guest: StoreOrderGuest) => void;
  disabled: boolean;
  errors: BuyerFieldErrors;
}) {
  const { locale, t } = useAdminI18n();
  const copy = guestContactsCopy(locale);
  const createCopy = storeOrderCreateCopy(locale);
  const saved = useSavedGuest(phone);
  /** What an account still needs, told after the Admin asks for one. */
  const [missing, setMissing] = useState<BuyerFieldErrors>({});

  function createAccount(contactId: string) {
    const mistakes: GuestIssues = {};
    const details = storeOrderGuestPayload(guest, mistakes, phone.entry);
    setMissing(
      Object.fromEntries(
        Object.entries(mistakes).map(([field, mistake]) => [
          field,
          guestMistakeText(mistake, createCopy),
        ]),
      ),
    );
    // The address fields already say when the area is not supported.
    const unsupported = addressState.query.data && !addressState.ward;
    if (details && !unsupported) onCreateAccount(contactId, details);
  }
  function changeDetails(change: GuestDetailsChange) {
    setMissing({});
    onChange(change);
  }

  return (
    <Stack gap="sm">
      <GuestContactPicker
        disabled={disabled}
        onPick={(contact) => {
          const { phone_number, ...details } = editableStoreOrderGuest(contact);
          changeDetails(details);
          onPhoneChange({ value: phone_number, entry: "ready" });
          onSaveChange(false);
        }}
      />
      <GuestDetailFields
        guest={guest}
        addressState={addressState}
        onChange={changeDetails}
        phone={phone}
        onPhoneChange={(next) => {
          setMissing({});
          // The tick was given for the previous number.
          if (next.value !== phone.value) onSaveChange(false);
          onPhoneChange(next);
        }}
        disabled={disabled}
        errors={{ ...errors, ...missing }}
      />
      {saved === null && (
        <Checkbox
          label={copy.saveFromOrder}
          checked={save}
          disabled={disabled}
          onChange={(event) => onSaveChange(event.currentTarget.checked)}
        />
      )}
      {saved && (
        <Group gap="xs">
          <Text c="dimmed" size="sm" role="status">
            {copy.phoneExists}
          </Text>
          <Button
            type="button"
            variant="default"
            size="compact-sm"
            disabled={disabled}
            onClick={() => createAccount(saved.id)}
          >
            {t.users.accountActions.create}
          </Button>
        </Group>
      )}
    </Stack>
  );
}
