import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { GuestAccountDialog } from "@/components/guest-account-dialog";
import { useGuestContactPage } from "@/lib/guest-contacts-query";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const contactId = "24803641-2dce-4cac-8fc4-91e55f03e95f";
const userId = "58cbea40-4749-4400-9fa3-188de573abaf";
const guest = {
  recipient_name: "Chị Lan",
  phone_number: "+84912345678",
  province_code: "01",
  ward_code: "00004",
  address: "5 Lê Lợi",
};
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const onAccount = vi.fn();
const onClose = vi.fn();
/** Answers to the account request, in order; every other read is empty. */
let answers: (() => Response | Promise<Response>)[] = [];
let bodies: Record<string, string>[] = [];

const created = () => Response.json({ data: { id: userId, status: "active" } }, { status: 201 });
const refused = (code: string, status: number, context?: unknown) => () =>
  Response.json({ errors: [{ code, context }] }, { status });

function wrapper({ children }: { children: ReactNode }) {
  return (
    <AdminI18nProvider initialLocale="vi">
      <AdminQueryProvider>{children}</AdminQueryProvider>
    </AdminI18nProvider>
  );
}

function open(publicOrigin: string | null = "https://nfv.example", beside?: ReactNode) {
  return render(
    <>
      {beside}
      <GuestAccountDialog
        contactId={contactId}
        guest={guest}
        publicOrigin={publicOrigin}
        fallbackFocusRef={createRef<HTMLElement>()}
        onAccount={onAccount}
        onClose={onClose}
      />
    </>,
    { wrapper },
  );
}

const password = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Mật khẩu" });
const button = (name: string) => screen.getByRole("button", { name });
const message = () =>
  screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Tin nhắn gửi khách" });

