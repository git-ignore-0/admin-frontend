import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { AdminQueryProvider } from "@/components/admin-query-provider";
import {
  adminUserHref,
  adminUsersListHref,
  fetchAdminUsers,
  readAdminUsersListContext,
  useAdminUserDetail,
  useAdminUsersList,
  useAdminUsersMutationAccess,
} from "@/lib/admin-users-query";
import {
  requireAccountSearchRecord,
  requireAdminUserRecord,
  requireInvitedUserRecord,
} from "@/lib/admin-users";
import { adminUserStatuses, type AdminUserListItem, type InvitedAdminUser } from "@/lib/types";

const user = {
  id: "58cbea40-4749-4400-9fa3-188de573abaf",
  name: "Private account",
  email: "member@example.com",
  login_phone_number: "+84912345678",
  phone: "0912345678",
  province_code: "66",
  ward_code: "22015",
  address: "12 Private Lane",
  email_verified: true,
  has_csa_customer: false,
  points_balance: 12,
  date_joined: "2026-07-20T00:00:00Z",
  status: "active" as const,
};
const meta = { page: 1, page_size: 30, total: 1 };
const account = {
  ...user,
  invited_users: [],
  invited_count: 0,
  referral_code: "private-code",
  referrer: null,
  source: "organic",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("uses exactly the four Core account statuses", () => {
  expect(adminUserStatuses).toEqual(["active", "suspended", "deletion_requested", "anonymized"]);
});

it.each(["active", "suspended", "deletion_requested", "anonymized"] as const)(
  "accepts %s in list, invited and account-search records",
  (status) => {
    const record = { ...user, status, phone: "0912345678", referred_at: "2026-07-20T00:00:00Z" };
    expect(() => requireAdminUserRecord(record)).not.toThrow();
    expect(() => requireAccountSearchRecord(record)).not.toThrow();
    expect(() => requireInvitedUserRecord(record)).not.toThrow();
    expect(readAdminUsersListContext(new URLSearchParams({ status })).status).toBe(status);
  },
);

it.each(["pending_activation", "external_review", "", null, 1])(
  "rejects unsupported status %j in list, invited and account-search records",
  (status) => {
    const record = { ...user, status, phone: "0912345678", referred_at: "2026-07-20T00:00:00Z" };
    expect(() => requireAdminUserRecord(record as AdminUserListItem)).toThrow("invalid_response");
    expect(() => requireAccountSearchRecord(record as AdminUserListItem)).toThrow(
      "invalid_response",
    );
    expect(() => requireInvitedUserRecord(record as InvitedAdminUser)).toThrow("invalid_response");
  },
);

it("normalizes an old pending bookmark before fetching and keeps search and page in navigation", async () => {
  const fetcher = vi.fn<(path: string) => Promise<Response>>(async () =>
    Response.json({ data: [user], meta: { ...meta, page: 3, total: 61 } }),
  );
  vi.stubGlobal("fetch", fetcher);
  const params = new URLSearchParams("status=pending_activation&search=%20garden%20&page=3");
  const context = readAdminUsersListContext(params);

  expect(context).toEqual({ search: "garden", status: "", page: 3 });
  expect(adminUsersListHref(params)).toBe("/users?search=garden&page=3");
  expect(adminUserHref(user.id, context)).toBe(`/users/${user.id}?search=garden&page=3`);
  await fetchAdminUsers(context);
  expect(fetcher.mock.calls[0]?.[0]).toBe("/api/backend/admin/users?page=3&search=garden");
  expect(fetcher).toHaveBeenCalledOnce();
});

it("discards the Users list and detail caches on denial and drops a late detail response", async () => {
  let detailRequests = 0;
  let listRequests = 0;
  let lateSignal: AbortSignal | null | undefined;
  let finishDetail!: (response: Response) => void;
  const delayedDetail = new Promise<Response>((resolve) => {
    finishDetail = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options?: RequestInit) => {
      if (path.includes("invited_page")) {
        if (++detailRequests === 1) return Response.json({ data: account });
        lateSignal = options?.signal;
        return delayedDetail;
      }
      if (++listRequests === 1) return Response.json({ data: [user], meta });
      return Response.json({ error: "forbidden" }, { status: 403 });
    }),
  );
  const { result } = renderHook(
    () => ({
      client: useQueryClient(),
      list: useAdminUsersList({ search: "", status: "", page: 1 }),
      detail: useAdminUserDetail(user.id, 1),
    }),
    { wrapper: AdminQueryProvider },
  );

  await waitFor(() => expect(result.current.detail.data?.data).toEqual(account));
  expect(result.current.list.data?.meta).toEqual(meta);
  act(() => {
    void result.current.detail.refetch();
  });
  await waitFor(() => expect(lateSignal).toBeDefined());
  await act(async () => {
    await result.current.list.refetch();
  });

  await waitFor(() => expect(result.current.detail.accessDenied).toBe(true));
  expect(lateSignal?.aborted).toBe(true);
  expect(result.current.list.accessDenied).toBe(true);
  expect(result.current.list.data).toBeUndefined();
  expect(result.current.detail.data).toBeUndefined();
  expect(result.current.detail.summary).toBeUndefined();

  await act(async () => {
    finishDetail(Response.json({ data: account }));
  });
  expect(result.current.client.getQueriesData({ queryKey: ["users"] })).toEqual([
    [["users", "list", { search: "", status: "", page: 1 }], { accessDenied: true }],
    [["users", "detail", user.id, "summary"], { accessDenied: true }],
    [["users", "detail", user.id, 1], { accessDenied: true }],
  ]);
  expect(result.current.detail.data).toBeUndefined();
});

