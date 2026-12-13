"use client";

import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import {
  useIsMutating,
  useMutation,
  useMutationState,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useLayoutEffect, useRef, useState } from "react";

import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { apiErrorContext, type ClientApiError } from "@/lib/client-error";
import { invalidateFarmDetail } from "@/lib/farm-detail-snapshot";
import {
  farmAccess,
  farmAccessDenied,
  farmBulkBlocksWrite,
  farmDeleteBlocksWrite,
  farmListKey,
  farmProductBulkRemoveBlocksWrite,
  farmProductLinkBlocksWrite,
  farmSupplyKey,
  farmSupplyWriteKey,
  retireFarmAccess,
  useFarmBulkBlocksWrite,
  useFarmDeleteBlocksWrite,
  useFarmProductBulkRemoveBlocksWrite,
  useFarmProductLinkBlocksWrite,
} from "@/lib/farm-query";
import {
  cancelFarmStockBatch,
  createFarmStockWriteOff,
  getFarmProduct,
  getFarmStockBatch,
  deleteFarmProduct,
  deleteFarmStockBatch,
  parseFarmSourceBlocker,
  updateFarmStockBatch,
} from "@/lib/farms-api";
import { isUncertainFarmSupplyWrite } from "@/lib/farm-stock";
import { stockReportKey } from "@/lib/stock-ledger-api";
import {
  farmSourceQuery,
  invalidateFarmProductLinks,
  type FarmBatchFilter,
} from "@/lib/farm-supply-query";
import type {
  FarmProductDetail,
  FarmSourceBlocker,
  FarmStockBatch,
  StockBatchInput,
  StockWriteOffInput,
} from "@/lib/types";

type SourceAction<Kind extends string> = { kind: Kind; source: FarmProductDetail };
type BatchAction<Kind extends string> = SourceAction<Kind> & {
  batch: FarmStockBatch;
};
export type FarmSupplyAction =
  | SourceAction<"delete_source">
  | BatchAction<"edit">
  | BatchAction<"cancel">
  | BatchAction<"delete">
  // The dialog fills the intent, including its idempotency key, on submit.
  | (BatchAction<"write_off"> & { writeOff?: StockWriteOffInput });
type Attempt = { action: FarmSupplyAction; input?: StockBatchInput; startedAt: number };
type Failure = {
  type: "uncertain" | "conflict" | "rejected";
  cause: unknown;
  blocker?: FarmSourceBlocker;
};
/** ``not_applied``: Core still shows the record as the request found it, so it can be retried. */
type Review = "matches" | "changed" | "not_applied" | "unknown";

const guardsWithoutRevisionChange = new Set([
  "stock_reserved",
  "stock_sold",
  "write_off_exceeds_remaining",
  "stock_batch_expired",
  "stock_batch_cancelled",
  "stock_batch_in_use",
  "farm_product_in_use",
  "idempotency_conflict",
]);

/** A review that says what Core holds, so the attempt can be closed and the write unlocked. */
export function settledFarmSupplyReview(review: Review | null) {
  return review === "matches" || review === "changed" || review === "not_applied";
}

export function sameFarmSourceRevision(a: FarmProductDetail, b: FarmProductDetail) {
  return (
    a.id === b.id &&
    a.version === b.version &&
    a.supply_generation === b.supply_generation &&
    a.supply_status === b.supply_status
  );
}

function batchMatchesInput(batch: FarmStockBatch, input: StockBatchInput | undefined) {
  return Boolean(
    input &&
    batch.start_date === input.start_date &&
    batch.end_date === input.end_date &&
    batch.quantity_units === input.quantity_units &&
    (input.sale_mode === undefined || batch.sale_mode === input.sale_mode),
  );
}

/**
 * Settles source deletions left unconfirmed (no dialog open to check them) from Core:
 * a missing link, or one with a new id, was deleted; the same link id was not, since
 * deleting removes the row. A read that fails keeps the deletion pending.
 */
