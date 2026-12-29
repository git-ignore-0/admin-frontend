import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { useAddressFields } from "@/components/address-fields";
import { StoreOrderBuyerFields, useStoreOrderBuyer } from "@/components/store-order-create-buyer";
import {
  blankStoreOrderDraft,
  changeStoreOrderBuyer,
  giveStoreOrderAccount,
} from "@/lib/store-order-draft";
import { selectOption } from "./select-option";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const primary = "58cbea40-4749-4400-9fa3-188de573abaf";
const secondary = "7af0659a-3d22-4d48-8dbd-c947800e0e11";
const phone = "+84912345678";
const timestamp = "2026-07-20T00:00:00Z";

function user(id: string, name: string) {
  return {
    id,
    name,
    email: null,
    login_phone_number: phone,
    email_verified: false,
    phone: "",
    province_code: "",
    ward_code: "",
    address: "",
    has_csa_membership: false,
    points_balance: 0,
    date_joined: timestamp,
    status: "active",
  };
}

function detail(id: string, name: string, phoneNumber = phone) {
  return {
    ...user(id, name),
    note: "",
    sales_rep: "",
    customer_support: "",
    store_order_count: 0,
    csa_summary: null,
    invited_count: 0,
    referral_code: "code",
    referrer: null,
    source: "organic",
    shipping_address: {
      id: "1cc92eb5-071c-4d02-82ed-faf8d40d754c",
      recipient_name: name,
      phone_number: phoneNumber,
      province_code: "01",
      ward_code: "00004",
      address: `${name} Street`,
      is_supported: true,
      shipping_fee_vnd: "12000",
      created_at: timestamp,
      updated_at: timestamp,
    },
  };
}

function wrapper({ children }: { children: ReactNode }) {
  return (
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>{children}</AdminQueryProvider>
    </AdminI18nProvider>
  );
}

function BuyerHarness({
  type = "user",
  status = "preparing",
  errors,
}: {
  type?: "user" | "guest";
  status?: "preparing" | "delivered";
  errors?: { user?: string };
}) {
  const [{ buyerType, userId, guest, guestPhoneEntry, saveGuestContact }, setDraft] = useState(
    () => ({ ...blankStoreOrderDraft(), buyerType: type }),
  );
  const lookup = useStoreOrderBuyer(userId);
  const guestAddress = useAddressFields(guest, buyerType === "guest");
  return (
    <StoreOrderBuyerFields
      status={status}
      buyerType={buyerType}
      onBuyerTypeChange={(buyerType) =>
        setDraft((draft) => changeStoreOrderBuyer(draft, { buyerType }))
      }
      userId={userId}
      onUserChange={(userId) => setDraft((draft) => changeStoreOrderBuyer(draft, { userId }))}
      publicOrigin={null}
      onAccount={(userId) => setDraft((draft) => giveStoreOrderAccount(draft, userId))}
      guest={guest}
      guestAddress={guestAddress}
      onGuestChange={(change) =>
        setDraft((draft) => ({ ...draft, guest: { ...draft.guest, ...change } }))
      }
      guestPhoneEntry={guestPhoneEntry}
      onGuestPhoneChange={({ value, entry }) =>
        setDraft((draft) => ({
          ...draft,
          guest: { ...draft.guest, phone_number: value },
          guestPhoneEntry: entry,
        }))
      }
      saveGuest={saveGuestContact}
      onSaveGuestChange={(saveGuestContact) =>
        setDraft((draft) => ({ ...draft, saveGuestContact }))
      }
      lookup={lookup}
      errors={errors}
    />
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("searches on the server, fetches only the chosen user and renders their read-only address", async () => {
  const fetcher = vi.fn(async (path: string) => {
    if (path.includes("/users?")) {
      const conditions = new URL(path, "https://admin.test").searchParams;
      expect(conditions.get("search")).toBe("Taylor");
      return Response.json({
        data: [user(primary, "Taylor One"), user(secondary, "Taylor Two")],
        meta: { page: 1, page_size: 30, total: 2 },
      });
    }
    if (path.includes(primary)) {
      expect(path).toBe(`/api/backend/admin/users/${primary}?locale=en`);
      return Response.json({ data: detail(primary, "Taylor One", "+842412345678") });
    }
    if (path.includes(secondary)) return Response.json({ data: detail(secondary, "Taylor Two") });
    return Response.json({ data: [] });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<BuyerHarness />, { wrapper });
  expect(fetcher).not.toHaveBeenCalled();

  const input = screen.getByRole("combobox", { name: "Search users" });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "Taylor" } });
  await screen.findByRole("option", { name: /Taylor One/ });
  fireEvent.keyDown(input, { key: "ArrowDown", code: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Enter", code: "Enter" });

  const change = screen.getByRole("button", { name: "Change user" });
  expect(change).toHaveFocus();
  const selected = screen.getByRole("group", { name: "Selected user" });
  expect(await within(selected).findByText("Taylor One")).toBeVisible();
  const address = screen.getByRole("region", { name: "Delivery address" });
  expect(within(address).getByText("Taylor One Street")).toBeVisible();
  expect(within(address).getByText("Recipient name").tagName).toBe("DT");
  expect(within(address).getByText("02412345678")).toBeVisible();
  expect(change).not.toHaveAttribute("aria-invalid", "true");
  expect(within(address).queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Province/City" })).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Search users" })).not.toBeInTheDocument();
  expect(fetcher.mock.calls.some(([path]) => path.includes(secondary))).toBe(false);
  expect(fetcher.mock.calls.some(([path]) => path.includes("shipping-areas"))).toBe(false);

  fireEvent.click(change);
  const replacement = screen.getByRole("combobox", { name: "Search users" });
  expect(replacement).toHaveFocus();
  expect(replacement).toHaveValue("");
  expect(screen.queryByRole("region", { name: "Delivery address" })).not.toBeInTheDocument();
  fireEvent.change(replacement, { target: { value: "Taylor" } });
  fireEvent.click(await screen.findByRole("option", { name: /Taylor Two/ }));
  expect(
    await within(screen.getByRole("group", { name: "Selected user" })).findByText("Taylor Two"),
  ).toBeVisible();
  expect(screen.queryByText("Taylor One Street")).not.toBeInTheDocument();
});

