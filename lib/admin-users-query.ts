"use client";

import {
  CancelledError,
  hashKey,
  skipToken,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryFilters,
} from "@tanstack/react-query";
import { useCallback } from "react";
import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import type { AdminLocale } from "@/lib/admin-i18n";
import {
  requireAdminCsaSummary,
  requireAdminUserDetail,
  requireAdminUserRecord,
  requireCoinTransaction,
  requireInvitedUserRecord,
} from "@/lib/admin-users";
import { requirePaginatedList } from "@/lib/api-response";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { apiEnvelope } from "@/lib/client-api";
import { fetchAdminUserMemberships, type MembershipGroup } from "@/lib/csa-customers-query";
import { invalidApiResponse, isProtectedDataError, type ClientApiError } from "@/lib/client-error";
import { adminUserSorts, adminUserStatuses } from "@/lib/types";
import type {
  AdminUserDetail,
  AdminUserListItem,
  AdminUserSort,
  AdminUserStatus,
  CoinHistoryMeta,
  CoinTransaction,
  InvitedAdminUser,
  MembershipStatus,
  PaginationMeta,
  UserInternalTexts,
  UserShippingAddress,
} from "@/lib/types";

export { adminUserStatuses } from "@/lib/types";
export const DEFAULT_ADMIN_USER_SORT = "created_desc";
type ListContext = {
  search: string;
  status: AdminUserStatus | "";
  sort: AdminUserSort;
  page: number;
};
type ListQuery = Omit<ListContext, "status" | "sort"> & {
  status?: AdminUserStatus | "";
  sort?: AdminUserSort;
  hasMembership?: boolean;
  csa?: { locale: AdminLocale; status: MembershipStatus | "" };
};
type SearchReader = Pick<URLSearchParams, "get">;
const usersKey = ["users"] as const;
const listKey = [...usersKey, "list"] as const;
const userKey = (id: string | null) => [...usersKey, "detail", id] as const;
const invitedKey = (id: string | null, page: number) => [...usersKey, "invited", id, page] as const;
const coinsKey = (id: string | null, page: number) => [...usersKey, "coins", id, page] as const;
const accessKey = ["users-access"] as const;
type UsersAccess = { status: "granted" | "denied"; revision: number };
type UsersSnapshot<T> = { payload: T; accessRevision: number };
const denied = { accessDenied: true } as const;
type UsersCache<T> = UsersSnapshot<T> | typeof denied;

function currentUsersSnapshot<T>(cached: UsersCache<T> | undefined, revision: number) {
  return cached && "payload" in cached && cached.accessRevision === revision ? cached : undefined;
}

export function readAdminUsersListContext(params: SearchReader): ListContext {
  const search = (params.get("search") ?? "").trim();
  const status = adminUserStatuses.find((value) => params.get("status") === value) ?? "";
  const sort =
    adminUserSorts.find((value) => params.get("sort") === value) ?? DEFAULT_ADMIN_USER_SORT;
  const page = Number(params.get("page"));
  return {
    search,
    status,
    sort,
    page: Number.isSafeInteger(page) && page > 0 && page <= 10_000 ? page : 1,
  };
}

function usersListSearch({ search, status, sort, page }: ListContext) {
  const parameters = new URLSearchParams();
  if (search) parameters.set("search", search);
  if (status) parameters.set("status", status);
  if (sort !== DEFAULT_ADMIN_USER_SORT) parameters.set("sort", sort);
  if (page > 1) parameters.set("page", String(page));
  const value = parameters.toString();
  return value ? `?${value}` : "";
}

export function adminUsersListHref(params: SearchReader) {
  return "/users" + usersListSearch(readAdminUsersListContext(params));
}

export function adminUserHref(id: string, context: ListContext) {
  return `/users/${encodeURIComponent(id)}${usersListSearch(context)}`;
}