it.each([
  { address: { line: "Private address" } },
  { referrer: { name: {} } },
  { invited_users: [null] },
  { id: "04d465b7-8245-4123-b1a5-4cf28e13e4d5" },
  { status: "pending_activation" },
  {
    invited_users: [
      { id: "invitee", name: "Old account", email: null, status: "pending_activation" },
    ],
  },
  { account_actions: ["activate"] },
  { can_edit_shipping_address: "true" },
])("rejects malformed detail fields before publishing the query result (%o)", async (fields) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ data: { ...account, ...fields } })),
  );
  const { result } = renderHook(() => useAdminUserDetail(user.id, 1), {
    wrapper: AdminQueryProvider,
  });
  await waitFor(() => expect(result.current.error?.message).toBe("invalid_response"));
  expect(result.current.data).toBeUndefined();
});

it("applies a saved address to every invited page and summary without overwriting a newer read or denied cache", async () => {
  const saved = {
    id: "04d465b7-8245-4123-b1a5-4cf28e13e4d5",
    recipient_name: user.name,
    phone_number: user.login_phone_number,
    province_code: "66",
    ward_code: "22015",
    address: "12 Orchid Street",
    is_supported: true,
    shipping_fee_vnd: "30000",
    created_at: "2026-11-23T00:00:00Z",
    updated_at: "2026-11-23T00:00:00Z",
  };
  const newer = {
    ...saved,
    address: "Updated from the public site",
    updated_at: "2026-11-24T00:00:00Z",
  };
  let currentAddress: typeof saved | null = null;
  let denied = false;
  const fetcher = vi.fn(async () =>
    denied
      ? Response.json({ error: "forbidden" }, { status: 403 })
      : Response.json({
          data: { ...account, can_edit_shipping_address: true, shipping_address: currentAddress },
        }),
  );
  vi.stubGlobal("fetch", fetcher);
  const { result, rerender } = renderHook(
    ({ page }) => ({ client: useQueryClient(), detail: useAdminUserDetail(user.id, page) }),
    { initialProps: { page: 1 }, wrapper: AdminQueryProvider },
  );
  await waitFor(() => expect(result.current.detail.data?.data.shipping_address).toBeNull());
  rerender({ page: 2 });
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result.current.detail.data?.data.shipping_address).toBeNull());

  act(() => result.current.detail.applyShippingAddress(saved, null));
  await waitFor(() => expect(result.current.detail.summary?.data.shipping_address).toEqual(saved));
  for (const page of [1, 2]) {
    expect(result.current.client.getQueryData(["users", "detail", user.id, page])).toMatchObject({
      payload: { data: { shipping_address: saved, invited_users: [] } },
    });
  }

  currentAddress = newer;
  await act(async () => {
    await result.current.detail.refetch();
  });
  await waitFor(() => expect(result.current.detail.summary?.data.shipping_address).toEqual(newer));
  act(() => result.current.detail.applyShippingAddress(saved, null));
  expect(result.current.detail.summary?.data.shipping_address).toEqual(newer);
  expect(result.current.detail.data?.data.shipping_address).toEqual(newer);

  denied = true;
  await act(async () => {
    await result.current.detail.refetch();
  });
  await waitFor(() => expect(result.current.detail.accessDenied).toBe(true));
  act(() => result.current.detail.applyShippingAddress(saved, newer.updated_at));
  expect(result.current.detail.summary).toBeUndefined();
  expect(result.current.detail.data).toBeUndefined();
  expect(result.current.client.getQueriesData({ queryKey: ["users"] })).toEqual([
    [["users", "detail", user.id, "summary"], { accessDenied: true }],
    [["users", "detail", user.id, 1], { accessDenied: true }],
    [["users", "detail", user.id, 2], { accessDenied: true }],
  ]);
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it("requires fresh authority for another key and never restores an old mutation grant", async () => {
  const responses: Array<(response: Response) => void> = [];
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        responses.push(resolve);
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  const { result, rerender } = renderHook(
    ({ search }) => ({
      list: useAdminUsersList({ search, status: "", page: 1 }),
      mutation: useAdminUsersMutationAccess(),
    }),
    { initialProps: { search: "" }, wrapper: AdminQueryProvider },
  );
  expect(result.current.mutation.captureMutationAccess()).toBeUndefined();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  await act(async () => responses[0]!(Response.json({ data: [user], meta })));
  await waitFor(() => expect(result.current.mutation.canMutate).toBe(true));
  const oldGrant = result.current.mutation.captureMutationAccess();
  expect(oldGrant?.()).toBe(true);
  act(() => {
    void result.current.list.refetch();
  });
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  await act(async () => responses[1]!(Response.json({}, { status: 403 })));
  await waitFor(() => expect(result.current.list.accessDenied).toBe(true));
  rerender({ search: "new" });
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
  expect(result.current.list.accessDenied).toBe(true);
  expect(result.current.mutation.captureMutationAccess()).toBeUndefined();
  await act(async () => responses[2]!(Response.json({ data: [], meta: { ...meta, total: 0 } })));
  await waitFor(() => expect(result.current.mutation.canMutate).toBe(true));
  expect(result.current.list.data?.data).toEqual([]);
  expect(oldGrant?.()).toBe(false);
  expect(result.current.mutation.captureMutationAccess()?.()).toBe(true);
});