it("keeps unsubmitted user search text through blur without selecting an account", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({
      data: [user(primary, "Taylor One")],
      meta: { page: 1, page_size: 30, total: 1 },
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  render(<BuyerHarness />, { wrapper });

  const input = screen.getByRole("combobox", { name: "Search users" });
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: "Taylor" } });
  await screen.findByRole("option", { name: /Taylor One/ });
  fireEvent.blur(input);

  expect(input).toHaveValue("Taylor");
  expect(screen.queryByRole("button", { name: "Change user" })).not.toBeInTheDocument();
  expect(fetcher.mock.calls).toHaveLength(1);
});

it("closes a paginated account search with Escape and restores input focus", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        data: [user(primary, "Taylor One")],
        meta: { page: 1, page_size: 1, total: 2 },
      }),
    ),
  );
  render(<BuyerHarness />, { wrapper });
  const input = screen.getByRole("combobox", { name: "Search users" });
  act(() => input.focus());
  fireEvent.change(input, { target: { value: "Taylor" } });
  const next = await screen.findByRole("button", { name: "Next" });
  act(() => next.focus());
  fireEvent.keyDown(next, { key: "Escape", code: "Escape" });
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("option")).not.toBeInTheDocument();
});

it("associates a selected-user error with the Change user button", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      path.includes("/users?")
        ? Response.json({
            data: [user(primary, "Taylor")],
            meta: { page: 1, page_size: 20, total: 1 },
          })
        : Response.json({ data: detail(primary, "Taylor") }),
    ),
  );
  const view = render(<BuyerHarness />, { wrapper });
  const search = screen.getByRole("combobox", { name: "Search users" });
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: "Taylor" } });
  fireEvent.click(await screen.findByRole("option", { name: /Taylor/ }));
  const change = screen.getByRole("button", { name: "Change user" });
  view.rerender(<BuyerHarness errors={{ user: "This user is no longer eligible." }} />);
  expect(screen.getByRole("alert")).toHaveTextContent("This user is no longer eligible.");
  expect(change).toHaveAccessibleDescription("This user is no longer eligible.");
  expect(change).toHaveAttribute("aria-invalid", "true");
});