export async function fetchAdminUsers(
  { page, search, status = "", sort, hasMembership, csa }: ListQuery,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ page: String(page), search });
  if (status) params.set("status", status);
  if (sort && sort !== DEFAULT_ADMIN_USER_SORT) params.set("sort", sort);
  if (hasMembership !== undefined) params.set("has_csa_membership", String(hasMembership));
  if (csa) {
    params.set("include_csa", "true");
    params.set("locale", csa.locale);
    if (csa.status) params.set("csa_status", csa.status);
  }
  return requirePaginatedList(
    await apiEnvelope<AdminUserListItem[], PaginationMeta>(`admin/users?${params}`, { signal }),
    (user) => {
      requireAdminUserRecord(user);
      if (hasMembership !== undefined && user.has_csa_membership !== hasMembership)
        throw invalidApiResponse();
      if (hasMembership !== undefined && status && user.status !== status)
        throw invalidApiResponse();
      if (csa) {
        requireAdminCsaSummary(user.csa_summary, user.has_csa_membership);
        if (csa.status && user.csa_summary?.status !== csa.status) throw invalidApiResponse();
      }
    },
    page,
  );
}

function useAdminUsersAccess() {
  return useQuery<UsersAccess>({ queryKey: accessKey, queryFn: skipToken, gcTime: Infinity }).data;
}

export function useAdminUsersMutationAccess() {
  const client = useQueryClient();
  const isCurrent = useIsAdminQueryScopeCurrent();
  const access = useAdminUsersAccess();
  return {
    canMutate: isCurrent() && access?.status === "granted",
    captureMutationAccess() {
      const current = client.getQueryData<UsersAccess>(accessKey);
      if (!isCurrent() || current?.status !== "granted") return;
      return () => {
        const latest = client.getQueryData<UsersAccess>(accessKey);
        return isCurrent() && latest?.status === "granted" && latest.revision === current.revision;
      };
    },
  };
}

function retireUsersAccess(client: QueryClient, revision: number, failedQueryHash?: string) {
  client.setQueryData<UsersAccess>(accessKey, { status: "denied", revision: revision + 1 });
  void client.cancelQueries({
    queryKey: usersKey,
    predicate: (query) => query.queryHash !== failedQueryHash,
  });
  client.setQueriesData({ queryKey: usersKey }, denied);
}

