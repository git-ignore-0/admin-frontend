"use client";
import { DataState } from "@/components/nfv-controls";
import { Group, Button, SimpleGrid, Stack, Text } from "@mantine/core";

import { Section, Status } from "@/components/nfv-controls";

import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { PageHeading } from "@/components/page-heading";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { useToast } from "@/components/toast-provider";
import { deleteStoreCategory, getStoreCategory, saveStoreCategory } from "@/lib/commerce-api";
import { isProtectedDataError, requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import { categoryName } from "@/lib/store-categories";
import type { StoreCategory } from "@/lib/types";

export function StoreCategoryDetail({ categoryId }: { categoryId: string }) {
  return <StoreCategoryRecord key={categoryId} categoryId={categoryId} />;
}

function StoreCategoryRecord({ categoryId }: { categoryId: string }) {
  const { locale, t } = useAdminI18n();
  const copy = t.storeCatalog;
  const router = useRouter();
  const toast = useToast();
  const scope = useAdminRecordScope(categoryId);
  const [item, setItem] = useState<StoreCategory | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const { current, signal } = scope.beginRead();
    setError("");
    getStoreCategory(categoryId, signal)
      .then((result) => {
        if (current()) {
          setItem(result);
          setError("");
        }
      })
      .catch((caught) => {
        if (!current()) return;
        if (isProtectedDataError(caught) || (caught as ClientApiError | null)?.status === 404) {
          scope.retire();
          setItem(null);
          setDialog(false);
          setBusy(false);
        }
        setError(requestErrorMessage(caught, t));
      });
  }, [categoryId, retry, scope, t]);

  function reportActionError(caught: unknown, message: string) {
    if (isProtectedDataError(caught) || (caught as ClientApiError | null)?.status === 404) {
      scope.retire();
      setItem(null);
      setDialog(false);
      setBusy(false);
      setError(message);
    } else setDialogError(message);
  }

  async function remove() {
    const current = scope.capture();
    if (!item || busy || !current()) return;
    setBusy(true);
    setDialogError("");
    try {
      await deleteStoreCategory(categoryId);
      if (!current()) return;
      toast(copy.deleted);
      router.replace("/store-catalog/categories");
    } catch (caught) {
      if (!current()) return;
      reportActionError(
        caught,
        (caught as ClientApiError | null)?.status === 409
          ? copy.protectedDelete
          : requestErrorMessage(caught, t),
      );
    } finally {
      if (current()) setBusy(false);
    }
  }

  async function deactivate() {
    const current = scope.capture();
    if (!item || busy || !current()) return;
    setBusy(true);
    try {
      const updated = await saveStoreCategory(
        {
          slug: item.slug,
          parent_id: item.parent_id,
          sort_order: item.sort_order,
          is_active: false,
          translations: item.translations,
        },
        item.id,
      );
      if (!current()) return;
      setItem(updated);
      setDialog(false);
      toast(copy.success);
    } catch (caught) {
      if (current()) reportActionError(caught, requestErrorMessage(caught, t));
    } finally {
      if (current()) setBusy(false);
    }
  }

  if (error)
    return (
      <DataState
        kind="error"
        title={error}
        action={{ label: t.common.retry, onClick: () => setRetry((value) => value + 1) }}
      />
    );
  if (!item) return <DataState kind="loading" title={copy.loading} />;
  return (
    <Stack gap="md" miw={0}>
      <PageHeading title={t.breadcrumb.categoryDetails} visuallyHiddenTitle />
      <Section
        title={categoryName(item, locale)}
        actions={
          <Group gap="sm">
            <Button
              component={AdminNavigationLink}
              href={`/store-catalog/categories/${item.id}/edit`}
            >
              {copy.edit}
            </Button>
            <Button color="danger" variant="light" onClick={() => setDialog(true)} type="button">
              {copy.delete}
            </Button>
          </Group>
        }
      >
        <Stack gap="md">
          <Group>
            <Status
              domain="availability"
              status={item.is_active ? "active" : "inactive"}
              label={item.is_active ? copy.active : copy.inactive}
            />
          </Group>
          <RecordDetailFields>
            <RecordDetailField label={copy.levelHeading}>{String(item.depth)}</RecordDetailField>
            <RecordDetailField label={copy.order}>{String(item.sort_order)}</RecordDetailField>
            <RecordDetailField label={copy.products}>
              {String(item.product_count)}
            </RecordDetailField>
          </RecordDetailFields>
        </Stack>
      </Section>
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        {item.translations.map((translation) => (
          <Section
            key={translation.locale}
            title={translation.locale === "vi" ? t.common.vietnamese : t.common.english}
          >
            <Stack gap="xs" style={{ overflowWrap: "anywhere" }}>
              <Text fw={600} size="sm">
                {translation.name}
              </Text>
              {translation.description && (
                <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
                  {translation.description}
                </Text>
              )}
            </Stack>
          </Section>
        ))}
      </SimpleGrid>
      {dialog && (
        <ConfirmationDialog
          title={copy.delete}
          busy={busy}
          busyLabel={copy.saving}
          cancelLabel={copy.cancel}
          confirmLabel={copy.delete}
          danger
          error={dialogError}
          onCancel={() => {
            setDialog(false);
            setDialogError("");
          }}
          onConfirm={remove}
          alternateLabel={item.is_active ? copy.deactivate : undefined}
          onAlternate={deactivate}
        >
          <Text size="sm">{copy.confirmDelete}</Text>
        </ConfirmationDialog>
      )}
    </Stack>
  );
}