export async function settleFarmSourceDeletions(
  client: QueryClient,
  farmId: string,
  { productId, isCurrent }: { productId?: string; isCurrent: () => boolean },
) {
  const cache = client.getMutationCache();
  const changed = captureDashboardChange();
  const entries = cache.findAll({
    mutationKey: farmSupplyWriteKey(farmId),
    status: "error",
    predicate: ({ state }) => {
      const action = (state.variables as Attempt | undefined)?.action;
      return (
        action?.kind === "delete_source" &&
        (!productId || action.source.product_id === productId) &&
        !farmAccessDenied(state.error) &&
        isUncertainFarmSupplyWrite(state.error)
      );
    },
  });
  await Promise.all(
    entries.map(async (entry) => {
      const { source } = (entry.state.variables as Attempt).action;
      // Read Core directly: a shared query read is cancelled when its dialog unmounts,
      // and a cancelled read resolves to the cached (pre-delete) row.
      const row = await getFarmProduct(farmId, source.product_id).catch((cause: unknown) =>
        (cause as ClientApiError | null)?.status === 404 ? null : undefined,
      );
      if (row === undefined || !isCurrent() || !cache.getAll().includes(entry)) return;
      cache.remove(entry);
      if (!row || row.id !== source.id) changed();
      if (!row || !sameFarmSourceRevision(row, source))
        invalidateFarmProductLinks(client, farmId, [source.product_id], true);
    }),
  );
}

async function writeSupply({ action, input }: Attempt) {
  const { source } = action;
  const { farm_id, product_id } = source;
  if (action.kind === "delete_source") return deleteFarmProduct(farm_id, product_id, source);
  if (action.kind === "cancel")
    return cancelFarmStockBatch(farm_id, product_id, action.batch.id, action.batch.version, source);
  if (action.kind === "delete")
    return deleteFarmStockBatch(farm_id, product_id, action.batch.id, action.batch.version);
  if (action.kind === "write_off") {
    if (!action.writeOff) throw new Error("validation_error");
    return createFarmStockWriteOff(farm_id, product_id, action.batch, action.writeOff, source);
  }
  if (!input) throw new Error("validation_error");
  return updateFarmStockBatch(
    farm_id,
    product_id,
    action.batch.id,
    { ...input, version: action.batch.version },
    source,
  );
}