function useAdminUsersRead<T>(
  key: readonly unknown[],
  read: ((signal: AbortSignal) => Promise<T>) | null,
) {
  const client = useQueryClient();
  const isCurrent = useIsAdminQueryScopeCurrent();
  const access = useAdminUsersAccess();
  const accessRevision = access?.revision ?? 0;
  const query = useQuery<UsersCache<T>>({
    queryKey: key,
    queryFn: read
      ? async ({ signal }) => {
          const revision = client.getQueryData<UsersAccess>(accessKey)?.revision ?? 0;
          const current = () =>
            !signal.aborted &&
            isCurrent() &&
            (client.getQueryData<UsersAccess>(accessKey)?.revision ?? 0) === revision;
          try {
            const payload = await read(signal);
            if (!current()) throw new CancelledError();
            if (client.getQueryData<UsersAccess>(accessKey)?.status !== "granted") {
              client.setQueryData<UsersAccess>(accessKey, { status: "granted", revision });
            }
            return { payload, accessRevision: revision };
          } catch (error) {
            if (!isProtectedDataError(error) || !current()) throw error;

            // The Core admin permission is shared by all Users list and detail reads.
            retireUsersAccess(client, revision, hashKey(key));
            return denied;
          }
        }
      : skipToken,
  });
  const accessDenied =
    !isCurrent() ||
    access?.status === "denied" ||
    (query.data !== undefined && "accessDenied" in query.data);
  return {
    data: accessDenied ? undefined : currentUsersSnapshot(query.data, accessRevision)?.payload,
    accessDenied,
    accessRevision,
    waitingForConnection: query.fetchStatus === "paused",
    error: query.error,
    isPending: query.isPending,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}

export function useAdminUsersList(context: ListQuery, enabled = true) {
  return useAdminUsersRead(
    [...listKey, context],
    enabled ? (signal) => fetchAdminUsers(context, signal) : null,
  );
}

export function useAdminUserDetail(userId: string | null, locale: AdminLocale) {
  const client = useQueryClient();
  const isCurrent = useIsAdminQueryScopeCurrent();
  const id = userId && UUID_PATH_SEGMENT.test(userId) ? userId.toLowerCase() : null;
  const query = useAdminUsersRead(
    [...userKey(id), locale],
    id
      ? async (signal) => {
          const result = await apiEnvelope<AdminUserDetail>(`admin/users/${id}?locale=${locale}`, {
            signal,
          });
          requireAdminUserDetail(result.data, id);
          return result;
        }
      : null,
  );
  const revision = query.accessRevision;
  const hasCurrentAccess = useCallback(() => {
    const access = client.getQueryData<UsersAccess>(accessKey);
    return isCurrent() && access?.status === "granted" && access.revision === revision;
  }, [client, isCurrent, revision]);
  const retireAccess = useCallback(() => {
    if (hasCurrentAccess()) retireUsersAccess(client, revision);
  }, [client, hasCurrentAccess, revision]);

  type Detail = NonNullable<typeof query.data>;
  const alternateLocale = locale === "vi" ? "en" : "vi";
  // A cold locale change can keep this record mounted while the localized read runs.
  const alternateDetail =
    !query.data &&
    !query.accessDenied &&
    (query.error as ClientApiError | null)?.status !== 404 &&
    id &&
    hasCurrentAccess()
      ? client.getQueryState<UsersCache<Detail>, ClientApiError>([...userKey(id), alternateLocale])
      : undefined;
  const retainedDetail =
    alternateDetail?.error?.status === 404
      ? undefined
      : currentUsersSnapshot(alternateDetail?.data, revision)?.payload;

  function updateUserDetail(update: (detail: AdminUserDetail) => AdminUserDetail | undefined) {
    if (!id || !hasCurrentAccess()) return;
    client.setQueriesData<UsersCache<Detail>>({ queryKey: userKey(id) }, (cached) => {
      const snapshot = currentUsersSnapshot(cached, revision);
      if (!snapshot) return;
      const data = update(snapshot.payload.data);
      if (!data) return;
      return { ...snapshot, payload: { ...snapshot.payload, data } };
    });
  }

  return {
    ...query,
    data: query.data ?? retainedDetail,
    retireAccess,
    readCurrentData() {
      if (!id || !hasCurrentAccess()) return undefined;
      const state = client.getQueryState<UsersCache<Detail>>([...userKey(id), locale]);
      if (state?.error || state?.fetchStatus !== "idle") return undefined;
      return currentUsersSnapshot(state.data, revision)?.payload.data;
    },
    async refreshData() {
      const latest = await query.refetch({ cancelRefetch: false });
      if (latest.error) throw latest.error;
      const snapshot = currentUsersSnapshot(latest.data, revision);
      return hasCurrentAccess() ? snapshot?.payload.data : undefined;
    },
    applyShippingAddress(saved: UserShippingAddress, expectedVersion: string | null) {
      if (!id || !hasCurrentAccess()) return;
      const filters = { queryKey: userKey(id) };
      // A first read in another locale must also be replaced after a confirmed write.
      void client.cancelQueries(filters);
      updateUserDetail((detail) => {
        if (detail.can_edit_shipping_address !== true) return;
        const version = detail.shipping_address?.updated_at ?? null;
        // A concurrent read may already have a newer address than this write response.
        if (version !== expectedVersion && version !== saved.updated_at) return;
        return { ...detail, shipping_address: saved };
      });
      return client.invalidateQueries(filters);
    },
    applyInternalTexts(saved: UserInternalTexts) {
      if (!id || !hasCurrentAccess()) return;
      const filters = { queryKey: userKey(id) };
      // Replace overlapping reads that could still return the texts from before the write.
      void client.cancelQueries(filters);
      updateUserDetail((detail) =>
        detail.can_edit_internal_texts === true ? { ...detail, ...saved } : undefined,
      );
      return client.invalidateQueries(filters);
    },
    applyPointsBalance(balance: number) {
      if (!id || !hasCurrentAccess()) return;
      type UsersPage = Awaited<ReturnType<typeof fetchAdminUsers>>;
      const detailFilters = { queryKey: userKey(id) };
      const listFilters: QueryFilters = {
        queryKey: listKey,
        predicate: ({ state }) => {
          const cached = state.data as UsersCache<UsersPage> | undefined;
          return (
            cached === undefined ||
            currentUsersSnapshot(cached, revision)?.payload.data.some((user) => user.id === id) ===
              true
          );
        },
      };
      // Replace overlapping reads that could still return the balance from before the receipt.
      const inFlight = new Set(
        [detailFilters, listFilters].flatMap((filters) =>
          client
            .getQueryCache()
            .findAll({ ...filters, fetchStatus: "fetching" })
            .map(({ queryHash }) => queryHash),
        ),
      );
      const pending: QueryFilters = { predicate: ({ queryHash }) => inFlight.has(queryHash) };
      if (inFlight.size) void client.cancelQueries(pending);

      updateUserDetail((detail) => ({ ...detail, points_balance: balance }));
      client.setQueriesData<UsersCache<UsersPage>>(listFilters, (cached) => {
        const snapshot = currentUsersSnapshot(cached, revision);
        if (!snapshot) return;
        const data = snapshot.payload.data.map((user) =>
          user.id === id ? { ...user, points_balance: balance } : user,
        );
        return { ...snapshot, payload: { ...snapshot.payload, data } };
      });

      if (inFlight.size) void client.refetchQueries({ ...pending, type: "active" });
    },
  };
}

export function useAdminInvitedUsers(userId: string | null, page: number) {
  const id = userId && UUID_PATH_SEGMENT.test(userId) ? userId.toLowerCase() : null;
  return useAdminUsersRead(
    invitedKey(id, page),
    id
      ? async (signal) =>
          requirePaginatedList(
            await apiEnvelope<InvitedAdminUser[], PaginationMeta>(
              `admin/users/${id}/invited-users?page=${page}`,
              { signal },
            ),
            requireInvitedUserRecord,
            page,
          )
      : null,
  );
}

export function useAdminUserCoins(userId: string | null, page: number) {
  const id = userId && UUID_PATH_SEGMENT.test(userId) ? userId.toLowerCase() : null;
  return useAdminUsersRead(
    coinsKey(id, page),
    id
      ? async (signal) => {
          const result = requirePaginatedList(
            await apiEnvelope<CoinTransaction[], CoinHistoryMeta>(
              `admin/users/${id}/coins?page=${page}`,
              { signal },
            ),
            requireCoinTransaction,
            page,
          );
          if (!Number.isSafeInteger(result.meta.balance) || result.meta.balance < 0) {
            throw invalidApiResponse();
          }
          return result;
        }
      : null,
  );
}

export function useRefreshAdminUsers() {
  const client = useQueryClient();
  return async (id?: string) => {
    await Promise.all([
      client.invalidateQueries({ queryKey: listKey }),
      ...(id ? [client.invalidateQueries({ queryKey: userKey(id) })] : []),
    ]);
  };
}

const membershipKey = (id: string | null) => [...usersKey, "memberships", id] as const;

export function useAdminUserMemberships(
  userId: string | null,
  locale: AdminLocale,
  group: MembershipGroup,
  page: number,
  enabled: boolean,
) {
  const id = userId && UUID_PATH_SEGMENT.test(userId) ? userId.toLowerCase() : null;
  const key = [...membershipKey(id), locale, group, page];
  const query = useAdminUsersRead(
    key,
    enabled && id
      ? (signal) => fetchAdminUserMemberships(id, locale, page, group, undefined, signal)
      : null,
  );
  return {
    ...query,
    async refreshSuggestedStartDate() {
      const latest = await query.refetch({ cancelRefetch: false });
      if (latest.error) throw latest.error;
      return currentUsersSnapshot(latest.data, query.accessRevision)?.payload.meta
        .next_available_start_date;
    },
  };
}

export async function refreshAdminMembershipOwner(
  client: QueryClient,
  userId: string,
  historyMayHaveChanged = true,
) {
  const id = userId.toLowerCase();
  const listHashes = new Set(
    client
      .getQueryCache()
      .findAll({
        queryKey: listKey,
        predicate: ({ queryKey, state }) => {
          const context = queryKey[listKey.length] as ListQuery | undefined;
          if (!context) return false;
          if (context.csa || (historyMayHaveChanged && context.hasMembership !== undefined))
            return true;
          if (!historyMayHaveChanged) return false;
          const cached = state.data as
            UsersCache<Awaited<ReturnType<typeof fetchAdminUsers>>> | undefined;
          return (
            state.fetchStatus !== "idle" ||
            Boolean(
              cached && "payload" in cached && cached.payload.data.some((user) => user.id === id),
            )
          );
        },
      })
      .map(({ queryHash }) => queryHash),
  );
  const filters: QueryFilters[] = [
    { queryKey: userKey(id) },
    { queryKey: membershipKey(id) },
    { queryKey: listKey, predicate: ({ queryHash }) => listHashes.has(queryHash) },
  ];
  // Invalidation alone can reuse a pending fetch when the cache has no data yet.
  await Promise.all(filters.map((filter) => client.cancelQueries(filter)));
  await Promise.all(filters.map((filter) => client.invalidateQueries(filter)));
}