beforeEach(() => {
  answers = [created];
  bodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (!path.endsWith("/account")) return Response.json({ data: [] });
      bodies.push(JSON.parse(String(init?.body)));
      return answers.shift()!();
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it("suggests a password and another one on request", () => {
  open();
  const first = password().value;
  expect(first).toMatch(/^NFV\d{6}$/);
  fireEvent.click(button("Tạo mã khác"));
  expect(password().value).toMatch(/^NFV\d{6}$/);
  expect(password().value).not.toBe(first);
});

it("sums the customer up without asking for anything but the password", () => {
  open();
  expect(screen.getByText("Chị Lan")).toBeVisible();
  expect(screen.getByText("0912345678")).toBeVisible();
  expect(screen.getByText(/^5 Lê Lợi, /)).toBeVisible();
  expect(screen.getAllByRole("textbox")).toEqual([password()]);
});

it("explains the password rules only once the Admin types their own", () => {
  open();
  const rules = /^Tối thiểu 6 ký tự/;
  expect(screen.queryByText(rules)).not.toBeInTheDocument();
  fireEvent.change(password(), { target: { value: "abc" } });
  expect(password()).toHaveAccessibleDescription(rules);
  fireEvent.click(button("Tạo mã khác"));
  expect(screen.queryByText(rules)).not.toBeInTheDocument();
});

it("creates the account and shows the message for the customer", async () => {
  open();
  const shown = password().value;
  fireEvent.click(button("Tạo tài khoản"));
  expect((await message()).value).toBe(
    `Tài khoản Natural Farming Vietnam\nĐăng nhập: https://nfv.example\nSố điện thoại: 0912345678\nMật khẩu: ${shown}\nAnh/chị nên đổi mật khẩu sau khi đăng nhập.`,
  );
  expect(screen.getByRole("dialog", { name: "Đã tạo tài khoản" })).toBeVisible();
  expect(bodies).toEqual([
    { ...guest, password1: shown, idempotency_key: expect.stringMatching(uuid) },
  ]);
  expect(onAccount).toHaveBeenCalledExactlyOnceWith(userId);
  expect(onClose).not.toHaveBeenCalled();
});

it("saves and sends the same password without the spaces around it", async () => {
  open();
  fireEvent.change(password(), { target: { value: "  abc xyz1 " } });
  fireEvent.click(button("Tạo tài khoản"));
  expect((await message()).value).toContain("\nMật khẩu: abc xyz1\n");
  expect(bodies[0].password1).toBe("abc xyz1");
});

it("does not send an empty password", () => {
  open();
  fireEvent.change(password(), { target: { value: "   " } });
  expect(button("Tạo tài khoản")).toBeDisabled();
  fireEvent.submit(password().form!);
  expect(bodies).toEqual([]);
});

it("sends one request when submitted twice", async () => {
  open();
  const { form } = password();
  fireEvent.submit(form!);
  fireEvent.submit(form!);
  await message();
  expect(bodies).toHaveLength(1);
});

it("keeps the created password on screen until the Admin continues", async () => {
  open();
  fireEvent.click(button("Tạo tài khoản"));
  await message();
  const dialog = screen.getByRole("dialog");
  fireEvent.keyDown(dialog, { key: "Escape" });
  fireEvent.click(dialog.closest(".mantine-Modal-root")!.querySelector(".mantine-Modal-overlay")!);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(button("Tiếp tục đơn"));
  expect(onClose).toHaveBeenCalledOnce();
});

it.each([
  { accepted: true, shows: "Đã copy" },
  { accepted: false, shows: "Không copy được. Hãy chọn tin nhắn và copy tay." },
])("tells whether the message was copied: $accepted", async ({ accepted, shows }) => {
  const writeText = vi.fn(() => (accepted ? Promise.resolve() : Promise.reject(new Error("no"))));
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    open();
    fireEvent.click(button("Tạo tài khoản"));
    const { value } = await message();
    fireEvent.click(button("Copy tin nhắn"));
    expect(await screen.findByText(shows)).toBeVisible();
    expect(writeText).toHaveBeenCalledWith(value);
    expect((await message()).value).toBe(value);
  } finally {
    if (original) Object.defineProperty(navigator, "clipboard", original);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("retries the same request after an unknown result", async () => {
  answers = [() => Promise.reject(new TypeError("offline")), created];
  open();
  const shown = password().value;
  fireEvent.click(button("Tạo tài khoản"));
  const retry = await screen.findByRole("button", { name: "Thử lại yêu cầu trước" });
  expect(password()).toBeDisabled();
  expect(button("Tạo mã khác")).toBeDisabled();
  expect(onAccount).not.toHaveBeenCalled();
  fireEvent.click(retry);
  expect((await message()).value).toContain(`Mật khẩu: ${shown}`);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toEqual(bodies[0]);
  expect(onAccount).toHaveBeenCalledExactlyOnceWith(userId);
});

it("settles a retry when the new account was locked in the meantime", async () => {
  answers = [
    () => Promise.reject(new TypeError("offline")),
    () => Response.json({ data: { id: userId, status: "suspended" } }),
  ];
  open();
  fireEvent.click(button("Tạo tài khoản"));
  fireEvent.click(await screen.findByRole("button", { name: "Thử lại yêu cầu trước" }));
  expect(await screen.findByText("Số này thuộc tài khoản đang bị khóa.")).toBeVisible();
  expect(button("Tạo tài khoản")).toBeVisible();
  expect(onAccount).not.toHaveBeenCalled();
});

it("shows a refused password at its field and sends the next one as a new request", async () => {
  answers = [
    () => Response.json({ password1: ["Mật khẩu này quá phổ biến."] }, { status: 400 }),
    created,
  ];
  open();
  fireEvent.click(button("Tạo tài khoản"));
  await waitFor(() => expect(password()).toBeInvalid());
  expect(password()).toHaveAccessibleDescription(/Tối thiểu 6 ký tự/);
  expect(password()).toBeEnabled();
  fireEvent.change(password(), { target: { value: "NFV-khac-1" } });
  expect(password()).toBeValid();
  fireEvent.click(button("Tạo tài khoản"));
  await message();
  expect(bodies[1].password1).toBe("NFV-khac-1");
  expect(bodies[1].idempotency_key).not.toBe(bodies[0].idempotency_key);
});

it("offers the active account that already has this number", async () => {
  const owner = { user_id: userId, name: "Nguyễn An", active: true };
  answers = [refused("store_guest_account_exists", 409, owner)];
  open();
  fireEvent.click(button("Tạo tài khoản"));
  expect(await screen.findByText("Số này đã có tài khoản: Nguyễn An.")).toBeVisible();
  expect(button("Tạo tài khoản")).toBeDisabled();
  fireEvent.click(button("Dùng tài khoản này"));
  expect(onAccount).toHaveBeenCalledExactlyOnceWith(userId);
  expect(onClose).toHaveBeenCalledOnce();
});

it("does not offer a locked account", async () => {
  const owner = { user_id: userId, name: "Nguyễn An", active: false };
  answers = [refused("store_guest_account_exists", 409, owner)];
  open();
  fireEvent.click(button("Tạo tài khoản"));
  expect(await screen.findByText("Số này thuộc tài khoản đang bị khóa.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Dùng tài khoản này" })).not.toBeInTheDocument();
});

it.each([
  [refused("store_guest_contact_not_found", 404), "Khách này không còn trong danh sách."],
  [
    refused("store_guest_contact_changed", 409),
    "Số điện thoại của khách này vừa được đổi trong danh sách.",
  ],
  [
    refused("store_shipping_area_unsupported", 400),
    "Địa chỉ này hiện không thuộc khu vực giao hàng được hỗ trợ.",
  ],
  [
    () => Response.json({ recipient_name: ["Too long."] }, { status: 400 }),
    "Tên tài khoản tối đa 150 ký tự. Hủy rồi sửa tên trên form.",
  ],
])("explains a refusal (%#)", async (answer, text) => {
  answers = [answer];
  open();
  fireEvent.click(button("Tạo tài khoản"));
  expect(await screen.findByText(text)).toBeVisible();
  expect(onAccount).not.toHaveBeenCalled();
});

it.each([
  ["the guest is gone", refused("store_guest_contact_not_found", 404), false],
  ["the guest changed", refused("store_guest_contact_changed", 409), false],
  [
    "the account was locked",
    () => Response.json({ data: { id: userId, status: "suspended" } }),
    false,
  ],
  ["leaving an unknown result", () => Promise.reject(new TypeError("offline")), true],
])("reads the saved guests again: %s", async (_case, answer, leaves) => {
  answers = [answer];
  const reads = () =>
    vi.mocked(fetch).mock.calls.filter(([path]) => String(path).includes("store-guest-contacts?"))
      .length;
  function SavedGuests() {
    useGuestContactPage("", 1, true);
    return null;
  }
  open(undefined, <SavedGuests />);
  await waitFor(() => expect(reads()).toBe(1));
  fireEvent.click(button("Tạo tài khoản"));
  await screen.findByRole("alert");
  if (leaves) {
    expect(reads()).toBe(1);
    fireEvent.click(button("Hủy"));
  }
  await waitFor(() => expect(reads()).toBe(2));
});

it("ignores an answer that arrives after leaving", async () => {
  let answer!: (response: Response) => void;
  answers = [() => new Promise((resolve) => (answer = resolve))];
  const view = open();
  fireEvent.click(button("Tạo tài khoản"));
  await waitFor(() => expect(bodies).toHaveLength(1));
  view.unmount();
  answer(created());
  await new Promise((resolve) => setTimeout(resolve));
  expect(onAccount).not.toHaveBeenCalled();
});
