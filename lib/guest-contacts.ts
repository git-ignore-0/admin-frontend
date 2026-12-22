import type { StoreOrderGuest } from "@/lib/admin-store-order-api";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { api, apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse, isApiObject } from "@/lib/client-error";
import { normalizeVietnamPhone } from "@/lib/phone-number";
import type { PaginationMeta } from "@/lib/types";

/** A guest saved by an Admin to fill in later orders. */
export type GuestContact = StoreOrderGuest & { id: string; updated_at: string };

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
