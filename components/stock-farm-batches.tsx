"use client";

import { Button, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useRef, useState, type ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { FarmBatchDialog } from "@/components/farm-batch-dialog";
import { BatchToolbar, FarmStockBatches } from "@/components/farm-stock-batches";
import { DataState } from "@/components/nfv-controls";
import { ListToolbar } from "@/components/list-toolbar";
import { FarmSupplyWriteFeedback } from "@/components/farm-supply-write-feedback";
import { RecoveryAlert } from "@/components/recovery-alert";
import { StockWriteOffDialog } from "@/components/stock-write-off-dialog";
import { useToast } from "@/components/toast-provider";
import { formatAdminDate } from "@/lib/admin-date";
import {
  apiErrorContext,
  isProtectedDataError,
  requestErrorMessage,
  type ClientApiError,
} from "@/lib/client-error";
import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { useFarmAccess } from "@/lib/farm-query";
import { farmSourceQuery, type FarmBatchFilter } from "@/lib/farm-supply-query";
import { farmsCopy } from "@/lib/farms-copy";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import type { StockBatchInput, StockWriteOffInput } from "@/lib/types";
import {
  sameFarmSourceRevision,
  settledFarmSupplyReview,
  useFarmSourceWrite,
  type FarmSupplyAction,
} from "@/lib/use-farm-source-write";

type BatchAction = Exclude<FarmSupplyAction, { kind: "delete_source" }>;

/**
 * Batches of one Farm's product with edit, cancel and loss recording. It mounts
 * only while its ledger row is open and shares the source and batch caches with
 * every other screen of that Farm product.
 */
type Props = {
  farmId: string;
  productId: string;
  /** ISO dates of the screen's period; batches whose selling days overlap it. */
  period: { start: string; end: string };
  toolbarStart?: ReactNode;
  primaryAction?: ReactNode;
};

export function StockFarmBatches(props: Props) {
  return <Batches key={`${props.farmId}:${props.productId}`} {...props} />;
}

function Batches({ farmId, productId, period, toolbarStart, primaryAction }: Props) {
  const { locale, t } = useAdminI18n();
  const c = farmsCopy(locale);
  const s = stockLedgerCopy(locale);
  const toast = useToast();
  const query = useQuery(farmSourceQuery(farmId, productId));
  const access = useFarmAccess();
  const write = useFarmSourceWrite(farmId, productId);
  const [action, setAction] = useState<BatchAction | null>(null);
  const [batchView, setBatchView] = useState<{ scopeKey: string; filter: FarmBatchFilter }>();
  const container = useRef<HTMLDivElement>(null);
  const notFound = (query.error as ClientApiError | null)?.status === 404;
  const source = isProtectedDataError(query.error) || notFound ? undefined : query.data;
  // Every batch of every supply in the period; a new generation or period starts on page 1.
  const scopeKey = source
    ? `${source.id}:${source.supply_generation}:${source.supply_status}:${period.start}:${period.end}`
    : "";
  const filter: FarmBatchFilter = {
    ...(batchView?.scopeKey === scopeKey ? batchView.filter : { scope: "all", page: 1 }),
    period,
  };
  const setFilter = useCallback(
    (next: FarmBatchFilter) => setBatchView({ scopeKey, filter: next }),
    [scopeKey],
  );

  // A 403 retires Farm data for the session; without this the tab waits forever.
  if (access.error) {
    return (
      <Stack gap="sm" miw={0}>
        <DataState kind="error" title={requestErrorMessage(access.error, t)} />
      </Stack>
    );
  }
  if (!source) {
    return (
      <Stack gap="sm" miw={0}>
        <BatchToolbar start={toolbarStart}>
          {primaryAction && <ListToolbar primaryAction={primaryAction} />}
        </BatchToolbar>
        {query.isPending ? (
          <DataState kind="loading" title={c.loadingSource} />
        ) : (
          <RecoveryAlert
            message={notFound ? c.sourceMissing : requestErrorMessage(query.error, t)}
            retryLabel={c.checkLatestFarm}
            onRetry={() => void query.refetch()}
            loading={query.isFetching}
          />
        )}
      </Stack>
    );
  }

  const stale = Boolean(action && !sameFarmSourceRevision(source, action.source));
  const unresolved = Boolean(write.failure && write.failure.type !== "rejected");
  const busy = write.pending || write.checking;
  const locked = Boolean(query.error) || query.isFetching || write.isWriting || busy || unresolved;
  const comparable = settledFarmSupplyReview(write.review);
  const blocked = locked || stale;
  const cause = write.failure?.cause instanceof Error ? write.failure.cause : undefined;
  const localizedError =
    write.failure?.type === "rejected"
      ? (action?.kind === "write_off" && writeOffMessage(cause)) ||
        (action?.kind === "delete" && deleteMessage(cause)) ||
        (cause?.message === "stock_reserved"
          ? c.stockReserved
          : cause?.message === "stock_sold"
            ? c.stockSold
            : requestErrorMessage(write.failure.cause, t, {
                start_date: c.startDate,
                end_date: c.endDate,
                quantity_units: c.quantityUnits,
              }))
      : stale && !unresolved
        ? c.supplyWriteConflict
        : undefined;
  const messages = {
    edit: c.savedBatch,
    cancel: c.cancelledBatch,
    delete: c.deletedBatch,
    write_off: s.writeOffSaved,
  };

  function deleteMessage(error: Error | undefined) {
    switch (error?.message) {
      case "stock_reserved":
        return c.deleteBatchReserved;
      case "stock_batch_in_use":
      case "stock_batch_expired":
      case "stock_batch_cancelled":
        return c.batchInUse;
      default:
        return undefined;
    }
  }

  function writeOffMessage(error: Error | undefined) {
    switch (error?.message) {
      case "write_off_exceeds_remaining": {
        const remaining = apiErrorContext<{ remaining_quantity?: number }>(
          error,
        )?.remaining_quantity;
        return s.writeOffExceeds.replace(
          "{count}",
          typeof remaining === "number"
            ? formatCommerceQuantity(remaining, source?.sale_mode, locale)
            : "—",
        );
      }
      case "stock_reserved":
        return s.writeOffReserved;
      case "stock_batch_expired":
      case "stock_batch_cancelled":
        return s.writeOffClosed;
      case "idempotency_conflict":
        return s.writeOffReplayChanged;
      case "version_conflict":
      case "stock_batch_changed":
      case "farm_product_version_conflict":
        return s.writeOffReloaded;
      default:
        return undefined;
    }
  }

  function close() {
    setAction(null);
    write.reset();
  }
  function dismiss() {
    setAction(null);
    if (!unresolved || comparable) write.reset();
  }
  function begin(next: BatchAction) {
    if (locked) return;
    write.reset();
    setAction(next);
  }
  function submit(next: BatchAction, input?: StockBatchInput) {
    if (blocked) return;
    return write.submit(
      next,
      filter,
      () => {
        toast(messages[next.kind]);
        close();
      },
      input,
    );
  }
  function submitWriteOff(writeOff: StockWriteOffInput) {
    if (action?.kind !== "write_off") return;
    const next = { ...action, writeOff };
    setAction(next);
    // On a newer batch the dialog stays open with the draft, now against that batch.
    void submit(next)?.then((fresh) => {
      if (fresh) setAction((current) => (current === next ? { ...next, ...fresh } : current));
    });
  }

  const feedback = (
    <FarmSupplyWriteFeedback
      write={write}
      saleMode={source.sale_mode}
      filter={filter}
      onClose={close}
    >
      {action && write.reviewingBatchId && (
        <Button variant="default" onClick={dismiss}>
          {c.browseBatches}
        </Button>
      )}
    </FarmSupplyWriteFeedback>
  );

  return (
    <Stack gap="sm" miw={0} ref={container} tabIndex={-1}>
      {!action && feedback}
      <FarmStockBatches
        source={source}
        filter={filter}
        onFilterChange={setFilter}
        locked={locked}
        reviewingBatchId={write.reviewingBatchId}
        onEdit={(batch) => begin({ kind: "edit", source, batch })}
        onCancel={(batch) => begin({ kind: "cancel", source, batch })}
        onWriteOff={(batch) => begin({ kind: "write_off", source, batch })}
        onDelete={(batch) => begin({ kind: "delete", source, batch })}
        toolbarStart={toolbarStart}
        primaryAction={primaryAction}
      />
      {action?.kind === "cancel" && (
        <ConfirmationDialog
          title={c.cancelBatch}
          busy={busy}
          busyLabel={c.saving}
          confirmLabel={c.cancelBatch}
          cancelLabel={c.cancel}
          confirmDisabled={blocked}
          error={localizedError}
          danger
          onCancel={dismiss}
          onConfirm={() => submit(action)}
          fallbackFocusRef={container}
        >
          <Text>
            {c.cancelBatchConfirm
              .replace("{start}", formatAdminDate(action.batch.start_date))
              .replace("{end}", formatAdminDate(action.batch.end_date))}
          </Text>
          {feedback}
        </ConfirmationDialog>
      )}
      {action?.kind === "delete" && (
        <ConfirmationDialog
          title={c.deleteBatch}
          busy={busy}
          busyLabel={c.saving}
          confirmLabel={c.deleteBatch}
          cancelLabel={c.cancel}
          confirmDisabled={blocked}
          error={localizedError}
          danger
          onCancel={dismiss}
          onConfirm={() => submit(action)}
          fallbackFocusRef={container}
        >
          <Text>
            {c.deleteBatchConfirm
              .replace("{start}", formatAdminDate(action.batch.start_date))
              .replace("{end}", formatAdminDate(action.batch.end_date))}
          </Text>
          {feedback}
        </ConfirmationDialog>
      )}
      {action?.kind === "write_off" && (
        <StockWriteOffDialog
          batch={action.batch}
          blocked={blocked}
          busy={busy}
          error={localizedError}
          onCancel={dismiss}
          onSubmit={submitWriteOff}
          feedback={feedback}
          fallbackFocusRef={container}
        />
      )}
      {action?.kind === "edit" && (
        <FarmBatchDialog
          title={c.editBatch}
          confirmLabel={c.save}
          batch={action.batch}
          restrictIncrease={source.product_status !== "active"}
          blocked={blocked}
          busy={busy}
          error={localizedError}
          onCancel={dismiss}
          onSubmit={(input) => submit(action, input)}
          feedback={feedback}
          fallbackFocusRef={container}
        />
      )}
    </Stack>
  );
}
