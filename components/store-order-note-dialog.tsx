"use client";

import { Textarea } from "@mantine/core";
import { useRef, useState, type RefObject } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import {
  useStoreOrderListDeletion,
  type useStoreOrderDeleteIntent,
} from "@/components/store-order-delete";
import { useToast } from "@/components/toast-provider";
import { useStoreOrderMutation } from "@/lib/use-store-order-mutation";
import { requestErrorMessage } from "@/lib/client-error";
import {
  actionTextError,
  trimActionText,
  STORE_ADMIN_NOTE_MAX_LENGTH,
} from "@/lib/store-order-action";
import { formatStoreMoney } from "@/lib/store-orders";
import { storeOrderConflictMessage, storeOrdersCopy } from "@/lib/store-orders-copy";
import type { StoreOrder } from "@/lib/types";

type NoteDialogProps = {
  order: StoreOrder;
  disabled?: boolean;
  returnFocusRef: RefObject<HTMLElement | null>;
  isCurrentLocation: () => boolean;
  onClose: () => void;
  onConflict?: () => void;
  onReload: () => void;
  onSaved: (updated: StoreOrder | null) => void;
  onUnavailable: (reason: "access" | "missing", message: string) => void;
};

export function StoreOrderListNoteDialog(props: NoteDialogProps) {
  const mutation = useStoreOrderMutation(props.order.id.toLowerCase());
  const { currentOrder, deletion } = useStoreOrderListDeletion(props);
  return (
    <StoreOrderNoteDialog {...props} order={currentOrder} mutation={mutation} deletion={deletion} />
  );
}

export function StoreOrderNoteDialog({
  mutation,
  deletion,
  order,
  disabled,
  returnFocusRef,
  isCurrentLocation,
  onClose,
  onConflict,
  onReload,
  onSaved,
  onUnavailable,
}: NoteDialogProps & {
  mutation: ReturnType<typeof useStoreOrderMutation>;
  deletion: ReturnType<typeof useStoreOrderDeleteIntent>;
}) {
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const toast = useToast();
  const orderId = order.id.toLowerCase();
  const scope = useAdminRecordScope(orderId);
  const { intent } = mutation;
  const pending = intent?.phase === "unknown" ? intent.payload : null;
  const replay = pending?.action === "edit_note" && pending.orderId === orderId;
  const busy = intent?.phase === "pending";
  const submittedNote =
    (busy || intent?.phase === "unknown") && intent.payload.action === "edit_note"
      ? intent.payload.payload.admin_note
      : undefined;
  const deletionBlocked = order.source === "admin" && (deletion.locked || Boolean(deletion.reread));
  const [original] = useState(() => ({
    admin_note: order.admin_note,
    updated_at: order.updated_at,
  }));
  const caretInitialized = useRef(false);
  const [note, setNote] = useState(submittedNote ?? original.admin_note ?? "");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const valid =
    order.allowed_actions.includes("edit_note") && original.updated_at === order.updated_at;
  const locked =
    disabled || deletionBlocked || busy || conflict || !valid || Boolean(intent && !replay);
  function feedback() {
    if (!valid) return c.conflict;
    if (deletionBlocked)
      return deletion.storageUnavailable ? c.deleteRecoveryReadFailed : c.deleteUncertain;
    if (intent?.phase === "confirmed") return c.mutationConfirmedReload;
    if (intent?.phase === "retired") return c.mutationRetired;
    if (pending) return c.mutationUncertain;
  }
  const validation = actionTextError(note, STORE_ADMIN_NOTE_MAX_LENGTH, c);
  const value = trimActionText(note);
  const cannotSave = locked || (!replay && (Boolean(validation) || value === original.admin_note));

  async function save() {
    const sameRecord = scope.capture();
    const current = () => sameRecord() && isCurrentLocation();
    if (!current() || cannotSave) return;
    const result = await mutation.submit(
      replay
        ? pending
        : {
            orderId,
            action: "edit_note",
            payload: {
              idempotency_key: crypto.randomUUID(),
              admin_note: value,
              expected_updated_at: original.updated_at,
            },
            confirmation: { action: "edit_note" },
          },
      current,
      () => setError(""),
    );
    if (!result || !current()) return;
    if (result.kind === "saved") {
      onSaved(result.order);
      toast(c.mutationSuccess);
    } else if (result.kind === "access" || result.kind === "missing") {
      onUnavailable(result.kind, requestErrorMessage(result.error, t));
    } else if (result.kind === "conflict") {
      onConflict?.();
      setConflict(true);
      setError(storeOrderConflictMessage(result.error.message, locale));
    } else {
      setError(
        result.kind === "unknown" ? c.mutationUncertain : requestErrorMessage(result.error, t),
      );
    }
  }

  return (
    <ConfirmationDialog
      title={c.adminNote}
      busy={busy}
      busyLabel={c.saving}
      cancelLabel={c.cancelButton}
      confirmLabel={replay ? c.retryRequest : c.saveNote}
      confirmDisabled={cannotSave}
      fallbackFocusRef={returnFocusRef}
      error={error || feedback()}
      alternateLabel={
        conflict || !valid || intent?.phase === "confirmed" ? c.reloadAfterConflict : undefined
      }
      onAlternate={onReload}
      onCancel={onClose}
      onConfirm={() => void save()}
    >
      <RecordDetailFields>
        <RecordDetailField label={c.reference}>{order.reference_code}</RecordDetailField>
        <RecordDetailField label={c.total}>
          {formatStoreMoney(order.total_vnd, locale)}
        </RecordDetailField>
      </RecordDetailFields>
      <Textarea
        label={c.adminNote}
        rows={4}
        data-autofocus={(!locked && !replay) || undefined}
        onFocus={(event) => {
          if (caretInitialized.current) return;
          caretInitialized.current = true;
          const input = event.currentTarget;
          const end = input.value.length;
          input.setSelectionRange(end, end);
          input.scrollTop = input.scrollHeight;
        }}
        disabled={(locked && !conflict) || replay}
        readOnly={conflict}
        error={validation}
        value={submittedNote ?? note}
        onChange={(event) => {
          setNote(event.currentTarget.value);
          setError("");
        }}
      />
    </ConfirmationDialog>
  );
}
