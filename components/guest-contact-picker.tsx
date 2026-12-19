"use client";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { SearchCombobox } from "@/components/search-combobox";
import { requestErrorMessage } from "@/lib/client-error";
import type { GuestContact } from "@/lib/guest-contacts";
import { guestContactsCopy } from "@/lib/guest-contacts-copy";
import { useGuestContactPage } from "@/lib/guest-contacts-query";
import { formatVietnamPhone } from "@/lib/phone-number";

/** Choose a saved guest; the caller copies it into its own fields. */
export function GuestContactPicker({
  onPick,
  disabled,
}: {
  onPick: (contact: GuestContact) => void;
  disabled: boolean;
}) {
  const { locale, t } = useAdminI18n();
  const copy = guestContactsCopy(locale);

  function useContactResults(search: string, page: number, ready: boolean) {
    const query = useGuestContactPage(search, page, ready);
    return {
      data: query.data,
      isFetching: query.isFetching,
      errorMessage: query.error
        ? requestErrorMessage(query.error, t)
        : query.isPaused
          ? t.users.offline
          : "",
      refetch: query.refetch,
    };
  }

  return (
    <SearchCombobox<GuestContact>
      useResults={useContactResults}
      renderOption={(contact) => ({
        title: contact.recipient_name,
        detail: `${formatVietnamPhone(contact.phone_number)} · ${contact.address}`,
      })}
      onSelect={onPick}
      label={copy.pickerLabel}
      noMatches={copy.noResults}
      placeholder={copy.pickerPlaceholder}
      disabled={disabled}
    />
  );
}
