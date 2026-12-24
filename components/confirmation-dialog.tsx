"use client";

import { Alert, Button, Stack, type ModalProps } from "@mantine/core";
import { ReactNode, RefObject, useEffect, useRef } from "react";
import { DialogFrame } from "@/components/dialog-frame";

type Props = {
  title: string;
  children: ReactNode;
  cancelLabel: string;
  busy: boolean;
  /** Let a nested popover own Escape before dismissing the dialog. */
  closeOnEscape?: boolean;
  size?: ModalProps["size"];
  danger?: boolean;
  confirmDisabled?: boolean;
  alternateLabel?: string;
  onAlternate?: () => void;
  error?: string;
  footerSummary?: ReactNode;
  /** A close button beside the title, as form dialogs have; it follows the busy state. */
  closeButtonLabel?: string;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onCancel: () => void;
} & (
  | ({ confirmLabel: string; busyLabel: string } & (
      { formId: string; onConfirm?: never } | { formId?: never; onConfirm: () => void }
    ))
  | { confirmLabel?: never; busyLabel?: never; formId?: never; onConfirm?: never }
);

/** Compatibility boundary for existing mutation dialogs; Mantine owns the portal and focus trap. */
export function ConfirmationDialog({
  title,
  children,
  cancelLabel,
  confirmLabel,
  busyLabel,
  busy,
  closeOnEscape = true,
  size = "lg",
  danger = false,
  confirmDisabled = false,
  alternateLabel,
  onAlternate,
  error,
  footerSummary,
  closeButtonLabel,
  fallbackFocusRef,
  returnFocusRef,
  onCancel,
  onConfirm,
  formId,
}: Props) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!confirmLabel && !busy && document.activeElement === document.body)
      closeButton.current?.focus({ preventScroll: true });
  }, [busy, confirmLabel]);

  return (
    <DialogFrame
      title={title}
      size={size}
      busy={busy}
      dismissDisabled={busy}
      onClose={onCancel}
      closeOnEscape={closeOnEscape}
      closeButtonLabel={closeButtonLabel}
      returnFocusRef={returnFocusRef}
      fallbackFocusRef={fallbackFocusRef}
      footer={
        <>
          {footerSummary}
          <Button
            ref={closeButton}
            data-autofocus={(!busy && (!confirmLabel || (danger && !formId))) || undefined}
            variant="default"
            disabled={busy}
            onClick={onCancel}
            type="button"
          >
            {cancelLabel}
          </Button>
          {alternateLabel && onAlternate && (
            <Button variant="default" disabled={busy} onClick={onAlternate} type="button">
              {alternateLabel}
            </Button>
          )}
          {confirmLabel && (
            <Button
              color={danger ? "red" : undefined}
              disabled={busy || confirmDisabled}
              form={formId}
              loading={busy}
              onClick={onConfirm}
              type={formId ? "submit" : "button"}
            >
              {busy ? busyLabel : confirmLabel}
            </Button>
          )}
        </>
      }
    >
      <Stack gap="md">
        {children}
        {error && (
          <Alert color="danger" role="alert">
            {error}
          </Alert>
        )}
      </Stack>
    </DialogFrame>
  );
}