it("associates a locally ineligible account with the Change user control", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      path.includes("/users?")
        ? Response.json({
            data: [user(primary, "Taylor")],
            meta: { page: 1, page_size: 20, total: 1 },
          })
        : Response.json({ data: { ...detail(primary, "Taylor"), status: "suspended" } }),
    ),
  );
  render(<BuyerHarness />, { wrapper });
  const search = screen.getByRole("combobox", { name: "Search users" });
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: "Taylor" } });
  fireEvent.click(await screen.findByRole("option", { name: /Taylor/ }));
  const change = screen.getByRole("button", { name: "Change user" });
  await waitFor(() => expect(change).toHaveAttribute("aria-invalid", "true"));
  expect(change).toHaveAccessibleDescription("This account is ineligible to place orders.");
});

it("hides a previous choice immediately and ignores a late user detail response", async () => {
  let finishPrimary!: (response: Response) => void;
  let oldSignal: AbortSignal | null | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options?: RequestInit) => {
      if (path.includes(primary)) {
        oldSignal = options?.signal;
        return new Promise<Response>((resolve) => (finishPrimary = resolve));
      }
      return Response.json({ data: detail(secondary, "Current", "—") });
    }),
  );
  const { result, rerender } = renderHook(({ id }) => useStoreOrderBuyer(id), {
    wrapper,
    initialProps: { id: primary },
  });
  await waitFor(() => expect(oldSignal).toBeDefined());
  rerender({ id: secondary });
  expect(result.current.address).toBeNull();
  await waitFor(() => expect(result.current.address?.recipient_name).toBe("Current"));
  expect(result.current.eligible).toBe(false);
  expect(result.current.issue).toBe("phone_invalid");
  await act(async () => finishPrimary(Response.json({ data: detail(primary, "Old") })));
  expect(oldSignal?.aborted).toBe(true);
  expect(result.current.address?.recipient_name).toBe("Current");
});

it.each(["preparing", "delivered"] as const)(
  "uses supported areas for %s guest orders and preserves other fields when the province changes",
  async (status) => {
    const fetcher = vi.fn<(path: string, init: RequestInit) => Promise<Response>>(async () =>
      Response.json({
        data: [
          {
            province_code: "01",
            province_name: "First City",
            wards: [{ ward_code: "00004", ward_name: "First Ward", shipping_fee_vnd: "0" }],
          },
          {
            province_code: "02",
            province_name: "Second City",
            wards: [{ ward_code: "00005", ward_name: "Second Ward", shipping_fee_vnd: "0" }],
          },
          { province_code: "03", province_name: "City without supported wards", wards: [] },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetcher);
    const view = render(<BuyerHarness type="guest" status={status} />, { wrapper });
    expect(fetcher.mock.calls).toEqual([
      ["/api/backend/public/shipping-areas?locale=en", expect.anything()],
    ]);
    const province = screen.getByRole("combobox", { name: "Province/City" });
    const ward = screen.getByRole("combobox", { name: "Ward/Commune" });
    const recipient = screen.getByRole("textbox", { name: "Recipient name" });
    const phoneInput = screen.getByRole("textbox", { name: "Phone number" });
    const address = screen.getByRole("textbox", { name: "Detailed address" });
    fireEvent.change(recipient, { target: { value: "Taylor" } });
    fireEvent.change(phoneInput, { target: { value: "0912345678" } });
    fireEvent.change(address, { target: { value: "12 Main Street" } });
    await waitFor(() => expect(province).toBeEnabled());
    expect(province).toHaveAttribute("readonly");
    expect(ward).toHaveAttribute("readonly");
    expect(ward).toBeDisabled();
    selectOption(province, "01");
    selectOption(ward, "00004");
    expect(ward).toHaveValue("First Ward");
    fireEvent.click(province);
    expect(screen.queryByRole("option", { name: "City without supported wards" })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "Second City" }));
    expect(ward).toHaveValue("");
    expect(recipient).toHaveValue("Taylor");
    expect(phoneInput).toHaveValue("0912345678");
    expect(address).toHaveValue("12 Main Street");
    view.rerender(
      <BuyerHarness type="guest" status={status === "delivered" ? "preparing" : "delivered"} />,
    );
    expect(province).toHaveValue("Second City");
    // The areas are not read again; the other request asks whether the number is saved.
    expect(fetcher.mock.calls.filter(([path]) => path.includes("shipping-areas"))).toHaveLength(1);
  },
);

it("labels guest address controls and applies the shared mobile phone format", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ data: [] })),
  );
  render(<BuyerHarness type="guest" />, { wrapper });
  const input = screen.getByRole("textbox", { name: "Phone number" });
  expect(input).toHaveAttribute("type", "tel");
  expect(input).toHaveAttribute("inputmode", "numeric");
  expect(input).toHaveAttribute("autocomplete", "shipping tel-national");
  expect(input).toHaveAttribute("placeholder", "0912345678");
  expect(input).toBeRequired();
  expect(input).toHaveValue("");
  expect(input).not.toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("textbox", { name: "Detailed address" })).toHaveAttribute(
    "autocomplete",
    "shipping address-line1",
  );
  expect(await screen.findByText("There are no supported shipping areas.")).toBeVisible();

  fireEvent.change(input, { target: { value: "0612345678" } });
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveAccessibleDescription("Invalid phone number");
  fireEvent.change(input, { target: { value: "0912345678" } });
  expect(input).not.toHaveAttribute("aria-invalid", "true");
});

