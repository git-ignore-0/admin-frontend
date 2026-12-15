"use client";

import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";

import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { apiErrorContext, type ClientApiError } from "@/lib/client-error";
import {
  captureFarmDetail,
  publishFarmDetail,
  verifiedFarmDetail,
} from "@/lib/farm-detail-snapshot";
import {
  confirmFarmGone,
  farmAccess,
  farmAccessDenied,
  farmDeleteFilters,
  farmDeleteSupplyWriteFilters,
  farmDetailWritePending,
  farmFarmerLinkBlocksDelete,
  farmNotFound,
  isFarmGone,
  retireFarmAccess,
} from "@/lib/farm-query";
import { deleteFarm, farmDeleteCapability, getFarm, parseFarmDeleteReasons } from "@/lib/farms-api";
import type { FarmDeleteReason } from "@/lib/types";

type DeleteRejection = {
  code: "farm_in_use" | "farm_product_changed" | "farm_delete_protected";
  reasons?: FarmDeleteReason[];
};
type DeleteIssue = {
  verification?: "verified" | "failed";
} & (
  | { kind: "uncertain"; rejection?: DeleteRejection; onConfirmed: () => void }
  | { kind: "rejected"; rejection: DeleteRejection }
);
type DeleteAttempt =
  | { kind: "delete"; issue?: DeleteIssue; revision?: string }
  | { kind: "verify"; issue: DeleteIssue };
type DeleteResult = { issue?: DeleteIssue; rejection?: unknown };

function rejection(cause: unknown): DeleteRejection | undefined {
  const { status, message } = (cause ?? {}) as ClientApiError;
  if (status !== 409) return;
  if (message === "farm_in_use") {
    const reasons = parseFarmDeleteReasons(apiErrorContext<{ reasons?: unknown }>(cause)?.reasons);
    return { code: message, reasons: reasons?.length ? reasons : undefined };
  }
  if (message === "farm_product_changed" || message === "farm_delete_protected") {
    return { code: message };
  }
}

function mayConfirmAgain(issue: DeleteIssue | undefined) {
  return (
    issue?.kind === "uncertain" &&
    issue.verification === "verified" &&
    issue.rejection?.code !== "farm_delete_protected"
  );
}

function uncertain(cause: unknown) {
  const { status, message } = (cause ?? {}) as ClientApiError;
  return (
    !status ||
    status === 408 ||
    status === 404 ||
    status >= 500 ||
    message === "invalid_response" ||
    message === "request_timeout"
  );
}

export function useFarmDeletion(farmId: string) {
  const client = useQueryClient();
  const isCurrent = useIsAdminQueryScopeCurrent();
  const cache = client.getMutationCache();
  const filters = farmDeleteFilters(farmId);
  const states = useMutationState<{
    status: string;
    attempt?: DeleteAttempt;
    result?: DeleteResult;
  }>({
    filters,
    select: ({ state }) => ({
      status: state.status,
      attempt: state.variables as DeleteAttempt | undefined,
      result: state.data as DeleteResult | undefined,
    }),
  });
  const latest = states.at(-1);
  const pending = latest?.status === "pending";
  const issue = pending ? latest?.attempt?.issue : latest?.result?.issue;

  const { mutateAsync } = useMutation({
    mutationKey: filters.mutationKey,
    gcTime: Infinity,
    mutationFn: async (attempt: DeleteAttempt): Promise<DeleteResult> => {
      const { revision } = farmAccess(client);
      const permitted = () =>
        isCurrent() &&
        farmAccess(client).revision === revision &&
        !farmAccess(client).error &&
        !isFarmGone(client, farmId);
      // A route entry can settle the same attempt before an explicit verification.
      const unresolved = attempt.issue?.kind === "uncertain" ? attempt.issue : undefined;
      const changed = unresolved?.onConfirmed ?? captureDashboardChange();
      const acceptError = (cause: unknown) => {
        if (!isCurrent()) return false;
        if (farmAccessDenied(cause)) retireFarmAccess(client, cause);
        if (!permitted()) return false;
        if (farmNotFound(cause)) {
          unresolved?.onConfirmed();
          confirmFarmGone(client, farmId);
          return false;
        }
        return true;
      };
      if (!permitted()) return {};
      let check: DeleteIssue;
      if (attempt.kind === "verify") check = attempt.issue;
      else {
        try {
          await deleteFarm(farmId, attempt.revision);
          if (permitted()) confirmFarmGone(client, farmId);
          return {};
        } catch (cause) {
          if (!acceptError(cause)) return {};
          const rejected = rejection(cause);
          if (!rejected) {
            return uncertain(cause) || unresolved
              ? { issue: { kind: "uncertain", onConfirmed: changed } }
              : { rejection: cause };
          }
          // A definite result for a new request cannot settle an earlier request.
          check = unresolved
            ? { kind: "uncertain", rejection: rejected, onConfirmed: changed }
            : { kind: "rejected", rejection: rejected };
        }
      }

      const before = captureFarmDetail(client, farmId);
      try {
        const snapshot = await getFarm(farmId);
        if (!permitted()) return {};
        const verified = publishFarmDetail(client, snapshot, before, "read");
        const capability = farmDeleteCapability(verified?.capabilities);
        return capability &&
          check.kind === "rejected" &&
          check.rejection.code !== "farm_delete_protected"
          ? {}
          : { issue: { ...check, verification: capability ? "verified" : "failed" } };
      } catch (cause) {
        return acceptError(cause) ? { issue: { ...check, verification: "failed" } } : {};
      }
    },
  });

  /** ``revision`` is the supply revision the confirmation showed; ``delete`` sends only that. */
  function run(kind: DeleteAttempt["kind"], revision?: string) {
    const previous = cache.findAll(filters).at(-1);
    if (
      previous?.state.status === "pending" ||
      isFarmGone(client, farmId) ||
      !isCurrent() ||
      farmAccess(client).error ||
      farmDetailWritePending(client, farmId)
    )
      return;
    const oldIssue = (previous?.state.data as DeleteResult | undefined)?.issue;
    let attempt: DeleteAttempt;
    if (kind === "verify") {
      if (!oldIssue) return;
      attempt = { kind, issue: oldIssue };
    } else {
      // The deletion names the supply the confirmation showed, never a newer read.
      const shown = farmDeleteCapability(verifiedFarmDetail(client, farmId)?.capabilities);
      if (
        shown?.allowed !== true ||
        shown.revision !== revision ||
        cache.find(farmDeleteSupplyWriteFilters(farmId)) ||
        farmFarmerLinkBlocksDelete(client, farmId) ||
        (oldIssue && !mayConfirmAgain(oldIssue))
      )
        return;
      attempt = {
        kind,
        issue: oldIssue,
        revision: shown.revision,
      };
    }
    const operation = mutateAsync(attempt).then((result) => {
      if (!result.issue) {
        const entry = cache.find({
          ...filters,
          predicate: (row) => row.state.variables === attempt,
        });
        if (entry) cache.remove(entry);
      }
      return result;
    });
    if (previous) cache.remove(previous);
    return operation;
  }

  return { pending, issue, mayConfirmAgain: mayConfirmAgain(issue), run };
}
