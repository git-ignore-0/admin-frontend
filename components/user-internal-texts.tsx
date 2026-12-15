"use client";

import { Stack, Text } from "@mantine/core";
import { type FormEvent, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { EditableSection, EditorActions, useEditorSave } from "@/components/editable-section";
import { FormField, FormTextarea } from "@/components/nfv-controls";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { useToast } from "@/components/toast-provider";
import {
  pickUserInternalTexts,
  requireUserInternalTexts,
  USER_INTERNAL_TEXT_FIELDS,
  userInternalTextLabels,
  userInternalTextLengthErrors,
} from "@/lib/admin-users";
import { api } from "@/lib/client-api";
import { type ClientApiError, requestErrorMessage } from "@/lib/client-error";
import type { UserInternalTexts } from "@/lib/types";

type InternalTextsProps = {
  userId: string;
  texts: UserInternalTexts;
  disabled: boolean;
  refresh: () => Promise<unknown>;
  onProtectedTarget: () => void;
  onSavingChange: (saving: boolean) => void;
  onSaved: (texts: UserInternalTexts) => void;
};

function sameTexts(first: UserInternalTexts, second: UserInternalTexts) {
  return USER_INTERNAL_TEXT_FIELDS.every((field) => first[field] === second[field]);
}

export function UserInternalTextsSection({
  canEdit,
  onEditingChange,
  ...props
}: InternalTextsProps & { canEdit: boolean; onEditingChange?: (editing: boolean) => void }) {
  const { t } = useAdminI18n();
  const copy = t.users.internalTexts;
  const labels = userInternalTextLabels(t);

  return (
    <EditableSection
      title={copy.title}
      editLabel={copy.edit}
      canEdit={canEdit}
      disabled={props.disabled}
      onEditingChange={onEditingChange}
      editor={(headingId, close) => (
        <InternalTextsEditor {...props} headingId={headingId} onClose={close} />
      )}
    >
      <RecordDetailFields>
        {USER_INTERNAL_TEXT_FIELDS.map((field) => {
          const text = props.texts[field].trim() ? props.texts[field] : null;
          return (
            <RecordDetailField key={field} label={labels[field]}>
              <Text
                size={text ? "md" : "sm"}
                c={text ? undefined : "dimmed"}
                style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}
              >
                {text ?? "—"}
              </Text>
            </RecordDetailField>
          );
        })}
      </RecordDetailFields>
    </EditableSection>
  );
}

function InternalTextsEditor({
  userId,
  texts,
  disabled,
  refresh,
  onProtectedTarget,
  onSavingChange,
  onSaved,
  headingId,
  onClose,
}: InternalTextsProps & { headingId: string; onClose: () => void }) {
  const { t } = useAdminI18n();
  const toast = useToast();
  const copy = t.users.internalTexts;
  const labels = userInternalTextLabels(t);
  const [original, setOriginal] = useState(() => pickUserInternalTexts(texts));
  const [draft, setDraft] = useState(original);
  const [versionConflict, setVersionConflict] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<UserInternalTexts>>({});
  const [error, setError] = useState("");
  const { form, saving, save } = useEditorSave(onSavingChange);
  const blocked = disabled || saving;
  const textsChanged = !sameTexts(original, texts);
  const needsLatest = versionConflict || textsChanged;
  const canSave = !blocked && !needsLatest && !sameTexts(original, draft);

  function loadLatest() {
    const latest = pickUserInternalTexts(texts);
    setOriginal(latest);
    setDraft(latest);
    setVersionConflict(false);
    setFieldErrors({});
    setError("");
    form.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    const tooLong = userInternalTextLengthErrors(draft, t);
    const firstInvalid = USER_INTERNAL_TEXT_FIELDS.find((field) => tooLong[field]);
    setFieldErrors(tooLong);
    setError("");
    if (firstInvalid) {
      form.current?.querySelector<HTMLTextAreaElement>(`[name="${firstInvalid}"]`)?.focus();
      return;
    }
    void save(
      async (signal, isCurrent) => {
        const saved = await api<UserInternalTexts>(
          `admin/users/${encodeURIComponent(userId)}/internal-texts`,
          {
            method: "PUT",
            signal,
            body: JSON.stringify({
              ...draft,
              ...Object.fromEntries(
                USER_INTERNAL_TEXT_FIELDS.map((field) => [`expected_${field}`, original[field]]),
              ),
            }),
          },
          { shouldRedirectToLogin: isCurrent },
        );
        if (!isCurrent()) return;
        requireUserInternalTexts(saved);
        onSaved(pickUserInternalTexts(saved));
        toast(copy.saved);
        onClose();
      },
      (caught) => {
        const failure = caught instanceof Error ? (caught as ClientApiError) : undefined;
        if (failure?.message === "account_target_protected") {
          onProtectedTarget();
        } else if (failure?.message === "internal_texts_changed") {
          // Offer the latest values only once they have been read.
          void refresh().then(() => setVersionConflict(true));
        } else {
          setError(requestErrorMessage(caught, t, labels));
          if (failure?.status === 403 && failure.message !== "csrf_rejected") refresh();
        }
      },
    );
  }

  return (
    <form ref={form} tabIndex={-1} aria-labelledby={headingId} aria-busy={saving} onSubmit={submit}>
      <Stack gap="sm">
        {USER_INTERNAL_TEXT_FIELDS.map((field) => (
          <FormField key={field} label={labels[field]} error={fieldErrors[field]}>
            <FormTextarea
              name={field}
              value={draft[field]}
              disabled={blocked}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setDraft((current) => ({ ...current, [field]: value }));
              }}
            />
          </FormField>
        ))}
        <EditorActions
          error={error}
          conflict={
            needsLatest && {
              message: copy.versionConflict,
              label: copy.useLatest,
              disabled: blocked,
              onUseLatest: loadLatest,
            }
          }
          cancelLabel={copy.cancel}
          saveLabel={copy.save}
          saving={saving}
          canSave={canSave}
          onCancel={onClose}
        />
      </Stack>
    </form>
  );
}
