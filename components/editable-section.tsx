"use client";

import { Alert, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";

import { useAdminUsersMutationAccess } from "@/lib/admin-users-query";

/** A titled record section that swaps its read view for an inline editor. */
export function EditableSection({
  title,
  editLabel,
  canEdit,
  disabled,
  embedded = false,
  notice,
  footer,
  editor,
  onEditingChange,
  children,
}: {
  title: string;
  editLabel: string;
  canEdit: boolean;
  disabled: boolean;
  embedded?: boolean;
  notice?: ReactNode;
  footer?: ReactNode;
  editor: (headingId: string, close: () => void) => ReactNode;
  /** Lets the owner protect the draft while the editor is open. Must be stable. */
  onEditingChange?: (editing: boolean) => void;
  children: ReactNode;
}) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const [editing, setEditing] = useState(false);

  useLayoutEffect(() => {
    if (editing || !returnFocus.current) return;
    returnFocus.current = false;
    const target = disabled ? heading.current : (trigger.current ?? heading.current);
    target?.focus();
  }, [disabled, editing]);

  useLayoutEffect(() => {
    if (!editing) return;
    onEditingChange?.(true);
    return () => onEditingChange?.(false);
  }, [editing, onEditingChange]);

  function closeEditor() {
    returnFocus.current = true;
    setEditing(false);
  }

  return (
    <Paper
      component="section"
      p={embedded ? 0 : "md"}
      withBorder={embedded ? false : undefined}
      aria-labelledby={headingId}
    >
      <Stack gap={embedded && !editing ? 4 : "sm"}>
        <Group justify="space-between">
          <Title
            id={headingId}
            ref={heading}
            tabIndex={-1}
            order={embedded ? 3 : 2}
            size={embedded ? "sm" : "md"}
            fw={embedded ? 400 : 600}
            c={embedded ? "dimmed" : undefined}
          >
            {title}
          </Title>
          {canEdit && !editing && (
            <Button
              ref={trigger}
              size="sm"
              variant="default"
              disabled={disabled}
              onClick={() => setEditing(true)}
            >
              {editLabel}
            </Button>
          )}
        </Group>
        {notice}
        {editing ? editor(headingId, closeEditor) : children}
        {footer}
      </Stack>
    </Paper>
  );
}

/** Focuses the editor and runs one write at a time, dropping results that arrive too late. */
export function useEditorSave(onSavingChange: (saving: boolean) => void) {
  const { captureMutationAccess } = useAdminUsersMutationAccess();
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const request = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    form.current?.focus();
    return () => {
      if (request.current) {
        request.current.abort();
        onSavingChange(false);
      }
    };
  }, [onSavingChange]);

  async function save(
    write: (signal: AbortSignal, isCurrent: () => boolean) => Promise<void>,
    fail: (caught: unknown) => void,
  ) {
    if (request.current) return;
    const accessIsCurrent = captureMutationAccess();
    if (!accessIsCurrent) return;
    const controller = new AbortController();
    request.current = controller;
    const isCurrent = () => !controller.signal.aborted && accessIsCurrent();
    setSaving(true);
    onSavingChange(true);
    try {
      await write(controller.signal, isCurrent);
    } catch (caught) {
      if (isCurrent()) fail(caught);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) {
        setSaving(false);
        onSavingChange(false);
      }
    }
  }

  return { form, saving, save };
}

export function EditorActions({
  error,
  conflict,
  cancelLabel,
  saveLabel,
  saving,
  canSave,
  onCancel,
}: {
  error: string;
  conflict?: { message: string; label: string; disabled: boolean; onUseLatest: () => void } | false;
  cancelLabel: string;
  saveLabel: string;
  saving: boolean;
  canSave: boolean;
  onCancel: () => void;
}) {
  return (
    <>
      {error && (
        <Alert color="danger" role="alert">
          {error}
        </Alert>
      )}
      {conflict && (
        <Alert color="warning" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{conflict.message}</Text>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={conflict.onUseLatest}
              disabled={conflict.disabled}
            >
              {conflict.label}
            </Button>
          </Stack>
        </Alert>
      )}
      <Group justify="flex-end">
        <Button type="button" variant="default" disabled={saving} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button type="submit" loading={saving} disabled={!canSave}>
          {saveLabel}
        </Button>
      </Group>
    </>
  );
}
