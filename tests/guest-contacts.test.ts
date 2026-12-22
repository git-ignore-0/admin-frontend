import { expect, it } from "vitest";

import { requireGuestContact } from "@/lib/guest-contacts";

const contact = {
  id: "24803641-2dce-4cac-8fc4-91e55f03e95f",
  recipient_name: "Chị Lan",
  phone_number: "+84912345678",
  province_code: "01",
  ward_code: "00004",
  address: "5 Lê Lợi",
  updated_at: "2026-12-19T00:00:00Z",
};

it("accepts a contact as Core sends it", () => {
  expect(() => requireGuestContact(contact)).not.toThrow();
});

it.each([
  ["a missing field", { ...contact, address: undefined }],
  ["an unnormalized phone", { ...contact, phone_number: "0912345678" }],
  ["a bad identifier", { ...contact, id: "1" }],
])("rejects %s", (_, value) => {
  expect(() => requireGuestContact(value)).toThrow("invalid_response");
});
