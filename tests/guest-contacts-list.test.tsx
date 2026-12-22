import { selectOption } from "@/tests/select-option";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { GuestContactList } from "@/components/guest-contact-list";
import { api, apiEnvelope } from "@/lib/client-api";

vi.mock("@/lib/client-api", () => ({ api: vi.fn(), apiEnvelope: vi.fn() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  function navigate(href: string) {
    window.history.pushState(null, "", href);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  return {
    useRouter: () => ({ replace: navigate, push: navigate, refresh: vi.fn() }),
    usePathname: () => "/guest-customers",
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (listener) => {
            window.addEventListener("popstate", listener);
            return () => window.removeEventListener("popstate", listener);
          },
          () => window.location.search,
        ),
      ),
  };
});

const contact = {
  id: "24803641-2dce-4cac-8fc4-91e55f03e95f",
  recipient_name: "Lan Tran",
  phone_number: "+84912345678",
  province_code: "01",
  ward_code: "00004",
  address: "5 Le Loi",
  updated_at: "2026-12-19T00:00:00Z",
};
const areas = [
  {
    province_code: "01",
    province_name: "Ha Noi",
    wards: [{ ward_code: "00004", ward_name: "Ba Dinh", shipping_fee_vnd: "10000" }],
  },
];

let write: (path: string, init: RequestInit) => Promise<unknown>;

beforeEach(() => {
  window.history.replaceState(null, "", "/guest-customers");
  write = async () => contact;
  vi.mocked(apiEnvelope).mockResolvedValue({
    data: [contact],
    meta: { page: 1, page_size: 20, total: 1 },
  });
  vi.mocked(api).mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.startsWith("public/shipping-areas")) return areas;
    if (path.startsWith("administrative-units/provinces")) return [{ code: "01", name: "Ha Noi" }];
    if (path.startsWith("administrative-units/wards")) return [{ code: "00004", name: "Ba Dinh" }];
    return write(path, init ?? {});
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function show() {
  render(
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>
        <GuestContactList />
      </AdminQueryProvider>
    </AdminI18nProvider>,
  );
}

const writes = () =>
  vi.mocked(api).mock.calls.filter(([path]) => path.startsWith("admin/store-guest-contacts"));

async function fillNewGuest() {
  fireEvent.click(await screen.findByRole("button", { name: "Add guest" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.change(dialog.getByRole("textbox", { name: "Recipient name" }), {
    target: { value: "Minh" },
  });
  fireEvent.change(dialog.getByRole("textbox", { name: "Phone number" }), {
    target: { value: "0987654321" },
  });
  const province = dialog.getByRole("combobox", { name: "Province/City" });
  await waitFor(() => expect(province).toBeEnabled());
  selectOption(province, "01");
  selectOption(dialog.getByRole("combobox", { name: "Ward/Commune" }), "00004");
  fireEvent.change(dialog.getByRole("textbox", { name: "Detailed address" }), {
    target: { value: "1 Hang Bai" },
  });
  return dialog;
}

it("lists guests with a domestic phone and the area names", async () => {
  show();
  expect(await screen.findByText("Lan Tran")).toBeVisible();
  expect(screen.getByText("0912345678")).toBeVisible();
  expect(await screen.findByText("5 Le Loi, Ba Dinh, Ha Noi")).toBeVisible();
});

it("keeps the applied search in the URL", async () => {
  show();
  await screen.findByText("Lan Tran");
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "Lan" } });
  fireEvent.submit(search);
  await waitFor(() => expect(window.location.search).toBe("?search=Lan"));
  await waitFor(() => expect(vi.mocked(apiEnvelope).mock.lastCall?.[0]).toContain("search=Lan"));
});

it("adds a guest and reloads the list", async () => {
  show();
  const dialog = await fillNewGuest();
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const [[path, init]] = writes();
  expect([path, init?.method]).toEqual(["admin/store-guest-contacts", "POST"]);
  expect(JSON.parse(String(init?.body))).toEqual({
    recipient_name: "Minh",
    phone_number: "+84987654321",
    province_code: "01",
    ward_code: "00004",
    address: "1 Hang Bai",
  });
  expect(apiEnvelope).toHaveBeenCalledTimes(2);
});

it.each([
  ["store_guest_contact_exists", "This phone number is already in the list."],
  ["network_error", "network"],
])("keeps the typed values after %s", async (code, message) => {
  write = async () => {
    throw new Error(code);
  };
  show();
  const dialog = await fillNewGuest();
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  expect(await dialog.findByText(new RegExp(message, "i"))).toBeVisible();
  expect(dialog.getByRole("textbox", { name: "Recipient name" })).toHaveValue("Minh");
});

it("edits the chosen guest", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Edit Lan Tran" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByRole("textbox", { name: "Phone number" })).toHaveValue("0912345678");
  await waitFor(() =>
    expect(dialog.getByRole("combobox", { name: "Province/City" })).toBeEnabled(),
  );
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(writes()).toHaveLength(1));
  expect(writes()[0][0]).toBe(`admin/store-guest-contacts/${contact.id}`);
  expect(writes()[0][1]?.method).toBe("PATCH");
});

it("deletes only after confirmation", async () => {
  write = async () => undefined;
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Delete Lan Tran" }));
  expect(writes()).toHaveLength(0);
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(writes()).toHaveLength(1));
  expect(writes()[0][1]?.method).toBe("DELETE");
});

it("reloads the list when the edited guest was already removed", async () => {
  write = async () => {
    throw new Error("store_guest_contact_not_found");
  };
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Edit Lan Tran" }));
  const dialog = within(await screen.findByRole("dialog"));
  await waitFor(() =>
    expect(dialog.getByRole("combobox", { name: "Province/City" })).toBeEnabled(),
  );
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  expect(await dialog.findByText("This guest is no longer in the list.")).toBeVisible();
  await waitFor(() => expect(apiEnvelope).toHaveBeenCalledTimes(2));
});
