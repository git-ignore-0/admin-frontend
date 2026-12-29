import type { AdminLocale } from "@/lib/admin-i18n";
import type { StoreOrderGuest } from "@/lib/admin-store-order-api";
import { requireAccountActionResult } from "@/lib/admin-users";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { api, apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse, isApiObject } from "@/lib/client-error";
import { normalizeVietnamPhone } from "@/lib/phone-number";
import type { AdminAccountSummary, PaginationMeta } from "@/lib/types";

/** A guest saved by an Admin to fill in later orders. */
export type GuestContact = StoreOrderGuest & { id: string; updated_at: string };

export type GuestAccountRequest = StoreOrderGuest & {
  idempotency_key: string;
  password1: string;
};

const textFields = ["recipient_name", "province_code", "ward_code", "address"] as const;
const contactsPath = "admin/store-guest-contacts";

export function requireGuestContact(value: unknown): asserts value is GuestContact {
  if (
    !isApiObject(value) ||
    typeof value.id !== "string" ||
    !UUID_PATH_SEGMENT.test(value.id) ||
    textFields.some((field) => typeof value[field] !== "string" || !value[field]) ||
    typeof value.phone_number !== "string" ||
    normalizeVietnamPhone(value.phone_number) !== value.phone_number ||
    typeof value.updated_at !== "string"
  )
    throw invalidApiResponse();
}

export function listGuestContacts(
  { search, page }: { search: string; page: number },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ page: String(page) });
  if (search) params.set("search", search);
  return apiEnvelope<GuestContact[], PaginationMeta>(`${contactsPath}?${params}`, { signal });
}

async function writeGuestContact(path: string, method: string, values: StoreOrderGuest) {
  const contact = await api<unknown>(path, { method, body: JSON.stringify(values) });
  requireGuestContact(contact);
  return contact;
}

export function createGuestContact(values: StoreOrderGuest) {
  return writeGuestContact(contactsPath, "POST", values);
}

export function updateGuestContact(id: string, values: StoreOrderGuest) {
  return writeGuestContact(`${contactsPath}/${id}`, "PATCH", values);
}

export function deleteGuestContact(id: string) {
  return api(`${contactsPath}/${id}`, { method: "DELETE" }, { response: "no-content" });
}

/** Create an account from a saved guest, who then leaves the list. Returns the account's id. */
export async function createGuestAccount(
  contactId: string,
  body: GuestAccountRequest,
  locale: AdminLocale,
) {
  const account = await api<Pick<AdminAccountSummary, "id" | "status">>(
    `${contactsPath}/${contactId}/account`,
    { method: "POST", headers: { "Accept-Language": locale }, body: JSON.stringify(body) },
  );
  // A replay answers with the account as it is now, and another Admin may have locked it.
  if (account.status === "suspended")
    throw Object.assign(new Error("guest_account_locked"), { status: 409 });
  return requireAccountActionResult(account, "create");
}

// The largest multiple of a million in 32 bits: a draw above it would favour low codes.
const EVEN_DRAWS = 4_294_000_000;

/** A first password an Admin can read out; never derived from the phone number. */
export function suggestGuestPassword() {
  const draw = new Uint32Array(1);
  do crypto.getRandomValues(draw);
  while (draw[0] >= EVEN_DRAWS);
  return `NFV${String(draw[0] % 1_000_000).padStart(6, "0")}`;
}
