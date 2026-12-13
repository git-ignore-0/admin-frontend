"use client";

import { CancelledError, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { fetchAdminDashboard, type AdminDashboard } from "@/lib/admin-dashboard";
import type { AdminLocale } from "@/lib/admin-i18n";
import { isApiObject, isProtectedDataError } from "@/lib/client-error";
import { dashboardKey } from "@/lib/admin-dashboard-cache";
import { adminTodayIso } from "@/lib/admin-date";

const DASHBOARD_STALE_TIME_MS = 30_000;
const revisionKey = ["admin-dashboard-access"] as const;

export function useAdminDashboard(locale: AdminLocale, today: string) {
  const client = useQueryClient();
  const sessionCurrent = useIsAdminQueryScopeCurrent();
  useQuery({ queryKey: revisionKey, queryFn: skipToken, gcTime: Infinity });
  const revision = () => client.getQueryData<number>(revisionKey) ?? 0;

  const query = useQuery<{
    payload: AdminDashboard;
    revision: number;
    requestedDay: string;
  } | null>({
    queryKey: [...dashboardKey, locale],
    // A cleared locale must always revalidate, even if null was just written.
    staleTime: ({ state }) =>
      state.data && state.status === "success" ? DASHBOARD_STALE_TIME_MS : 0,
    // TanStack may already have resolved a sibling promise when cancellation runs.
    // Recheck ownership at the synchronous cache write, after that promise settles.
    structuralSharing: (previous, incoming) => {
      if (incoming === null || !sessionCurrent()) return null;
      return isApiObject(incoming) && incoming.revision === revision()
        ? incoming
        : (previous ?? null);
    },
    queryFn: async ({ signal }) => {
      const owner = revision();
      const requestedDay = adminTodayIso();
      const current = () => sessionCurrent() && owner === revision() && !signal.aborted;
      try {
        const data = await fetchAdminDashboard(locale, signal);
        if (!current()) throw new CancelledError();
        return { payload: data, revision: owner, requestedDay };
      } catch (error) {
        if (isProtectedDataError(error) && current()) {
          client.setQueryData(revisionKey, owner + 1);
          // Cancel sibling reads before clearing their data so cancellation cannot roll it back.
          // Leave the failing observer attached to report its own error and allow manual recovery.
          void client.cancelQueries({
            queryKey: dashboardKey,
            predicate: ({ queryKey }) => queryKey[1] !== locale,
          });
          client.setQueriesData({ queryKey: dashboardKey }, null);
        }
        throw error;
      }
    },
  });

  const { data, refetch, fetchStatus, errorUpdatedAt, isError } = query;
  useEffect(() => {
    // Track the request day, not the server payload. A lagging response must not loop.
    if (!data || fetchStatus !== "idle" || data.requestedDay >= today) return;
    if (isError && adminTodayIso(new Date(errorUpdatedAt)) === today) return;
    void refetch({ cancelRefetch: false });
  }, [today, data, fetchStatus, refetch, isError, errorUpdatedAt]);
  return query;
}
