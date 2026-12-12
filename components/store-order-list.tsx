"use client";
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Menu,
  VisuallyHidden,
} from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import {
  IconCopy,
  IconDots,
  IconNotes,
  IconPrinter,
  IconShare,
  IconTrash,
  IconPlus,
  IconUser,
  IconX,
} from "@tabler/icons-react";

import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { FormSelect } from "@/components/nfv-controls";
import { DataListPaper } from "@/components/data-list-paper";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { ListState } from "@/components/list-state";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { ListToolbar } from "@/components/list-toolbar";
import { Pagination } from "@/components/pagination";
import { SortableTh } from "@/components/sortable-th";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { StoreOrderInvoiceDialog } from "@/components/store-order-invoice-dialog";
import { useStoreOrderShare } from "@/components/store-order-share";
import { StoreOrderListNoteDialog } from "@/components/store-order-note-dialog";
import {
  useStoreOrderListDialog,
  type StoreOrderListDialogKind,
} from "@/components/use-store-order-list-dialog";
import { canDeleteStoreOrder, StoreOrderListDelete } from "@/components/store-order-delete";
import { StoreOrderPaymentStatus } from "@/components/store-order-summary";
import { StoreOrderStatusBadge } from "@/components/store-order-status";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";
import { formatAdminDateTime } from "@/lib/admin-date";
import { userAccountPhone } from "@/lib/admin-users";
import { useAdminUserDetail } from "@/lib/admin-users-query";
import { requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import {
  canPrintStoreOrder,
  duplicateStoreOrderHref,
  formatStoreMoney,
  formatStoreDeliveryDate,
  readStoreOrderListContext,
  storeOrderStatuses,
  storeOrderListHref,
  type StoreOrderListContext,
} from "@/lib/store-orders";
import { formatVietnamPhone } from "@/lib/phone-number";
import { storeOrdersCopy, storeOrderStatusLabel } from "@/lib/store-orders-copy";
import type { StoreOrder, StoreOrderSort, StoreOrderSource, StorePaymentStatus } from "@/lib/types";
import { useStoreOrderList } from "@/lib/use-store-order-list";

type StoreOrderOpener = { listHref: string; orderId: string; x: number; y: number; left: number };

// A breadcrumb opens a new history entry. Keep its opener in the current admin session only.
const breadcrumbOpeners = new WeakMap<QueryClient, StoreOrderOpener>();

export function StoreOrderList({ publicOrigin }: { publicOrigin: string | null }) {
  const client = useQueryClient();
  const { ref: contentRef, width: contentWidth } = useElementSize();
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const searchParams = useSearchParams()?.toString() ?? "";
  const context = useMemo(
    () => readStoreOrderListContext(new URLSearchParams(searchParams)),
    [searchParams],
  );
  const { userId, search, status, paymentStatus, source, overdue, sort, page } = context;
  const listHref = storeOrderListHref(context);
  const scoped = userId !== undefined;
  const ownerQuery = useAdminUserDetail(userId ?? null, locale);
  const ownerMissing = (ownerQuery.error as ClientApiError | null)?.status === 404;
  const owner = ownerMissing || ownerQuery.accessDenied ? undefined : ownerQuery.data?.data;
  const ownerError = !scoped
    ? ""
    : userId === null
      ? c.invalidUserFilter
      : ownerQuery.accessDenied
        ? t.common.forbidden
        : ownerMissing
          ? c.userNotFound
          : ownerQuery.error
            ? requestErrorMessage(ownerQuery.error, t)
            : ownerQuery.waitingForConnection
              ? t.users.offline
              : "";
  const [query, setQuery] = useState(search);
  const compactStatusFilter = contentWidth < 880;
  const filters = useListFilterDraft({ status, paymentStatus, source, overdue });
  const [previousCompact, setPreviousCompact] = useState(compactStatusFilter);
  if (previousCompact !== compactStatusFilter) {
    setPreviousCompact(compactStatusFilter);
    filters.setDraft((draft) => ({ ...draft, status }));
  }
  useEffect(() => setQuery(search), [search]);
  const listRoot = useRef<HTMLDivElement>(null);
  const tableScroll = useRef<HTMLDivElement>(null);
  const sortFocus = useRef<string | null>(null);
  const restoredFrom = useRef<string | null>(null);
  const isCurrentLocation = useCallback(
    () =>
      window.location.pathname === "/store-orders" &&
      new URLSearchParams(window.location.search).toString() === searchParams,
    [searchParams],
  );
  const navigateList = useCallback(
    (changes: Partial<StoreOrderListContext>) => {
      if (!isCurrentLocation()) return;
      const href = storeOrderListHref({ ...context, ...changes });
      if (href !== window.location.pathname + window.location.search) {
        window.history.replaceState(null, "", href);
      }
    },
    [context, isCurrentLocation],
  );
  const setPage = useCallback((page: number) => navigateList({ page }), [navigateList]);
  const errorMessage = useCallback((error: unknown) => requestErrorMessage(error, t), [t]);
  const list = useStoreOrderList({
    userId: userId ?? undefined,
    enabled: !scoped || Boolean(owner),
    retire: scoped && (ownerQuery.accessDenied || ownerMissing),
    page,
    onPage: setPage,
    isCurrentLocation,
    search,
    sort,
    status,
    paymentStatus,
    source,
    overdue,
    getErrorMessage: errorMessage,
  });
  const { items, meta } = list;
  const { shareOrder, sharingOrderId } = useStoreOrderShare(publicOrigin, items ? listHref : "");
  const { openDialog, dialog, loadingOrderId, closeDialog } = useStoreOrderListDialog(
    items ? listHref : "",
  );
  function unavailable(reason: "access" | "missing", message: string) {
    if (reason === "access") list.retireAccess(message);
    else list.reload();
  }
  const loading = list.loading || (scoped && !owner && !ownerError);
  const error = list.error || ownerError;
  const ownerLabel =
    owner && !list.accessDenied
      ? [owner.name, userAccountPhone(owner)].filter(Boolean).join(" · ")
      : "";

  // Store detail is a full route. Preserve the opener on this list's browser history entry.
  function rememberOrder(orderId: string) {
    const opener = {
      listHref,
      orderId,
      x: window.scrollX,
      y: window.scrollY,
      left: tableScroll.current?.scrollLeft ?? 0,
    };
    breadcrumbOpeners.set(client, opener);
    window.history.replaceState({ ...window.history.state, storeOrderOpener: opener }, "");
  }

  useLayoutEffect(() => {
    if (!isCurrentLocation() || loading || (!items && !error)) return;
    const { hash } = window.location;
    const saved = window.history.state?.storeOrderOpener as StoreOrderOpener | undefined;
    const historyOpener = saved?.listHref === listHref ? saved : undefined;
    const anchor = "#store-order-";
    const orderId =
      historyOpener?.orderId ?? (hash.startsWith(anchor) ? hash.slice(anchor.length) : "");
    if (!orderId) {
      restoredFrom.current = null;
      return;
    }
    const key = `${listHref}:${orderId}`;
    if (restoredFrom.current === key) return;
    restoredFrom.current = key;
    const target = document.getElementById(`store-order-${orderId}`);
    const breadcrumbOpener = breadcrumbOpeners.get(client);
    const opener =
      historyOpener ??
      (breadcrumbOpener?.listHref === listHref && breadcrumbOpener.orderId === orderId
        ? breadcrumbOpener
        : undefined);
    if (opener && target) {
      if (tableScroll.current) tableScroll.current.scrollLeft = opener.left;
      if (window.scrollX !== opener.x || window.scrollY !== opener.y) {
        window.scrollTo(opener.x, opener.y);
      }
    } else {
      target?.scrollIntoView?.({ block: "nearest" });
    }
    (target ?? listRoot.current)?.focus({ preventScroll: true });
  }, [client, isCurrentLocation, listHref, items, error, loading]);

  function refresh() {
    if (userId) void ownerQuery.refetch({ cancelRefetch: false });
    list.reload();
  }

  function submit(value: string) {
    if (loading) return;
    const next = value.trim();
    if (next === search && page === 1) refresh();
    else navigateList({ search: next, page: 1 });
  }

  function clear() {
    setQuery("");
    navigateList({
      search: "",
      status: "",
      paymentStatus: "",
      source: "",
      overdue: false,
      page: 1,
    });
  }

  const narrowingFilters = Boolean(search || status || paymentStatus || source || overdue);
  const initialLoading = loading && items === null;
  const statusOptions = [
    { value: "", label: c.all },
    ...storeOrderStatuses.map((value) => ({
      value,
      label: storeOrderStatusLabel(value, locale),
    })),
  ];

  function changeStatus(value: string | null) {
    const status = storeOrderStatuses.find((status) => status === value) ?? "";
    navigateList({ status, page: 1 });
  }

  const sortProps = {
    sort,
    firstDirection: "desc" as const,
    disabled: initialLoading,
    focusRef: sortFocus,
    onSort: (next: StoreOrderSort) => navigateList({ sort: next, page: 1 }),
  };

  const table = (
    <Table.ScrollContainer
      ref={tableScroll}
      type="native"
      minWidth={900}
      role="region"
      aria-label={c.title}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={c.title} aria-busy={loading || undefined} withRowBorders>
        <Table.Thead>
          <Table.Tr>
            <SortableTh {...sortProps} column="created">
              {c.orderColumn}
            </SortableTh>
            <Table.Th scope="col">{c.recipient}</Table.Th>
            <Table.Th scope="col">{c.source}</Table.Th>
            <SortableTh {...sortProps} column="delivery_date">
              {c.deliveryDate}
            </SortableTh>
            <SortableTh {...sortProps} column="total" ta="right">
              {c.total}
            </SortableTh>
            <Table.Th scope="col">{c.orderStatus}</Table.Th>
            <Table.Th scope="col">{c.paymentStatus}</Table.Th>
            <Table.Th scope="col" w="1%">
              <VisuallyHidden>{c.actions}</VisuallyHidden>
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows
              columns={8}
              height={36}
              alignments={[
                undefined,
                undefined,
                undefined,
                undefined,
                "right",
                undefined,
                undefined,
                "right",
              ]}
            />
          ) : (
            items?.map((item) => {
              const deliveryDate = item.delivery_date;
              const formattedDeliveryDate = formatStoreDeliveryDate(item);
              const orderLinkId = `store-order-${item.id}`;
              return (
                <Table.Tr style={{ cursor: "pointer" }} key={item.id} onClick={openRecordFromRow}>
                  <Table.Td>
                    <Stack gap={4}>
                      <DataListRecordLink
                        component={AdminNavigationLink}
                        id={orderLinkId}
                        data-record-link
                        aria-label={`${item.reference_code}: ${item.shipping_address.recipient_name}`}
                        href={storeOrderListHref(context, item.id)}
                        onNavigate={(event) => {
                          if (isCurrentLocation()) rememberOrder(item.id);
                          else event.preventDefault();
                        }}
                      >
                        {item.reference_code}
                      </DataListRecordLink>
                      <Text size="sm" c="dimmed">
                        <VisuallyHidden component="span">{c.placedAt}</VisuallyHidden>{" "}
                        <time dateTime={item.placed_at}>{formatAdminDateTime(item.placed_at)}</time>
                      </Text>
                    </Stack>
                  </Table.Td>
                  <Table.Td>
                    <Stack gap={4}>
                      <Text fw={600}>{item.shipping_address.recipient_name}</Text>
                      <Text size="sm" c="dimmed">
                        {formatVietnamPhone(item.shipping_address.phone_number) || "—"}
                      </Text>
                    </Stack>
                  </Table.Td>
                  <Table.Td style={{ whiteSpace: "nowrap" }}>{c.sources[item.source]}</Table.Td>
                  <Table.Td style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                    <Stack gap={4} align="flex-start">
                      {deliveryDate && formattedDeliveryDate !== "—" ? (
                        <time dateTime={deliveryDate}>{formattedDeliveryDate}</time>
                      ) : (
                        formattedDeliveryDate
                      )}
                      {item.is_overdue && (
                        <Badge color="red" variant="light">
                          {c.overdue}
                        </Badge>
                      )}
                    </Stack>
                  </Table.Td>
                  <Table.Td ta="right" fw={600} style={{ fontVariantNumeric: "tabular-nums" }}>
                    {formatStoreMoney(item.total_vnd, locale)}
                  </Table.Td>
                  <Table.Td>
                    <Stack gap={4} align="flex-start">
                      <StoreOrderStatusBadge order={item} />
                    </Stack>
                  </Table.Td>
                  <Table.Td>
                    <StoreOrderPaymentStatus status={item.payment_status} />
                  </Table.Td>
                  <Table.Td>
                    <OrderMenu
                      order={item}
                      describedBy={orderLinkId}
                      busy={loadingOrderId === item.id || sharingOrderId === item.id}
                      disabled={loadingOrderId !== null}
                      sharing={sharingOrderId !== null}
                      onShare={() => void shareOrder(item.id, unavailable, isCurrentLocation)}
                      onOpen={(kind, opener) =>
                        void openDialog(kind, item.id, opener, unavailable, isCurrentLocation)
                      }
                    />
                  </Table.Td>
                </Table.Tr>
              );
            })
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );

  return (
    <Stack ref={contentRef} component="section" aria-busy={loading} gap="md" miw={0}>
      {dialog?.kind === "print" && (
        <StoreOrderInvoiceDialog
          order={dialog.order}
          opener={dialog.opener}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === "note" && (
        <StoreOrderListNoteDialog
          key={dialog.order.id}
          order={dialog.order}
          returnFocusRef={{ current: dialog.opener }}
          isCurrentLocation={isCurrentLocation}
          onClose={closeDialog}
          onSaved={closeDialog}
          onReload={() => {
            closeDialog();
            void openDialog("note", dialog.order.id, dialog.opener, unavailable, isCurrentLocation);
          }}
          onUnavailable={(reason, message) => {
            closeDialog();
            unavailable(reason, message);
          }}
        />
      )}
      {dialog?.kind === "delete" && (
        <StoreOrderListDelete
          key={dialog.order.id}
          order={dialog.order}
          opener={dialog.opener}
          onClose={closeDialog}
          isCurrentLocation={isCurrentLocation}
          onUnavailable={unavailable}
        />
      )}
      {!compactStatusFilter && (
        <SegmentedControl
          aria-label={c.orderStatus}
          data={statusOptions}
          value={status}
          onChange={changeStatus}
          w="fit-content"
          maw="100%"
        />
      )}
      <ListToolbar
        busy={loading}
        search={{
          label: c.search,
          placeholder: c.searchPlaceholder,
          value: query,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: (value) => {
            setQuery(value);
            if (!value.trim() && search) {
              navigateList({ search: "", page: 1 });
            }
          },
          onSubmit: submit,
          submitLabel: loading ? c.searching : c.searchButton,
        }}
        filterPopover={{
          label: t.users.filter,
          activeCount:
            Number(compactStatusFilter && Boolean(status)) +
            Number(Boolean(paymentStatus)) +
            Number(Boolean(source)) +
            Number(overdue),
          clearLabel: t.common.clearFilters,
          onOpen: filters.reset,
          onDismiss: filters.reset,
          clearDisabled: !status && !paymentStatus && !source && !overdue && !filters.changed,
          onClear: () => {
            const next = {
              status: "" as const,
              paymentStatus: "" as const,
              source: "" as const,
              overdue: false,
            };
            filters.setDraft(next);
            if (status || paymentStatus || source || overdue) navigateList({ ...next, page: 1 });
          },
          apply: {
            label: t.users.applyFilters,
            disabled: !filters.changed,
            onApply: () => navigateList({ ...filters.draft, page: 1 }),
          },
          children: (
            <>
              {compactStatusFilter && (
                <FormSelect
                  comboboxProps={{ withinPortal: false, floatingStrategy: "fixed" }}
                  label={c.orderStatus}
                  disabled={loading}
                  value={filters.draft.status}
                  onChange={(value) =>
                    filters.setDraft((current) => ({
                      ...current,
                      status: storeOrderStatuses.find((status) => status === value) ?? "",
                    }))
                  }
                  data={statusOptions}
                />
              )}
              <FormSelect
                comboboxProps={{ withinPortal: false, floatingStrategy: "fixed" }}
                label={c.paymentStatus}
                disabled={loading}
                value={filters.draft.paymentStatus}
                onChange={(value) =>
                  filters.setDraft((current) => ({
                    ...current,
                    paymentStatus: (value ?? "") as StorePaymentStatus | "",
                  }))
                }
                data={[
                  { value: "", label: c.all },
                  ...Object.entries(c.paymentStatuses).map(([value, label]) => ({ value, label })),
                ]}
              />
              <FormSelect
                comboboxProps={{ withinPortal: false, floatingStrategy: "fixed" }}
                label={c.source}
                disabled={loading}
                value={filters.draft.source}
                onChange={(value) =>
                  filters.setDraft((current) => ({
                    ...current,
                    source: (value ?? "") as StoreOrderSource | "",
                  }))
                }
                data={[
                  { value: "", label: c.all },
                  ...Object.entries(c.sources).map(([value, label]) => ({ value, label })),
                ]}
              />
              <FormSelect
                comboboxProps={{ withinPortal: false, floatingStrategy: "fixed" }}
                label={c.deliveryDate}
                disabled={loading}
                value={filters.draft.overdue ? "overdue" : ""}
                onChange={(value) =>
                  filters.setDraft((current) => ({ ...current, overdue: value === "overdue" }))
                }
                data={[
                  { value: "", label: c.all },
                  { value: "overdue", label: c.overdue },
                ]}
              />
            </>
          ),
        }}
        refresh={{
          label: c.refreshList,
          onRefresh: refresh,
          loading: loading && items !== null,
          disabled: initialLoading || userId === null,
        }}
        primaryAction={
          <Button
            component={AdminNavigationLink}
            href="/store-orders/new"
            leftSection={<IconPlus size={16} aria-hidden />}
          >
            {c.createOrder}
          </Button>
        }
      />
      {scoped && (
        <Paper withBorder p="sm" role="region" aria-label={c.userFilter}>
          <Group justify="space-between" gap="xs">
            <Group gap="xs" wrap="nowrap" miw={0}>
              <IconUser size={16} aria-hidden />
              <Stack gap={2} miw={0} style={{ overflowWrap: "anywhere" }}>
                <Text size="sm" fw={600}>
                  {c.userFilter}
                </Text>
                {ownerLabel && (
                  <Text size="sm" c="dimmed">
                    {ownerLabel}
                  </Text>
                )}
                {!ownerLabel && !error && (
                  <Text size="sm" c="dimmed" role="status">
                    {c.loadingUserFilter}
                  </Text>
                )}
              </Stack>
            </Group>
            <Button
              variant="default"
              size="compact-sm"
              rightSection={<IconX size={14} aria-hidden />}
              onClick={() => {
                listRoot.current?.focus({ preventScroll: true });
                navigateList({ userId: undefined, page: 1 });
              }}
            >
              {c.clearUserFilter}
            </Button>
          </Group>
        </Paper>
      )}
      <DataListPaper ref={listRoot} tabIndex={-1}>
        {items?.length ? table : null}
        <Box p={error && !loading ? "md" : undefined}>
          {userId === null ? (
            <Alert color="red" role="alert">
              {c.invalidUserFilter}
            </Alert>
          ) : (
            <ListState
              embedded
              loadingPlaceholder={table}
              empty={scoped ? c.noOrders : c.empty}
              noResults={narrowingFilters ? c.empty : undefined}
              description={scoped && !narrowingFilters ? c.emptyUserOrders : undefined}
              action={
                narrowingFilters && items?.length === 0 ? (
                  <Button variant="default" onClick={clear}>
                    {t.common.clearFilters}
                  </Button>
                ) : undefined
              }
              error={loading ? "" : error}
              hasData={items !== null}
              isEmpty={items?.length === 0}
              loading={initialLoading}
              loadingLabel={c.loading}
              onRetry={refresh}
              retryLabel={t.common.retry}
            />
          )}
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
    </Stack>
  );
}

function OrderMenu({
  order,
  describedBy,
  busy,
  disabled,
  sharing,
  onShare,
  onOpen,
}: {
  order: StoreOrder;
  describedBy: string;
  busy: boolean;
  disabled: boolean;
  sharing: boolean;
  onShare: () => void;
  onOpen: (kind: StoreOrderListDialogKind, opener: HTMLButtonElement) => void;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Menu position="bottom-end" returnFocus>
      <Menu.Target>
        <ActionIcon
          ref={trigger}
          variant="subtle"
          color="gray"
          type="button"
          aria-label={c.actions}
          aria-describedby={describedBy}
          loading={busy}
          disabled={disabled}
        >
          <IconDots size={18} aria-hidden />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown onClick={(event) => event.stopPropagation()}>
        <Menu.Item
          component={AdminNavigationLink}
          href={duplicateStoreOrderHref(order.id)}
          prefetch={false}
          leftSection={<IconCopy size={16} aria-hidden />}
        >
          {c.duplicateOrder}
        </Menu.Item>
        <Menu.Item
          disabled={sharing}
          onClick={onShare}
          leftSection={<IconShare size={16} aria-hidden />}
        >
          {c.share}
        </Menu.Item>
        <Menu.Item
          disabled={!canPrintStoreOrder(order)}
          onClick={() => trigger.current && onOpen("print", trigger.current)}
          leftSection={<IconPrinter size={16} aria-hidden />}
        >
          {c.printInvoice}
        </Menu.Item>
        {order.allowed_actions.includes("edit_note") && (
          <Menu.Item
            onClick={() => trigger.current && onOpen("note", trigger.current)}
            leftSection={<IconNotes size={16} aria-hidden />}
          >
            {c.adminNote}
          </Menu.Item>
        )}
        {canDeleteStoreOrder(order) && (
          <>
            <Menu.Divider />
            <Menu.Item
              color="danger"
              onClick={() => trigger.current && onOpen("delete", trigger.current)}
              leftSection={<IconTrash size={16} aria-hidden />}
            >
              {c.deleteOrder}
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}
