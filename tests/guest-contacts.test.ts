import { afterEach, expect, it, vi } from "vitest";

import {
  createGuestAccount,
  requireGuestContact,
  suggestGuestPassword,
  updateGuestContact,
} from "@/lib/guest-contacts";
import { guestAccountMessage } from "@/lib/guest-contacts-copy";
import { observeDashboardChanges } from "./dashboard-events";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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

const userId = "58cbea40-4749-4400-9fa3-188de573abaf";
const account = {
  recipient_name: "Chị Lan",
  phone_number: "+84912345678",
  province_code: "01",
  ward_code: "00004",
  address: "5 Lê Lợi",
  idempotency_key: "7af0659a-3d22-4d48-8dbd-c947800e0e11",
  password1: "NFV482913",
};

it("creates an account from a saved guest", async () => {
  const fetcher = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async () =>
    Response.json({ data: { id: userId, status: "active" } }, { status: 201 }),
  );
  vi.stubGlobal("fetch", fetcher);
  await expect(createGuestAccount(contact.id, account, "vi")).resolves.toBe(userId);
  const [path, init] = fetcher.mock.calls[0];
  expect(path).toMatch(new RegExp(`admin/store-guest-contacts/${contact.id}/account$`));
  expect(init?.method).toBe("POST");
  expect(new Headers(init?.headers).get("accept-language")).toBe("vi");
  expect(JSON.parse(String(init?.body))).toEqual(account);
});

it("refreshes the dashboard after creating an account, not after editing a guest", async () => {
  const changed = observeDashboardChanges();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      Response.json({
        data: path.endsWith("/account") ? { id: userId, status: "active" } : contact,
      }),
    ),
  );
  await updateGuestContact(contact.id, contact);
  expect(changed).not.toHaveBeenCalled();
  await createGuestAccount(contact.id, account, "vi");
  expect(changed).toHaveBeenCalledOnce();
});

it("rejects an account answer without a valid user", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ data: { id: "x", status: "active" } })),
  );
  await expect(createGuestAccount(contact.id, account, "vi")).rejects.toThrow("invalid_response");
});

it("suggests NFV and six digits, keeping leading zeros and skipping the uneven tail", () => {
  const draws = [4_294_000_001, 1_000_042];
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => {
    (array as unknown as Uint32Array)[0] = draws.shift()!;
    return array;
  });
  expect(suggestGuestPassword()).toBe("NFV000042");
});

it("writes the message for the customer, without a link when none is configured", () => {
  const values = { phone: "0912345678", password: "NFV482913" };
  expect(guestAccountMessage({ ...values, origin: "https://nfv.example" }, "vi")).toBe(
    "Tài khoản Natural Farming Vietnam\nĐăng nhập: https://nfv.example\nSố điện thoại: 0912345678\nMật khẩu: NFV482913\nAnh/chị nên đổi mật khẩu sau khi đăng nhập.",
  );
  expect(guestAccountMessage({ ...values, origin: null }, "vi")).not.toContain("Đăng nhập:");
});
