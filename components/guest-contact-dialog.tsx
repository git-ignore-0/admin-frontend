"use client";

import { useId, useState } from "react";

import { useAddressFields } from "@/components/address-fields";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { GuestDetailFields } from "@/components/guest-detail-fields";
import type { StoreOrderGuest } from "@/lib/admin-store-order-api";
import { isUncertainMutationError, requestErrorMessage } from "@/lib/client-error";
import { createGuestContact, updateGuestContact, type GuestContact } from "@/lib/guest-contacts";
import { guestContactsCopy } from "@/lib/guest-contacts-copy";
import type { EditablePhone } from "@/lib/phone-number";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import {
  blankStoreOrderGuest,
  editableStoreOrderGuest,
  storeOrderGuestPayload,
} from "@/lib/store-order-draft";
import { guestMistakeText } from "@/lib/store-order-field-errors";

type Issues = Parameters<typeof storeOrderGuestPayload>[1];

/** Add or edit one saved guest; a new one has no `contact`. */
export function GuestContactDialog({
  contact,
  onSaved,
  onStale,
  onClose,
}: {
  contact: GuestContact | null;
  onSaved: () => void;
  /** The list behind may be out of date and needs a fresh read. */
  onStale: () => void;
  onClose: () => void;
}) {
  const { locale, t } = useAdminI18n();
  const copy = guestContactsCopy(locale);
  const createCopy = storeOrderCreateCopy(locale);
  const formId = useId();
  const [guest, setGuest] = useState(() =>
    contact ? editableStoreOrderGuest(contact) : blankStoreOrderGuest(),
  );
  const [phoneEntry, setPhoneEntry] = useState<EditablePhone["entry"]>("ready");
  const [issues, setIssues] = useState<Issues>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const addressState = useAddressFields(guest);
  const code = error instanceof Error ? error.message : "";
  const issueText = (field: keyof Issues) =>
    issues[field] && guestMistakeText(issues[field], createCopy);
  const failure =
    !error || code === "store_guest_contact_exists"
      ? undefined
      : code === "store_shipping_area_unsupported"
        ? t.csaCustomers.shippingAreaUnsupported
        : code === "store_guest_contact_not_found"
          ? copy.removed
          : requestErrorMessage(error, t);

  function change(next: Partial<StoreOrderGuest>) {
    setGuest((current) => ({ ...current, ...next }));
    setIssues({});
    setError(undefined);
  }

  async function save() {
    const found: Issues = {};
    const values = storeOrderGuestPayload(guest, found, phoneEntry);
    setIssues(found);
    if (!values || !addressState.valid) return;
    setBusy(true);
    setError(undefined);
    try {
      if (contact) await updateGuestContact(contact.id, values);
      else await createGuestContact(values);
      onSaved();
    } catch (caught) {
      setError(caught);
      setBusy(false);
      const gone = (caught as Error).message === "store_guest_contact_not_found";
      if (gone || isUncertainMutationError(caught)) onStale();
    }
  }

  return (
    <ConfirmationDialog
      title={contact ? copy.editTitle : copy.addTitle}
      cancelLabel={copy.cancel}
      confirmLabel={copy.save}
      busyLabel={copy.saving}
      busy={busy}
      formId={formId}
      error={failure}
      onCancel={onClose}
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void save();
        }}
      >
        <GuestDetailFields
          guest={guest}
          addressState={addressState}
          onChange={change}
          phone={{ value: guest.phone_number, entry: phoneEntry }}
          onPhoneChange={({ value, entry }) => {
            setPhoneEntry(entry);
            change({ phone_number: value });
          }}
          disabled={busy}
          autoFocus
          errors={{
            recipient_name: issueText("recipient_name"),
            phone_number:
              code === "store_guest_contact_exists" ? copy.phoneExists : issueText("phone_number"),
            province_code: issueText("province_code"),
            ward_code: issueText("ward_code"),
            address: issueText("address"),
          }}
        />
      </form>
    </ConfirmationDialog>
  );
}
