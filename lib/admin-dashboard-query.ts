"use client";

import { CancelledError, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { fetchAdminDashboard, type AdminDashboard } from "@/lib/admin-dashboard";
import type { AdminLocale } from "@/lib/admin-i18n";
import { isApiObject, isProtectedDataError } from "@/lib/client-error";

const dashboardKey = ["admin-dashboard"] as const;
const revisionKey = ["admin-dashboard-access"] as const;

export function useAdminDashboard(locale: AdminLocale) {
  const client = useQueryClient();
  const sessionCurrent = useIsAdminQueryScopeCurrent();
  useQuery({ queryKey: revisionKey, queryFn: skipToken, gcTime: Infinity });
  const revision = () => client.getQueryData<number>(revisionKey) ?? 0;

  return useQuery<{ payload: AdminDashboard; revision: number } | null>({
    queryKey: [...dashboardKey, locale],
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
      const current = () => sessionCurrent() && owner === revision() && !signal.aborted;
      try {
        const data = await fetchAdminDashboard(locale, signal);
        if (!current()) throw new CancelledError();
        return { payload: data, revision: owner };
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
}
