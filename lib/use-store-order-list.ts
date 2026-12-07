"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import type { ApiEnvelope } from "@/lib/client-api";
import { isProtectedDataError, isRequestCanceled } from "@/lib/client-error";
import {
  listStoreOrders,
  storeOrderListRevisionKey,
  storeOrderStatusQuery,
  storeOrderHasDeadline,
  storeDeadlineRemainingMs,
  type StoreOrderCreatedBy,
  type StoreOrderDisplayStatus,
} from "@/lib/store-orders";
import type { PaginationMeta, StoreOrder, StoreOrderSort, StorePaymentStatus } from "@/lib/types";

type OrderPage = ApiEnvelope<StoreOrder[], PaginationMeta> & {
  receivedAt: number;
  userId?: string;
};
const MAX_CACHED_PAGES = 24;

/** Cache belongs to this mounted list; explicit reload invalidates every tab. */
export function useStoreOrderList({
  userId,
  enabled,
  retire,
  page,
  onPage,
  isCurrentLocation,
  search,
  sort,
  status,
  paymentStatus,
  createdBy,
  getErrorMessage,
}: {
  userId?: string;
  enabled: boolean;
  retire: boolean;
  page: number;
  onPage: (page: number) => void;
  isCurrentLocation: () => boolean;
  search: string;
  sort: StoreOrderSort;
  status: StoreOrderDisplayStatus | "";
  paymentStatus: StorePaymentStatus | "";
  createdBy: StoreOrderCreatedBy | "";
  getErrorMessage: (error: unknown) => string;
}) {
  const isSessionCurrent = useIsAdminQueryScopeCurrent();
  const { data: revision = 0 } = useQuery<number>({
    queryKey: storeOrderListRevisionKey,
    queryFn: skipToken,
  });
  const [cache, setCache] = useState<Map<string, OrderPage>>(() => new Map());
  const [failure, setFailure] = useState<{ key?: string; message: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState<string | null>(null);
  const requestId = useRef(0);
  const expiredReloads = useRef(new Set<string>());
  const denied = failure !== null && failure.key === undefined;
  const key = JSON.stringify([
    revision,
    userId,
    search,
    sort,
    status,
    paymentStatus,
    createdBy,
    page,
  ]);
  const activeKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    activeKey.current = enabled ? key : null;
    return () => {
      activeKey.current = null;
    };
  }, [enabled, key]);
  useEffect(() => {
    if (!retire) return;
    setCache(new Map());
    setRefreshKey(null);
    expiredReloads.current.clear();
  }, [retire]);
  useEffect(() => {
    setCache((previous) => (previous.size ? new Map() : previous));
    expiredReloads.current.clear();
  }, [revision]);
  const retireAccess = useCallback((message: string) => {
    requestId.current += 1;
    setCache(new Map());
    setRefreshKey(null);
    expiredReloads.current.clear();
    setFailure({ message });
  }, []);
  const failedCurrentPage = failure?.key === key;
  const allKey = JSON.stringify([revision, userId, search, sort, "", "", "", 1]);
  const payload = useMemo(() => {
    const exact = cache.get(key);
    if (exact) return exact;
    const all = cache.get(allKey);
    // A partial server page must never be mistaken for the whole collection.
    if (
      userId !== undefined ||
      (!status && !paymentStatus && !createdBy) ||
      !all?.meta ||
      all.meta.page !== 1 ||
      all.data.length !== all.meta.total
    )
      return null;
    const filter = storeOrderStatusQuery(status);
    const filtered = all.data.filter(
      (order) =>
        (!filter.status || order.status === filter.status) &&
        (!paymentStatus || order.payment_status === paymentStatus) &&
        (!createdBy || order.created_by_admin === (createdBy === "admin")),
    );
    const pageSize = all.meta.page_size;
    return {
      data: filtered.slice((page - 1) * pageSize, page * pageSize),
      meta: { page, page_size: pageSize, total: filtered.length },
      receivedAt: all.receivedAt,
    };
  }, [cache, key, allKey, status, paymentStatus, createdBy, page, userId]);

  useEffect(() => {
    const current = ++requestId.current;
    const controller = new AbortController();
    const isCurrent = () =>
      current === requestId.current &&
      activeKey.current === key &&
      isSessionCurrent() &&
      isCurrentLocation();
    async function loadPage() {
      try {
        const next = await listStoreOrders(
          {
            userId,
            page,
            search,
            sort,
            paymentStatus,
            createdBy,
            ...storeOrderStatusQuery(status),
          },
          controller.signal,
        );
        if (!isCurrent()) return;
        const pageResult = { ...next, receivedAt: performance.now(), userId };
        if (next.meta) {
          const lastPage = Math.max(1, Math.ceil(next.meta.total / next.meta.page_size));
          if (page > lastPage) {
            // Orders can leave a filtered list while another admin is viewing it.
            // Drop older pages too, then fetch the last remaining valid page.
            setCache(new Map([[key, pageResult]]));
            setFailure(null);
            onPage(lastPage);
            return;
          }
        }
        setCache((previous) => {
          const pages = new Map(previous);
          pages.delete(key);
          pages.set(key, pageResult);
          if (pages.size > MAX_CACHED_PAGES) {
            const oldest = pages.keys().next().value;
            if (oldest !== undefined) pages.delete(oldest);
          }
          return pages;
        });
        setFailure(null);
      } catch (error) {
        if (!isCurrent() || isRequestCanceled(error, controller.signal)) return;
        const message = getErrorMessage(error);
        if (isProtectedDataError(error)) {
          retireAccess(message);
        } else {
          // A failed retry does not restore access denied by an earlier read.
          setFailure({ key: denied ? undefined : key, message });
        }
      } finally {
        if (current === requestId.current && isSessionCurrent()) {
          setRefreshKey((value) => (value === key ? null : value));
        }
      }
    }
    if (
      enabled &&
      isCurrentLocation() &&
      (refreshKey === key || (!denied && !payload && !failedCurrentPage))
    ) {
      void loadPage();
    }
    return () => {
      if (current === requestId.current) requestId.current += 1;
      controller.abort();
    };
  }, [
    denied,
    enabled,
    failedCurrentPage,
    getErrorMessage,
    isCurrentLocation,
    isSessionCurrent,
    key,
    onPage,
    page,
    payload,
    search,
    sort,
    status,
    paymentStatus,
    createdBy,
    userId,
    refreshKey,
    retireAccess,
  ]);

  const reload = useCallback(() => {
    if (!enabled || !isSessionCurrent() || !isCurrentLocation()) return;
    setCache(payload ? new Map([[key, payload]]) : new Map());
    if (!denied) setFailure(null);
    setRefreshKey(key);
  }, [denied, enabled, isCurrentLocation, isSessionCurrent, key, payload]);
  useEffect(() => {
    if (!enabled) return;
    const now = performance.now();
    // Cached waiting orders may expire into the currently empty cancelled tab.
    // Observe every known page, not only its visible filtered projection.
    const due = [...cache.values()]
      .filter((cached) => cached.userId === userId)
      .flatMap((cached) =>
        cached.data
          .filter(
            (order) =>
              storeOrderHasDeadline(order) &&
              !expiredReloads.current.has(`${order.id}:${order.expires_at}`),
          )
          .map((order) => ({
            order,
            delay: storeDeadlineRemainingMs(order, cached.receivedAt, now),
          }))
          .filter(
            (item): item is { order: StoreOrder; delay: number } =>
              item.delay !== null && Number.isFinite(item.delay),
          ),
      );
    if (!due.length) return;
    const first = Math.min(...due.map((item) => item.delay));
    const timer = window.setTimeout(() => {
      for (const item of due) {
        if (item.delay <= first)
          expiredReloads.current.add(`${item.order.id}:${item.order.expires_at}`);
      }
      // Refresh authoritative states and counts; never mark an order cancelled locally.
      reload();
    }, first);
    return () => window.clearTimeout(timer);
  }, [cache, enabled, reload, userId]);

  const error = denied || failure?.key === key ? (failure?.message ?? "") : "";
  return {
    items: !enabled || denied ? null : (payload?.data ?? null),
    meta: !enabled || denied ? null : (payload?.meta ?? null),
    loading: enabled && (refreshKey === key || (!payload && !error)),
    error: enabled ? error : "",
    accessDenied: denied,
    retireAccess,
    reload,
  };
}
