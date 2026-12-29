import { useQuery } from "@tanstack/react-query";

import { listGuestContacts, requireGuestContact, type GuestContact } from "@/lib/guest-contacts";
import { normalizeEditablePhone, type EditablePhone } from "@/lib/phone-number";

export const guestContactsKey = ["guest-contacts"] as const;

/** One page of saved guests matching a search, for the order form. */
export function useGuestContactPage(search: string, page: number, enabled: boolean) {
  return useQuery({
    queryKey: [...guestContactsKey, search, page],
    queryFn: async ({ signal }) => {
      const list = await listGuestContacts({ search, page }, signal);
      if (!list.meta) throw new Error("invalid_response");
      list.data.forEach(requireGuestContact);
      return { data: list.data, meta: list.meta };
    },
    enabled,
    // The list is edited on its own page, so a search always reads it again.
    staleTime: 0,
    gcTime: 0,
  });
}

/**
 * The saved guest with the typed number, or `null`: `undefined` until the number is complete
 * and Core has answered. A failed read counts as not held, so saving stays possible.
 */
export function useSavedGuest(phone: EditablePhone): GuestContact | null | undefined {
  const normalized = normalizeEditablePhone(phone);
  const query = useGuestContactPage(phone.value, 1, normalized !== null);
  if (normalized === null) return undefined;
  if (query.data)
    return query.data.data.find((contact) => contact.phone_number === normalized) ?? null;
  return query.isError ? null : undefined;
}