it("pastes formatted guest phones as digits and replaces only the selection", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ data: [] })),
  );
  render(<BuyerHarness type="guest" />, { wrapper });
  expect(await screen.findByText("There are no supported shipping areas.")).toBeVisible();
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Phone number" });
  fireEvent.paste(input, { clipboardData: { getData: () => "(090) 123-4567" } });
  expect(input).toHaveValue("0901234567");
  input.setSelectionRange(2, 4);
  fireEvent.paste(input, { clipboardData: { getData: () => "3abc\n4９" } });
  expect(input).toHaveValue("0934234567");
  expect(input).toBeValid();
});

it("reports an overlong paste until the guest explicitly reenters a valid phone", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ data: [] })),
  );
  render(<BuyerHarness type="guest" />, { wrapper });
  expect(await screen.findByText("There are no supported shipping areas.")).toBeVisible();
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Phone number" });
  fireEvent.input(input, { target: { value: "0912345678" } });
  input.select();
  fireEvent.paste(input, { clipboardData: { getData: () => "+84 912 345 678" } });
  expect(input).toHaveValue("0912345678");
  expect(input).toHaveAccessibleDescription("Invalid phone number");
  expect(screen.queryByRole("button", { name: "Use the current number" })).not.toBeInTheDocument();
  input.select();
  fireEvent.paste(input, { clipboardData: { getData: () => "0912 345 678" } });
  expect(input).toHaveValue("0912345678");
  expect(input).toBeValid();
});

it("blocks a retained guest phone after an invalid typed or autofilled replacement", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ data: [] })),
  );
  render(<BuyerHarness type="guest" />, { wrapper });
  expect(await screen.findByText("There are no supported shipping areas.")).toBeVisible();
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "Phone number" });
  fireEvent.input(input, { target: { value: "0912345678" } });
  fireEvent.input(input, { target: { value: "0902 345 6789" } });
  expect(input).toHaveValue("0912345678");
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveAccessibleDescription("Invalid phone number");
  fireEvent.input(input, { target: { value: "0902345678" } });
  expect(input).not.toHaveAttribute("aria-invalid", "true");
});

it.each([
  { ward: "00004", supported: true },
  { ward: "00008", supported: false },
])("fills the guest fields from a saved guest in ward $ward", async ({ ward, supported }) => {
  const contact = {
    id: primary,
    recipient_name: "Lan Tran",
    phone_number: phone,
    province_code: "01",
    ward_code: ward,
    address: "5 Le Loi",
    updated_at: timestamp,
  };
  const fetcher = vi.fn(async (path: string) =>
    path.includes("store-guest-contacts")
      ? Response.json({ data: [contact], meta: { page: 1, page_size: 20, total: 1 } })
      : Response.json({
          data: [
            {
              province_code: "01",
              province_name: "Ha Noi",
              wards: [{ ward_code: "00004", ward_name: "Ba Dinh", shipping_fee_vnd: "1" }],
            },
          ],
        }),
  );
  vi.stubGlobal("fetch", fetcher);
  render(<BuyerHarness type="guest" />, { wrapper });
  const search = screen.getByRole("combobox", { name: "Search the saved list" });
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: "Lan" } });
  fireEvent.click(await screen.findByRole("option", { name: /Lan Tran.*0912345678/ }));

  expect(screen.getByRole("textbox", { name: "Recipient name" })).toHaveValue("Lan Tran");
  expect(screen.getByRole("textbox", { name: "Phone number" })).toHaveValue("0912345678");
  expect(screen.getByRole("textbox", { name: "Detailed address" })).toHaveValue("5 Le Loi");
  expect(search).toHaveValue("");
  await waitFor(() =>
    expect(screen.queryByRole("checkbox", { name: "Save to the list" })).not.toBeInTheDocument(),
  );
  if (supported) {
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Ward/Commune" })).toHaveValue("Ba Dinh"),
    );
  } else {
    expect(
      await screen.findByText("This address is not currently in a supported delivery area."),
    ).toBeVisible();
  }
});

