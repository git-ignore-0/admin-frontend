"use client";

import { SimpleGrid, Stack, TextInput } from "@mantine/core";

import { AddressFields, type useAddressFields } from "@/components/address-fields";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { PhoneInput } from "@/components/phone-input";
import type { StoreOrderGuest } from "@/lib/admin-store-order-api";
import type { EditablePhone } from "@/lib/phone-number";
import { storeOrdersCopy } from "@/lib/store-orders-copy";

/** Name, phone number and address of a guest, for an order and for the saved list. */
export function GuestDetailFields({
  guest,
  addressState,
  onChange,
  phone,
  onPhoneChange,
  disabled,
  errors,
  autoFocus,
}: {
  guest: StoreOrderGuest;
  addressState: ReturnType<typeof useAddressFields>;
  onChange: (change: Partial<Omit<StoreOrderGuest, "phone_number">>) => void;
  phone: EditablePhone;
  onPhoneChange: (phone: EditablePhone) => void;
  disabled: boolean;
  /** A boolean only colours the field; the words are told elsewhere. */
  errors: Partial<Record<keyof StoreOrderGuest, string | boolean>>;
  /** Start in the name field, as a dialog does. */
  autoFocus?: boolean;
}) {
  const { locale } = useAdminI18n();
  const copy = storeOrdersCopy(locale);

  return (
    <Stack gap="sm">
      <SimpleGrid type="container" cols={{ base: 1, "26rem": 2 }} spacing="sm">
        <TextInput
          required
          data-autofocus={autoFocus || undefined}
          label={copy.recipientName}
          name="recipient_name"
          autoComplete="shipping name"
          maxLength={200}
          disabled={disabled}
          error={errors.recipient_name}
          value={guest.recipient_name}
          onChange={(event) => onChange({ recipient_name: event.currentTarget.value })}
        />
        <PhoneInput
          state={phone}
          onChange={onPhoneChange}
          name="phone_number"
          autoComplete="shipping tel-national"
          required
          disabled={disabled}
          error={errors.phone_number}
        />
      </SimpleGrid>
      <AddressFields
        value={guest}
        state={addressState}
        disabled={disabled}
        errors={errors}
        onChange={onChange}
      />
    </Stack>
  );
}
