"use client";

import {
  ActionIcon,
  Box,
  Button,
  Divider,
  Group,
  Stack,
  Table,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { DataListPaper } from "@/components/data-list-paper";
import { GuestContactDialog } from "@/components/guest-contact-dialog";
import { ListState } from "@/components/list-state";
import { ListToolbar } from "@/components/list-toolbar";
import { Pagination } from "@/components/pagination";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { adminListHref, readAdminListPage } from "@/lib/admin-list-navigation";
import { isUncertainMutationError, requestErrorMessage } from "@/lib/client-error";
import {
  deleteGuestContact,
  listGuestContacts,
  requireGuestContact,
  type GuestContact,
} from "@/lib/guest-contacts";
import { guestContactsCopy } from "@/lib/guest-contacts-copy";
import { formatVietnamPhone } from "@/lib/phone-number";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";
import { usePaginatedList } from "@/lib/use-paginated-list";

const path = "/guest-customers";

export function GuestContactList() {
  const { locale, t } = useAdminI18n();
  const copy = guestContactsCopy(locale);
  const fieldCopy = storeOrdersCopy(locale);
  const router = useRouter();
  const params = useSearchParams();
  const search = params.get("search")?.trim() ?? "";
  const page = readAdminListPage(params);
  const [query, setQuery] = useState(search);
  useEffect(() => setQuery(search), [search]);
  // `null` adds a guest; `undefined` keeps the form closed.
  const [editing, setEditing] = useState<GuestContact | null>();
  const [deleting, setDeleting] = useState<GuestContact>();

  function navigate(patch: Record<string, string>) {
    router.push(adminListHref(path, params, patch), { scroll: false });
  }
  const fetchPage = useCallback(
    (page: number, signal: AbortSignal) => listGuestContacts({ search, page }, signal),
    [search],
  );
  const getErrorMessage = useCallback((error: unknown) => requestErrorMessage(error, t), [t]);
  const { error, items, loading, meta, reload, setPage } = usePaginatedList({
    fetchPage,
    validateRecord: requireGuestContact,
    getErrorMessage,
    controlledPage: page,
    onPage: (next) => navigate({ page: next > 1 ? String(next) : "" }),
    requestKey: search,
  });
  useEffect(() => {
    if (loading || !meta) return;
    const lastPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
    if (page <= lastPage) return;
    router.replace(adminListHref(path, params, { page: lastPage > 1 ? String(lastPage) : "" }), {
      scroll: false,
    });
  }, [loading, meta, page, params, router]);

  const initialLoading = loading && items === null;
  const columns = [fieldCopy.recipientName, fieldCopy.phone, fieldCopy.address, copy.actions];
  const table = (
    <Table.ScrollContainer
      type="native"
      role="region"
      aria-label={t.common.guestCustomers}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
      minWidth={720}
    >
      <Table aria-label={t.common.guestCustomers} aria-busy={loading || undefined} withRowBorders>
        <Table.Thead>
          <Table.Tr>
            {columns.map((label) => (
              <Table.Th key={label} scope="col">
                {label}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows columns={columns.length} height={30} />
          ) : (
            items?.map((contact) => (
              <ContactRow
                key={contact.id}
                contact={contact}
                onEdit={() => setEditing(contact)}
                onDelete={() => setDeleting(contact)}
              />
            ))
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );

  return (
    <Stack component="section" aria-busy={loading} gap="md" miw={0}>
      <ListToolbar
        busy={loading}
        search={{
          label: copy.search,
          placeholder: copy.search,
          value: query,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: setQuery,
          onSubmit: (value) => navigate({ search: value.trim(), page: "" }),
          clearLabel: t.common.clearFilters,
          onClear: () => {
            setQuery("");
            if (search) navigate({ search: "", page: "" });
          },
        }}
        refresh={{
          label: t.common.refreshList,
          onRefresh: reload,
          loading: loading && items !== null,
          disabled: initialLoading,
        }}
        primaryAction={
          <Button leftSection={<IconPlus size={16} aria-hidden />} onClick={() => setEditing(null)}>
            {copy.add}
          </Button>
        }
      />
      <DataListPaper>
        {Boolean(items?.length) && table}
        <Box p={error && !loading ? "md" : undefined}>
          <ListState
            embedded
            empty={copy.empty}
            noResults={search ? copy.noResults : undefined}
            error={loading ? "" : error}
            hasData={items !== null}
            isEmpty={items?.length === 0}
            loading={initialLoading}
            loadingLabel={copy.loading}
            loadingPlaceholder={table}
            onRetry={reload}
            retryLabel={t.common.retry}
          />
        </Box>
        {meta && (
          <>
            <Divider />
            <Box component="footer" px="md" py="sm">
              <Pagination
                disabled={loading}
                nextLabel={t.common.next}
                onPage={setPage}
                page={meta.page}
                pageSize={meta.page_size}
                previousLabel={t.common.previous}
                resultCountLabel={t.common.resultCount}
                resultCountSingularLabel={t.common.resultCountSingular}
                summary={t.common.pagination}
                total={meta.total}
              />
            </Box>
          </>
        )}
      </DataListPaper>
      {editing !== undefined && (
        <GuestContactDialog
          contact={editing}
          onSaved={() => {
            setEditing(undefined);
            reload();
          }}
          onStale={reload}
          onClose={() => setEditing(undefined)}
        />
      )}
      {deleting && (
        <DeleteContactDialog
          contact={deleting}
          onDeleted={() => {
            setDeleting(undefined);
            reload();
          }}
          onStale={reload}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </Stack>
  );
}

function ContactRow({
  contact,
  onEdit,
  onDelete,
}: {
  contact: GuestContact;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { locale } = useAdminI18n();
  const copy = guestContactsCopy(locale);
  const { provinceName, wardName } = useAdministrativeUnitNames(
    contact.province_code,
    contact.ward_code,
    locale,
  );
  const actions = [
    { label: copy.edit, Icon: IconPencil, color: "gray", onClick: onEdit },
    { label: copy.delete, Icon: IconTrash, color: "red", onClick: onDelete },
  ];
  return (
    <Table.Tr>
      <Table.Td>{contact.recipient_name}</Table.Td>
      <Table.Td>{formatVietnamPhone(contact.phone_number)}</Table.Td>
      <Table.Td>
        {[contact.address, wardName ?? contact.ward_code, provinceName ?? contact.province_code]
          .filter(Boolean)
          .join(", ")}
      </Table.Td>
      <Table.Td>
        <Group gap="xs" wrap="nowrap">
          {actions.map(({ label, Icon, color, onClick }) => {
            const name = label.replace("{name}", contact.recipient_name);
            return (
              <Tooltip key={label} label={name}>
                <ActionIcon aria-label={name} color={color} variant="subtle" onClick={onClick}>
                  <Icon size={16} aria-hidden />
                </ActionIcon>
              </Tooltip>
            );
          })}
        </Group>
      </Table.Td>
    </Table.Tr>
  );
}

function DeleteContactDialog({
  contact,
  onDeleted,
  onStale,
  onClose,
}: {
  contact: GuestContact;
  onDeleted: () => void;
  onStale: () => void;
  onClose: () => void;
}) {
  const { locale, t } = useAdminI18n();
  const copy = guestContactsCopy(locale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await deleteGuestContact(contact.id);
      onDeleted();
    } catch (caught) {
      // Another Admin may have removed it first.
      if ((caught as Error).message === "store_guest_contact_not_found") return onDeleted();
      setError(requestErrorMessage(caught, t));
      setBusy(false);
      if (isUncertainMutationError(caught)) onStale();
    }
  }

  return (
    <ConfirmationDialog
      title={copy.deleteTitle}
      cancelLabel={copy.cancel}
      confirmLabel={copy.confirmDelete}
      busyLabel={copy.deleting}
      busy={busy}
      danger
      error={error || undefined}
      onCancel={onClose}
      onConfirm={() => void confirm()}
    >
      <Text>{copy.deleteMessage.replace("{name}", contact.recipient_name)}</Text>
    </ConfirmationDialog>
  );
}