it("says that no guest matches, not that no user does", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) =>
      path.includes("store-guest-contacts")
        ? Response.json({ data: [], meta: { page: 1, page_size: 20, total: 0 } })
        : Response.json({ data: [] }),
    ),
  );
  render(<BuyerHarness type="guest" />, { wrapper });
  const search = screen.getByRole("combobox", { name: "Search the saved list" });
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: "Nobody" } });
  expect(await screen.findByText("No matching guests.")).toBeVisible();
});

it("offers to save only a complete phone number that the list does not hold", async () => {
  const contact = {
    id: primary,
    recipient_name: "Lan Tran",
    phone_number: phone,
    province_code: "01",
    ward_code: "00004",
    address: "5 Le Loi",
    updated_at: timestamp,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      if (!path.includes("store-guest-contacts")) return Response.json({ data: [] });
      const saved = path.includes("search=0912345678") ? [contact] : [];
      return Response.json({
        data: saved,
        meta: { page: 1, page_size: 20, total: saved.length },
      });
    }),
  );
  render(<BuyerHarness type="guest" />, { wrapper });
  const input = screen.getByRole("textbox", { name: "Phone number" });
  const box = () => screen.queryByRole("checkbox", { name: "Save to the list" });
  expect(box()).not.toBeInTheDocument();

  fireEvent.change(input, { target: { value: "0987654321" } });
  fireEvent.click(await screen.findByRole("checkbox", { name: "Save to the list" }));
  expect(box()).toBeChecked();

  fireEvent.change(input, { target: { value: "0912345678" } });
  expect(await screen.findByText("This phone number is already in the list.")).toBeVisible();
  expect(box()).not.toBeInTheDocument();

  // The tick belonged to the previous number.
  fireEvent.change(input, { target: { value: "0987654321" } });
  expect(await screen.findByRole("checkbox", { name: "Save to the list" })).not.toBeChecked();
});

