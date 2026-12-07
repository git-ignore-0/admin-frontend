"use client";

import { Stack, Text } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type RefObject } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { FarmDeleteReasons } from "@/components/farm-delete-reasons";
import { SourceBlocker } from "@/components/farm-source-blocker";
import { FarmSupplyWriteFeedback } from "@/components/farm-supply-write-feedback";
import { useToast } from "@/components/toast-provider";
import { isProtectedDataError, requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import { farmAccessDenied, retireFarmAccess } from "@/lib/farm-query";
import { farmSourceQuery, type FarmBatchFilter } from "@/lib/farm-supply-query";
import { farmsCopy } from "@/lib/farms-copy";
import {
  sameFarmSourceRevision,
  settledFarmSupplyReview,
  useFarmSourceWrite,
} from "@/lib/use-farm-source-write";

const reviewPage: FarmBatchFilter = { scope: "current", page: 1 };

type Props = {
  farmId: string;
  productId: string;
  name: string;
  onClose: () => void;
  onAccessLost?: (cause: unknown) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
};

/**
 * Deletes a Farm product link created by mistake, with its unused batches. The row
 * does not carry capabilities, so the dialog reads the link first and shows why
 * Core keeps it when it cannot be deleted.
 */
export function FarmSourceDeleteDialog(props: Props) {
  const { farmId, productId, name, onClose, onAccessLost, returnFocusRef } = props;
  const { locale, t } = useAdminI18n();
  const c = farmsCopy(locale);
  const toast = useToast();
  const client = useQueryClient();
  const query = useQuery(farmSourceQuery(farmId, productId));
  const write = useFarmSourceWrite(farmId, productId, onAccessLost);
  const notFound = (query.error as ClientApiError | null)?.status === 404;
  const source = isProtectedDataError(query.error) || notFound ? undefined : query.data;
  const unresolved = Boolean(write.failure && write.failure.type !== "rejected");
  const busy = write.pending || write.checking;
  const comparable = settledFarmSupplyReview(write.review);
  const allowed = source?.capabilities.can_delete === true;
  const blocker = source?.capabilities.blockers.delete;
  // The source as the confirmation first showed it.
  const [shown, setShown] = useState<typeof source>(source);
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (source && !shown) setShown(source);
  }, [source, shown]);
  const locked = !source || query.isFetching || write.isWriting || busy || unresolved;
  const cause = write.failure?.type === "rejected" ? write.failure.cause : undefined;
  const error = cause
    ? cause instanceof Error && cause.message === "farm_product_in_use"
      ? c.sourceInUse
      : requestErrorMessage(cause, t)
    : query.error && !notFound && !query.isFetching
      ? requestErrorMessage(query.error, t)
      : changed
        ? c.sourceDeleteReviewChanged
        : undefined;

  useEffect(() => {
    if (!farmAccessDenied(query.error)) return;
    retireFarmAccess(client, query.error);
    onAccessLost?.(query.error);
  }, [client, onAccessLost, query.error]);

  function close() {
    if (!unresolved || comparable) write.reset();
    else write.settleDetached();
    onClose();
  }

  function confirm() {
    if (!source || locked || !allowed) return;
    // Delete only what the dialog was opened on: a batch received since asks again.
    if (shown && !sameFarmSourceRevision(shown, source)) {
      setShown(source);
      setChanged(true);
      return;
    }
    setChanged(false);
    const attempt = { kind: "delete_source" as const, source: shown ?? source };
    void write.submit(attempt, reviewPage, () => {
      toast(c.deletedSource);
      write.reset();
      onClose();
    });
  }

  const reasons =
    blocker?.code === "farm_product_in_use" && blocker.context && "reasons" in blocker.context
      ? blocker.context.reasons
      : [];
  let body;
  if (!source) {
    body = <Text>{notFound ? c.sourceMissing : c.loadingSource}</Text>;
  } else if (allowed || unresolved) {
    body = <Text>{c.deleteSourceConfirm.replace("{product}", name)}</Text>;
  } else if (blocker?.code === "farm_product_in_use") {
    body = (
      <Stack gap="xs">
        <Text>{c.sourceInUse}</Text>
        <FarmDeleteReasons farmId={farmId} reasons={reasons} />
      </Stack>
    );
  } else if (blocker) {
    body = <SourceBlocker blocker={blocker} saleMode={source.sale_mode} />;
  } else {
    body = <Text>{c.actionUnavailable}</Text>;
  }

  return (
    <ConfirmationDialog
      title={c.deleteSource}
      busy={busy}
      busyLabel={c.saving}
      confirmLabel={c.deleteSource}
      cancelLabel={c.cancel}
      confirmDisabled={locked || !allowed || Boolean(cause)}
      error={error}
      danger
      onCancel={close}
      onConfirm={confirm}
      returnFocusRef={returnFocusRef}
    >
      {body}
      <FarmSupplyWriteFeedback
        write={write}
        saleMode={source?.sale_mode}
        filter={reviewPage}
        onClose={close}
      />
    </ConfirmationDialog>
  );
}
