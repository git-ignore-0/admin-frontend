"use client";

import { DataState, FormField, FormTextarea, Section, Status } from "@/components/nfv-controls";

import {
  Button,
  Badge,
  Divider,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";

import { useCallback, useEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { PageHeading } from "@/components/page-heading";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { RecoveryAlert } from "@/components/recovery-alert";
import { useToast } from "@/components/toast-provider";
import { formatAdminDateTime } from "@/lib/admin-date";
import { api } from "@/lib/client-api";
import { isProtectedDataError, requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import { formatVietnamPhone } from "@/lib/phone-number";
import { requireRedemptionDetail } from "@/lib/rewards";
import type { RedemptionDetail, RedemptionTransaction } from "@/lib/types";

type RedemptionAction = "mark-contacted" | "complete" | "reject";

export function RedemptionDetailView({ redemptionId }: { redemptionId: string }) {
  const { t } = useAdminI18n();
  return (
    <>
      <PageHeading title={t.redemptions.detailTitle} visuallyHiddenTitle />
      <RedemptionDetailRecord key={redemptionId} redemptionId={redemptionId} />
    </>
  );
}

function RedemptionDetailRecord({ redemptionId }: { redemptionId: string }) {
  const { locale, t } = useAdminI18n();
  const toast = useToast();
  const scope = useAdminRecordScope(redemptionId);
  const savingRef = useRef(false);
  const summaryFocusRef = useRef<HTMLHeadingElement>(null);
  const [item, setItem] = useState<RedemptionDetail | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<RedemptionAction | null>(null);
  const [internalNote, setInternalNote] = useState("");
  const [rejectionMessage, setRejectionMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [actionsLocked, setActionsLocked] = useState(false);

  const retire = useCallback(
    (caught: unknown) => {
      if (!isProtectedDataError(caught) && (caught as ClientApiError | null)?.status !== 404)
        return false;
      scope.retire();
      setItem(null);
      setAction(null);
      setInternalNote("");
      setRejectionMessage("");
      setLoadError(caught);
      setLoading(false);
      savingRef.current = false;
      setSaving(false);
      return true;
    },
    [scope],
  );

  const load = useCallback(async () => {
    const { signal, current } = scope.beginRead();
    setLoading(true);
    try {
      const latest = requireRedemptionDetail(
        await api<RedemptionDetail>(`admin/redemptions/${redemptionId}`, { signal }),
        redemptionId,
      );
      if (!current()) return null;
      setItem(latest);
      setLoadError(null);
      setActionsLocked(false);
      return latest;
    } catch (caught) {
      if (current() && !retire(caught)) setLoadError(() => caught);
      return null;
    } finally {
      if (current()) setLoading(false);
    }
  }, [redemptionId, retire, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  function openAction(nextAction: RedemptionAction) {
    if (actionsLocked) return;
    setAction(nextAction);
    setInternalNote("");
    setRejectionMessage("");
    setActionError("");
  }

  function closeAction() {
    if (saving) return;
    setAction(null);
    setActionError("");
    setStale(false);
  }

  async function confirmAction() {
    const current = scope.capture();
    if (!current() || !item || !action || savingRef.current || stale || actionsLocked) return;
    if (action === "reject" && !rejectionMessage.trim()) {
      setActionError(t.redemptions.rejectionRequired);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setActionError("");
    const payload: Record<string, string> = {};
    if (internalNote.trim()) payload.internal_note = internalNote.trim();
    if (action === "reject") payload.rejection_message = rejectionMessage.trim();
    try {
      const result = await api<{ redemption: RedemptionDetail }>(
        `admin/redemptions/${item.id}/${action}`,
        { method: "POST", body: JSON.stringify(payload) },
      );
      if (!current()) return;
      setItem(requireRedemptionDetail(result?.redemption, redemptionId));
      setAction(null);
      toast(t.redemptions.actionSuccess[action]);
    } catch (caught) {
      if (!current() || retire(caught)) return;
      const apiError = caught as Error & { status?: number };
      if (apiError.status === 409) {
        setActionsLocked(true);
        const latest = await load();
        if (!current()) return;
        setStale(true);
        setActionsLocked(!latest);
        setActionError(latest ? t.redemptions.conflict : t.redemptions.conflictRefreshFailed);
      } else {
        setActionError(requestErrorMessage(caught, t));
      }
    } finally {
      if (current()) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  if (loadError && !item)
    return (
      <RecoveryAlert
        message={requestErrorMessage(loadError, t)}
        retryLabel={t.common.retry}
        onRetry={() => void load()}
        loading={loading}
      />
    );
  if (!item) return <DataState kind="loading" title={t.redemptions.loadingDetail} />;

  const rewardName = locale === "en" ? item.reward_name_en_snapshot : item.reward_name_vi_snapshot;
  const open = item.status === "pending" || item.status === "contacted";

  return (
    <Stack gap="md" miw={0}>
      {Boolean(loadError) && (
        <RecoveryAlert
          message={requestErrorMessage(loadError, t)}
          retryLabel={t.common.retry}
          onRetry={() => void load()}
          loading={loading}
        />
      )}
      <Paper component="section" withBorder p="md" aria-labelledby="redemption-summary-title">
        <Group justify="space-between" align="flex-start" gap="md">
          <Stack gap="xs" miw={0}>
            <Status
              domain="redemption"
              status={item.status}
              label={t.redemptions.statuses[item.status]}
            />
            <Title
              order={2}
              size="h4"
              id="redemption-summary-title"
              ref={summaryFocusRef}
              tabIndex={-1}
              style={{ overflowWrap: "anywhere" }}
            >
              {rewardName}
            </Title>
            <Text size="sm" c="dimmed">
              {item.point_cost_snapshot} {t.redemptions.pointsUnit}
            </Text>
          </Stack>
          {open && (
            <Group gap="sm" aria-label={t.redemptions.actions}>
              {item.status === "pending" && (
                <Button
                  variant="default"
                  disabled={saving || loading || actionsLocked}
                  onClick={() => openAction("mark-contacted")}
                  type="button"
                >
                  {t.redemptions.markContacted}
                </Button>
              )}
              <Button
                disabled={saving || loading || actionsLocked}
                onClick={() => openAction("complete")}
                type="button"
              >
                {t.redemptions.complete}
              </Button>
              <Button
                color="danger"
                variant="light"
                disabled={saving || loading || actionsLocked}
                onClick={() => openAction("reject")}
                type="button"
              >
                {t.redemptions.reject}
              </Button>
            </Group>
          )}
        </Group>
      </Paper>
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Section title={t.redemptions.member}>
          <RecordDetailFields>
            <RecordDetailField label={t.users.name}>{item.user.name}</RecordDetailField>
            <RecordDetailField label={t.users.email}>{item.user.email}</RecordDetailField>
            <RecordDetailField label={t.users.phone}>
              {formatVietnamPhone(item.user.phone) || "—"}
            </RecordDetailField>
            <RecordDetailField label={t.users.balance}>
              {String(item.points_balance)}
            </RecordDetailField>
          </RecordDetailFields>
        </Section>
        <Section title={t.redemptions.timeline}>
          <RecordDetailFields>
            <RecordDetailField label={t.redemptions.requestedAt}>
              {formatAdminDateTime(item.created_at)}
            </RecordDetailField>
            <RecordDetailField label={t.redemptions.contactedAt}>
              {formatAdminDateTime(item.contacted_at)}
            </RecordDetailField>
            <RecordDetailField label={t.redemptions.completedAt}>
              {formatAdminDateTime(item.completed_at)}
            </RecordDetailField>
            <RecordDetailField label={t.redemptions.rejectedAt}>
              {formatAdminDateTime(item.rejected_at)}
            </RecordDetailField>
            <RecordDetailField label={t.redemptions.contactedBy}>
              {item.contacted_by?.name || "—"}
            </RecordDetailField>
            <RecordDetailField label={t.redemptions.processedBy}>
              {item.processed_by?.name || "—"}
            </RecordDetailField>
          </RecordDetailFields>
        </Section>
        <Section title={t.redemptions.transactions}>
          <Stack gap="md">
            <TransactionCard
              emptyLabel={t.redemptions.noDebit}
              item={item.debit_transaction}
              label={t.redemptions.debitTransaction}
            />
            <Divider />
            <TransactionCard
              emptyLabel={t.redemptions.noRefund}
              item={item.refund_transaction}
              label={t.redemptions.refundTransaction}
            />
          </Stack>
        </Section>
        <Section title={t.redemptions.notes}>
          <Stack gap="md">
            <Stack gap={4}>
              <Text size="sm" fw={600}>
                {t.redemptions.rejectionMessage}
              </Text>
              <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {item.rejection_message || "—"}
              </Text>
            </Stack>
            <Divider />
            <Stack gap={4}>
              <Group gap="xs">
                <Text size="sm" fw={600}>
                  {t.redemptions.internalNote}
                </Text>
                <Badge color="neutral">{t.redemptions.private}</Badge>
              </Group>
              <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                {item.internal_note || "—"}
              </Text>
            </Stack>
          </Stack>
        </Section>
      </SimpleGrid>

      {action && (
        <ConfirmationDialog
          busy={saving}
          busyLabel={t.redemptions.processing}
          cancelLabel={t.redemptions.cancel}
          confirmDisabled={stale || (action === "reject" && !rejectionMessage.trim())}
          confirmLabel={t.redemptions.confirmAction[action]}
          danger={action === "reject"}
          error={actionError}
          fallbackFocusRef={summaryFocusRef}
          onCancel={closeAction}
          onConfirm={confirmAction}
          title={t.redemptions.actionTitle[action]}
        >
          <Stack gap="md">
            <Text size="sm">
              {t.redemptions.actionBody[action]
                .replace("{points}", String(item.point_cost_snapshot))
                .replace("{user}", item.user.name)}
            </Text>
            {action === "reject" && (
              <FormField
                label={`${t.redemptions.rejectionMessage} *`}
                hint={t.redemptions.rejectionVisibleHelp}
              >
                <FormTextarea
                  autoFocus
                  disabled={saving}
                  maxLength={800}
                  onChange={(event) => setRejectionMessage(event.target.value)}
                  value={rejectionMessage}
                />
              </FormField>
            )}
            <FormField label={t.redemptions.internalNote} hint={t.redemptions.internalNoteHelp}>
              <FormTextarea
                disabled={saving}
                onChange={(event) => setInternalNote(event.target.value)}
                value={internalNote}
              />
            </FormField>
          </Stack>
        </ConfirmationDialog>
      )}
    </Stack>
  );
}

function TransactionCard({
  label,
  item,
  emptyLabel,
}: {
  label: string;
  item: RedemptionTransaction | null;
  emptyLabel: string;
}) {
  if (!item)
    return (
      <Stack gap={4}>
        <Text size="sm" fw={600}>
          {label}
        </Text>
        <Text size="sm" c="dimmed">
          {emptyLabel}
        </Text>
      </Stack>
    );
  return (
    <Group justify="space-between" align="flex-start" gap="md">
      <Stack gap={4} miw={0} flex={1} style={{ overflowWrap: "anywhere" }}>
        <Text size="sm" fw={600}>
          {label}
        </Text>
        <Text size="sm" c="dimmed">
          {item.message}
        </Text>
      </Stack>
      <Stack gap={4} align="flex-end">
        <Text size="sm" fw={600} c={item.direction === "credit" ? "success" : "danger"}>
          {item.direction === "credit" ? "+" : "−"}
          {item.amount}
        </Text>
        <Text component="time" dateTime={item.created_at} size="sm" c="dimmed">
          {formatAdminDateTime(item.created_at)}
        </Text>
      </Stack>
    </Group>
  );
}