describe("creating an account for a saved guest", () => {
  const contact = {
    id: primary,
    recipient_name: "Lan Tran",
    phone_number: phone,
    province_code: "01",
    ward_code: "00004",
    address: "5 Le Loi",
    updated_at: timestamp,
  };
  const createButton = () => screen.queryByRole("button", { name: "Create account" });
  const typePhone = (value: string) =>
    fireEvent.change(screen.getByRole("textbox", { name: "Phone number" }), { target: { value } });

  const ward = { ward_code: "00004", ward_name: "Ba Dinh", shipping_fee_vnd: "12000" };
  const areas = [{ province_code: "01", province_name: "Ha Noi", wards: [ward] }];

  function stub({ listFails = false, areas: supported = areas } = {}) {
    const requests: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path.endsWith("/account")) {
          requests.push(JSON.parse(String(init?.body)));
          return Response.json({ data: { id: secondary, status: "active" } }, { status: 201 });
        }
        if (path.includes("store-guest-contacts")) {
          if (listFails) return Response.json({}, { status: 500 });
          const data = /search=(0912345678|Lan)/.test(path) ? [contact] : [];
          return Response.json({ data, meta: { page: 1, page_size: 20, total: data.length } });
        }
        if (path.includes(`admin/users/${secondary}`))
          return Response.json({ data: detail(secondary, "Lan Tran") });
        return Response.json({ data: path.includes("shipping-areas") ? supported : [] });
      }),
    );
    return requests;
  }

  async function pickGuest() {
    const search = screen.getByRole("combobox", { name: "Search the saved list" });
    fireEvent.focus(search);
    fireEvent.change(search, { target: { value: "Lan" } });
    fireEvent.click(await screen.findByRole("option", { name: /Lan Tran/ }));
    return screen.findByRole("button", { name: "Create account" });
  }

  it("is offered only while the typed number belongs to a saved guest", async () => {
    stub();
    render(<BuyerHarness type="guest" />, { wrapper });
    expect(createButton()).not.toBeInTheDocument();
    typePhone("0912345678");
    expect(await screen.findByRole("button", { name: "Create account" })).toBeVisible();
    typePhone("0987654321");
    expect(await screen.findByRole("checkbox", { name: "Save to the list" })).toBeVisible();
    expect(createButton()).not.toBeInTheDocument();
  });

  it("is not offered when the list cannot be read", async () => {
    stub({ listFails: true });
    render(<BuyerHarness type="guest" />, { wrapper });
    typePhone("0912345678");
    expect(await screen.findByRole("checkbox", { name: "Save to the list" })).toBeVisible();
    expect(createButton()).not.toBeInTheDocument();
  });

  it("points at the missing detail instead of opening", async () => {
    stub();
    render(<BuyerHarness type="guest" />, { wrapper });
    const button = await pickGuest();
    const name = screen.getByRole("textbox", { name: "Recipient name" });
    fireEvent.change(name, { target: { value: " " } });
    fireEvent.click(button);
    expect(name).toBeInvalid();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.change(name, { target: { value: "Lan" } });
    expect(name).toBeValid();
  });

  it("does not open for an address the form already marks as unsupported", async () => {
    stub({ areas: [{ ...areas[0], wards: [{ ...ward, ward_code: "00008" }] }] });
    render(<BuyerHarness type="guest" />, { wrapper });
    const button = await pickGuest();
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Ward/Commune" })).toBeInvalid(),
    );
    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("forgets the missing detail once another number is typed", async () => {
    stub();
    render(<BuyerHarness type="guest" />, { wrapper });
    const button = await pickGuest();
    const name = screen.getByRole("textbox", { name: "Recipient name" });
    fireEvent.change(name, { target: { value: " " } });
    fireEvent.click(button);
    expect(name).toBeInvalid();
    typePhone("0987654321");
    expect(name).toBeValid();
  });

  it("uses the form's details, selects the account and returns focus to the buyer", async () => {
    const requests = stub();
    render(<BuyerHarness type="guest" />, { wrapper });
    const button = await pickGuest();
    fireEvent.change(screen.getByRole("textbox", { name: "Detailed address" }), {
      target: { value: "9 Tran Phu" },
    });
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "Create account" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create account" }));

    const done = await screen.findByRole("dialog", { name: "Account created" });
    expect(requests).toEqual([
      expect.objectContaining({
        recipient_name: "Lan Tran",
        phone_number: phone,
        address: "9 Tran Phu",
      }),
    ]);
    const userRadio = screen.getByRole("radio", { name: "System user", hidden: true });
    expect(userRadio).toBeChecked();
    fireEvent.click(within(done).getByRole("button", { name: "Continue order" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(userRadio).toHaveFocus());
    expect(await screen.findByText("Lan Tran Street")).toBeVisible();

    fireEvent.click(screen.getByRole("radio", { name: "Guest" }));
    expect(screen.getByRole("textbox", { name: "Recipient name" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Phone number" })).toHaveValue("");
  });
});

it("counts a chosen account as unread until a read succeeds, even after a failed one", async () => {
  let fails = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      fails
        ? Response.json({}, { status: 500 })
        : Response.json({ data: detail(secondary, "Lan Tran") }),
    ),
  );
  const { result } = renderHook(() => useStoreOrderBuyer(secondary), { wrapper });
  expect(result.current).toMatchObject({ loading: true, unread: true });
  await waitFor(() => expect(result.current.error).not.toBeNull());
  expect(result.current).toMatchObject({ loading: false, unread: true, address: null });
  fails = false;
  await act(async () => void (await result.current.refetch()));
  await waitFor(() => expect(result.current.unread).toBe(false));
  expect(result.current.address?.ward_code).toBe("00004");
});