export function useFarmSourceWrite(
  farmId: string,
  productId: string,
  onAccessLost?: (cause: unknown) => void,
) {
  const client = useQueryClient();
  const currentSession = useIsAdminQueryScopeCurrent();
  const scope = farmSupplyKey(farmId);
  const writeScope = farmSupplyWriteKey(farmId);
  const mutationKey = [...writeScope, "source", productId];
  const supplyWriting = useIsMutating({ mutationKey: writeScope }) > 0;
  const deletionLocked = useFarmDeleteBlocksWrite(farmId);
  const bulkLocked = useFarmBulkBlocksWrite(farmId);
  const linkingLocked = useFarmProductLinkBlocksWrite(farmId);
  const removalLocked = useFarmProductBulkRemoveBlocksWrite(farmId);
  const isWriting = supplyWriting || deletionLocked || bulkLocked || linkingLocked || removalLocked;
  // Only uncertain outcomes survive the finally block until review or session retirement.
  const mutation = useMutation({ mutationKey, mutationFn: writeSupply, gcTime: Infinity });
  const cache = client.getMutationCache();
  const [unconfirmed] = useMutationState({
    filters: { mutationKey, exact: true, status: "error" },
    select: (entry) => entry,
  })
    .filter(
      ({ state }) => !farmAccessDenied(state.error) && isUncertainFarmSupplyWrite(state.error),
    )
    .slice(-1);
  const mounted = useRef(false);
  const operation = useRef(false);
  const recoveryRead = useRef<QueryKey | null>(null);
  const [localFailure, setFailure] = useState<Failure | null>(null);
  const failure =
    localFailure ??
    (unconfirmed ? { type: "uncertain" as const, cause: unconfirmed.state.error } : null);
  const [review, setReview] = useState<Review | null>(null);
  const [checking, setChecking] = useState(false);
  const submitted = useRef<Attempt | null>(null);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const key = recoveryRead.current;
      queueMicrotask(() => {
        if (
          !mounted.current &&
          key &&
          client.getQueryCache().find({ queryKey: key, exact: true })?.getObserversCount() === 0
        ) {
          void client.cancelQueries({ queryKey: key, exact: true });
        }
      });
    };
  }, [client]);

  function reset() {
    if (unconfirmed) cache.remove(unconfirmed);
    submitted.current = null;
    setFailure(null);
    setReview(null);
  }

  function active() {
    return currentSession() && mounted.current;
  }

  function sameAccess(revision: number) {
    const access = farmAccess(client);
    return currentSession() && access.revision === revision && !access.error;
  }

  function retireIfDenied(cause: unknown) {
    if (!currentSession() || !farmAccessDenied(cause)) return false;
    retireFarmAccess(client, cause);
    if (mounted.current) onAccessLost?.(cause);
    return true;
  }

  function refreshDependents(kind: FarmSupplyAction["kind"], observedWrite: boolean) {
    const lifecycle = kind === "delete_source";
    void client.invalidateQueries({
      queryKey: [...scope, "batches", productId],
      refetchType: lifecycle ? "none" : "active",
    });
    if (!observedWrite) return;
    void client.invalidateQueries({ queryKey: stockReportKey });
    void client.invalidateQueries({ queryKey: [...scope, "list"] });
    void client.invalidateQueries({ queryKey: farmListKey });
    // Deleting the last batch can make the Farm deletable; a write-off can empty a product.
    if (kind === "delete" || kind === "write_off") invalidateFarmDetail(client, farmId);
    if (lifecycle) {
      invalidateFarmDetail(client, farmId);
      void client.invalidateQueries({
        queryKey: scope,
        predicate: ({ queryKey }) =>
          ["available", "eligible"].includes(String(queryKey[scope.length])),
      });
    }
  }

  async function inspect(
    attempt: Attempt,
    reason: Failure,
    visiblePage: FarmBatchFilter,
    accessRevision: number,
  ) {
    const changed = captureDashboardChange();
    const canUpdate = () => active() && sameAccess(accessRevision);
    const query = farmSourceQuery(farmId, productId);
    recoveryRead.current = query.queryKey;
    if (attempt.action.kind === "delete_source") {
      // A deleted link no longer exists; one that still exists was not deleted.
      const found = await client.fetchQuery(query).then(
        (row) => row,
        (cause: unknown) => {
          if ((cause as ClientApiError | null)?.status === 404) return null;
          throw cause;
        },
      );
      if (!canUpdate()) return;
      const unchanged = found && sameFarmSourceRevision(found, attempt.action.source);
      if (reason.type === "uncertain" && (!found || found.id !== attempt.action.source.id))
        changed();
      if (!unchanged) refreshDependents("delete_source", true);
      return setReview(
        !found ? "matches" : unchanged && reason.type === "uncertain" ? "not_applied" : "changed",
      );
    }
    if (
      attempt.action.kind === "write_off" &&
      attempt.action.writeOff &&
      reason.type === "uncertain"
    ) {
      // Core answers the same idempotency key with the row it wrote, so only this
      // request can match: another Admin's equal write-off cannot.
      const { action } = attempt;
      const writeOff = attempt.action.writeOff;
      const replayed = await createFarmStockWriteOff(
        farmId,
        productId,
        action.batch,
        writeOff,
        action.source,
        { replay: true },
      ).then(
        () => true,
        (cause: unknown) => {
          const { status } = (cause ?? {}) as ClientApiError;
          // 404: the batch was deleted, which Core refuses once it has a write-off,
          // so the first attempt did not write one.
          if (status === 409 || status === 400 || status === 404) return false;
          throw cause;
        },
      );
      if (!canUpdate()) return;
      refreshDependents("write_off", true);
      return setReview(replayed ? "matches" : "changed");
    }
    const latest = await client.fetchQuery(query);
    if (!canUpdate()) return;
    const { action, input } = attempt;
    const previous = action.source;
    const sameLink = latest.id === previous.id;
    if (reason.type === "conflict") {
      refreshDependents(action.kind, !sameFarmSourceRevision(latest, previous));
      setReview("changed");
      return;
    }
    if (!sameLink) return setReview("changed");
    if ("batch" in action) {
      const { batch } = action;
      if (
        latest.version < previous.version ||
        latest.supply_generation < previous.supply_generation
      )
        return setReview("unknown");
      if (
        latest.supply_generation !== previous.supply_generation ||
        latest.supply_status === "removed"
      ) {
        refreshDependents("delete_source", true);
        return setReview("changed");
      }
      if (action.kind === "delete") {
        // Deleting a batch raises the source version: an unchanged source still has it.
        if (latest.version === previous.version) return setReview("not_applied");
        // Read the batch itself: its days or page may have changed meanwhile.
        const found = await readBatch(latest, batch.id);
        if (!canUpdate()) return;
        if (found) return setReview("changed");
        changed();
        refreshDependents("delete", true);
        return setReview("matches");
      }
      // Read the batch itself: an edit may have moved it out of the page or period shown.
      recoveryRead.current = null;
      const row = await readBatch(latest, batch.id);
      if (!canUpdate()) return;
      // The source may have changed after it was read (removed, say, which makes the
      // batch historical without a new batch version): then the table must reload.
      if (
        !row ||
        row.is_historical ||
        row.source_version > latest.version ||
        row.farm_product_id !== latest.id ||
        row.supply_generation !== batch.supply_generation
      ) {
        // Reread the source too: the batch list is checked against it, and a cached
        // supplying source would reject the batches of a removed one.
        void client.invalidateQueries({ queryKey: query.queryKey });
        refreshDependents(action.kind, true);
        return setReview("changed");
      }
      if (row.version < batch.version) return setReview("unknown");
      // Core still has the batch as the request found it: nothing was written.
      if (row.version === batch.version) return setReview("not_applied");
      refreshDependents(action.kind, true);
      const expected =
        row.version === batch.version + 1 &&
        (action.kind === "cancel"
          ? row.status === "cancelled"
          : action.kind === "write_off"
            ? row.written_off_quantity ===
              (batch.written_off_quantity ?? 0) + (action.writeOff?.quantity ?? 0)
            : batchMatchesInput(row, input));
      if (expected) changed();
      return setReview(expected ? "matches" : "changed");
    }
  }

  async function check(attempt: Attempt, reason: Failure, visiblePage: FarmBatchFilter) {
    const { revision } = farmAccess(client);
    if (!sameAccess(revision)) return;
    setChecking(true);
    setReview(null);
    try {
      await inspect(attempt, reason, visiblePage, revision);
    } catch (cause) {
      if (!retireIfDenied(cause) && active() && sameAccess(revision)) setReview("unknown");
    } finally {
      recoveryRead.current = null;
      if (active() && sameAccess(revision)) setChecking(false);
    }
  }

  /** The batch by id, or ``null`` when Core no longer has it. */
  function readBatch(source: FarmProductDetail, batchId: string) {
    return getFarmStockBatch(farmId, productId, batchId, source).catch((cause: unknown) => {
      if ((cause as ClientApiError | null)?.status === 404) return null;
      throw cause;
    });
  }

  /** The batch as Core has it now, or nothing when it left the current supply. */
  async function reloadBatch(action: BatchAction<string>) {
    const latest = await client.fetchQuery(farmSourceQuery(farmId, productId));
    if (
      latest.id !== action.source.id ||
      latest.supply_generation !== action.source.supply_generation ||
      latest.supply_status === "removed"
    )
      return undefined;
    const batch = await readBatch(latest, action.batch.id);
    return batch && !batch.is_historical && batch.status !== "cancelled"
      ? { source: latest, batch }
      : undefined;
  }

  async function submit(
    action: FarmSupplyAction,
    visiblePage: FarmBatchFilter,
    onSuccess: () => void,
    input?: StockBatchInput,
  ) {
    const { revision } = farmAccess(client);
    if (
      !active() ||
      !sameAccess(revision) ||
      operation.current ||
      isWriting ||
      farmDeleteBlocksWrite(client, farmId) ||
      farmBulkBlocksWrite(client, farmId) ||
      farmProductLinkBlocksWrite(client, farmId) ||
      farmProductBulkRemoveBlocksWrite(client, farmId) ||
      client.isMutating({ mutationKey: writeScope }) > 0
    )
      return;
    operation.current = true;
    const attempt = { action, input, startedAt: Date.now() };
    submitted.current = attempt;
    setFailure(null);
    let uncertain = false;
    try {
      await mutation.mutateAsync(attempt);
      if (!sameAccess(revision)) return;
      void client.invalidateQueries({ queryKey: farmSourceQuery(farmId, productId).queryKey });
      refreshDependents(action.kind, true);
      if (active()) onSuccess();
    } catch (cause) {
      if (retireIfDenied(cause) || !sameAccess(revision)) return;
      uncertain = isUncertainFarmSupplyWrite(cause);
      if (!active()) return;
      const { message, status } = (cause ?? {}) as ClientApiError;
      const conflict = status === 409 && !guardsWithoutRevisionChange.has(message);
      const blocker =
        conflict &&
        (message === "farm_product_has_open_allocations" ||
          message === "farm_product_supply_shortfall")
          ? parseFarmSourceBlocker({ code: message, context: apiErrorContext(cause) })
          : undefined;
      const next: Failure = {
        type: uncertain ? "uncertain" : conflict ? "conflict" : "rejected",
        cause,
        blocker,
      };
      // A write-off that met a newer batch reloads it and keeps the dialog's draft.
      if (
        action.kind === "write_off" &&
        (next.type === "conflict" || message === "write_off_exceeds_remaining")
      ) {
        const fresh = await reloadBatch(action).catch(() => undefined);
        if (fresh && active() && sameAccess(revision)) {
          // The batch table shows the reloaded batch too, so reopening uses its version.
          refreshDependents("write_off", false);
          setFailure({ type: "rejected", cause, blocker });
          return fresh;
        }
      }
      setFailure(next);
      if (next.type === "conflict") await check(attempt, next, visiblePage);
    } finally {
      if (!uncertain) {
        const entry = cache.find({
          mutationKey,
          exact: true,
          predicate: (row) => row.state.variables === attempt,
        });
        if (entry) cache.remove(entry);
      }
      operation.current = false;
    }
  }

  const attempt = submitted.current ?? (unconfirmed?.state.variables as Attempt | undefined);
  /**
   * Closing before the check of an unconfirmed source deletion: settle it from Core,
   * since the row (and this dialog) may be gone once the list reloads.
   */
  function settleDetached() {
    if (attempt?.action.kind !== "delete_source" || failure?.type !== "uncertain") return;
    void settleFarmSourceDeletions(client, farmId, { productId, isCurrent: currentSession });
  }

  function recover(visiblePage: FarmBatchFilter) {
    if (!failure || !attempt || operation.current || !active()) return;
    operation.current = true;
    void check(attempt, failure, visiblePage).finally(() => {
      operation.current = false;
    });
  }

  // Checking an unconfirmed write-off resends it, which writes it if the first did not.
  const resendsOnCheck = attempt?.action.kind === "write_off" && failure?.type === "uncertain";

  return {
    failure,
    review,
    resendsOnCheck,
    settleDetached,
    checking,
    pending: mutation.isPending,
    reviewingBatchId:
      failure?.type === "uncertain" && attempt && "batch" in attempt.action
        ? attempt.action.batch.id
        : undefined,
    isWriting,
    reset,
    submit,
    recover,
  };
}

export type FarmSourceWrite = ReturnType<typeof useFarmSourceWrite>;
