"use client";

import { Group, Modal, type ModalProps } from "@mantine/core";
import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from "react";

import layout from "./overlay-layout.module.css";

export type DialogFrameProps = {
  title: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: ModalProps["size"];
  busy?: boolean;
  dismissDisabled?: boolean;
  closeOnEscape?: boolean;
  closeButtonLabel?: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
  fallbackFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
};

/** Mounted for one open dialog; consumers own its data, actions and dismissal policy. */
export function DialogFrame({
  title,
  children,
  footer,
  size = "lg",
  busy = false,
  dismissDisabled = false,
  closeOnEscape = true,
  closeButtonLabel,
  returnFocusRef,
  fallbackFocusRef,
  onClose,
}: DialogFrameProps) {
  const originalFocus = useRef<HTMLElement | null>(
    typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null),
  );
  const restoreFocus = useCallback(() => {
    const active = document.activeElement as HTMLElement | null;
    // Preserve deliberate focus on a validation field or another open dialog.
    if (active?.isConnected && active !== document.body) return;
    for (const target of [
      returnFocusRef?.current,
      originalFocus.current,
      fallbackFocusRef?.current,
    ]) {
      if (!target?.isConnected || target === document.body || target.closest("[inert]")) continue;
      target.focus({ preventScroll: true });
      if (document.activeElement === target) return;
    }
  }, [fallbackFocusRef, returnFocusRef]);
  useEffect(() => () => queueMicrotask(restoreFocus), [restoreFocus]);

  return (
    <Modal.Root
      opened
      centered
      size={size}
      returnFocus={false}
      onClose={() => {
        if (!dismissDisabled) onClose();
      }}
      closeOnEscape={!dismissDisabled && closeOnEscape}
      closeOnClickOutside={!dismissDisabled}
      classNames={{ content: layout.content, body: layout.body }}
    >
      <Modal.Overlay />
      <Modal.Content aria-busy={busy}>
        <Modal.Header>
          <Modal.Title>{title}</Modal.Title>
          {closeButtonLabel && (
            <Modal.CloseButton aria-label={closeButtonLabel} disabled={dismissDisabled} />
          )}
        </Modal.Header>
        <Modal.Body>{children}</Modal.Body>
        {footer && (
          <Group component="footer" className={layout.footer} justify="flex-end" gap="xs" p="md">
            {footer}
          </Group>
        )}
      </Modal.Content>
    </Modal.Root>
  );
}
