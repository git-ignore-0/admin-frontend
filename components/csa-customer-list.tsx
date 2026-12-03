"use client";

import { Box, Button, Divider, Select, Stack, Table, Text } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { CSAFirstAssignmentDialog } from "@/components/csa-first-assignment-dialog";
import { DataListPaper } from "@/components/data-list-paper";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { ListState } from "@/components/list-state";
import { ListToolbar } from "@/components/list-toolbar";
import { MembershipStatusBadge } from "@/components/membership-status-badge";
import { PageHeading } from "@/components/page-heading";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { Pagination } from "@/components/pagination";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { formatAdminDate } from "@/lib/admin-date";
import { userAccountPhone } from "@/lib/admin-users";
import { useAdminUsersList } from "@/lib/admin-users-query";
import { requestErrorMessage } from "@/lib/client-error";
import {
  csaCustomerHref,
  csaCustomerPath,
  readCsaCustomerListContext,
} from "@/lib/csa-customers-query";
import { membershipStatuses } from "@/lib/types";

const emptyParams = new URLSearchParams();

function findCustomerLink(root: HTMLElement | null, id: string) {
  return Array.from(root?.querySelectorAll<HTMLAnchorElement>("[data-record-link]") ?? []).find(
    (link) => link.dataset.csaCustomerId === id,
  );
}

export function CSACustomerList() {
  const { locale, t } = useAdminI18n();
  const copy = t.csaCustomers;
  const pathname = usePathname();
  const params = useSearchParams();
  const mobile = useMediaQuery("(max-width: 47.99em)");
  const context = readCsaCustomerListContext(params ?? emptyParams);
  const { search, status, page } = context;
  const [draftSearch, setDraftSearch] = useState(search);
  const [filters, setFilters] = useState(status);
  const [assignOpen, setAssignOpen] = useState(false);
  const selectedId = pathname?.startsWith(`${csaCustomerPath}/`)
    ? pathname.slice(csaCustomerPath.length + 1)
    : undefined;
  const previousSelection = useRef(selectedId);
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<{ element: HTMLElement; x: number; y: number } | null>(null);
  const restoredOpener = useRef<HTMLElement | null>(null);
  const list = useAdminUsersList({ page, search, hasMembership: true, csa: { locale, status } });
  const { data: items, meta } = list.data ?? {};
  const error = list.accessDenied
    ? t.common.forbidden
    : list.error
      ? requestErrorMessage(list.error, t)
      : list.waitingForConnection
        ? t.users.offline
        : "";
  const initialLoading = !items && list.isPending && !error;
  const loading = list.isFetching;

  useEffect(() => setDraftSearch(search), [search]);
  useEffect(() => {
    const returning = !selectedId && previousSelection.current;
    previousSelection.current = selectedId;
    if (selectedId) {
      restoredOpener.current = null;
      setAssignOpen(false);
    }
    if (!returning) return;
    const saved = opener.current;
    opener.current = null;
    const frame = window.requestAnimationFrame(() => {
      const target = saved?.element.isConnected
        ? saved.element
        : (findCustomerLink(root.current, returning) ?? root.current);
      if (saved && (window.scrollX !== saved.x || window.scrollY !== saved.y)) {
        window.scrollTo(saved.x, saved.y);
      }
      target?.focus({ preventScroll: true });
      if (target !== root.current && document.activeElement === target) {
        restoredOpener.current = target;
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedId]);

  useLayoutEffect(() => {
    const target = restoredOpener.current;
    if (!target || target.isConnected) return;
    restoredOpener.current = null;
    if (!selectedId && document.activeElement === document.body) {
      root.current?.focus({ preventScroll: true });
    }
  }, [items, selectedId]);

  function navigateList(next: typeof context) {
    const href = csaCustomerHref(next);
    if (href !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, "", href);
    }
  }

  useEffect(() => {
    if (selectedId || !meta || loading) return;
    const lastPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
    if (page > lastPage) {
      window.history.replaceState(null, "", csaCustomerHref({ search, status, page: lastPage }));
    }
  }, [loading, meta, page, search, selectedId, status]);

  async function refresh() {
    await list.refetch({ cancelRefetch: false });
  }

  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={620}
      role="region"
      aria-label={copy.title}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={copy.title} aria-busy={loading || undefined} withRowBorders>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">{copy.customer}</Table.Th>
            <Table.Th scope="col">{t.memberships.package}</Table.Th>
            <Table.Th scope="col">{t.memberships.lastReceiptDate}</Table.Th>
            <Table.Th scope="col">{copy.statusFilter}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows columns={4} />
          ) : (
            items?.map((item) => {
              const selected = selectedId === item.id;
              const summary = item.csa_summary;
              return (
                <Table.Tr
                  key={item.id}
                  data-selected={selected || undefined}
                  onClick={openRecordFromRow}
                  style={{ cursor: "pointer" }}
                >
                  <Table.Td>
                    <Stack gap={4} style={{ overflowWrap: "anywhere" }}>
                      <DataListRecordLink
                        component={AdminNavigationLink}
                        aria-current={selected ? "page" : undefined}
                        aria-label={`${copy.view}: ${item.name}`}
                        data-record-link
                        href={csaCustomerHref(context, item.id)}
                        onNavigate={() => {
                          const element = findCustomerLink(root.current, item.id);
                          if (element)
                            opener.current = { element, x: window.scrollX, y: window.scrollY };
                        }}
                        data-csa-customer-id={item.id}
                        scroll={false}
                      >
                        {item.name}
                      </DataListRecordLink>
                      <Text size="sm" c="dimmed">
                        {userAccountPhone(item) || "—"}
                      </Text>
                    </Stack>
                  </Table.Td>
                  <Table.Td>{summary?.package_name}</Table.Td>
                  <Table.Td>{formatAdminDate(summary?.last_receipt_date)}</Table.Td>
                  <Table.Td>
                    {summary && <MembershipStatusBadge status={summary.status} />}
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
    <Stack
      ref={root}
      tabIndex={-1}
      gap="md"
      miw={0}
      hidden={Boolean(mobile && selectedId)}
      inert={Boolean(selectedId) || undefined}
      style={mobile && selectedId ? { display: "none" } : undefined}
    >
      <PageHeading title={copy.title} visuallyHiddenTitle bottomSpacing={0} />
      <ListToolbar
        busy={loading}
        search={{
          label: copy.searchLabel,
          placeholder: copy.searchPlaceholder,
          value: draftSearch,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: setDraftSearch,
          onSubmit: (value) => {
            const applied = value.trim();
            if (applied === search && page === 1) void refresh();
            else navigateList({ ...context, search: applied, page: 1 });
          },
          submitLabel: copy.search,
          clearLabel: t.common.clearFilters,
          onClear: () => {
            setDraftSearch("");
            navigateList({ ...context, search: "", page: 1 });
          },
        }}
        filterPopover={{
          label: t.users.filter,
          activeCount: Number(Boolean(status)),
          onOpen: () => setFilters(status),
          onDismiss: () => setFilters(status),
          clearLabel: t.common.clearFilters,
          clearDisabled: !status && !filters,
          onClear: () => {
            setFilters("");
            if (status) navigateList({ ...context, status: "", page: 1 });
          },
          apply: {
            label: t.users.applyFilters,
            disabled: filters === status,
            onApply: () => navigateList({ ...context, status: filters, page: 1 }),
          },
          children: (
            <Select
              label={copy.statusFilter}
              placeholder={copy.allStatuses}
              value={filters || null}
              onChange={(value) =>
                setFilters(membershipStatuses.find((option) => option === value) ?? "")
              }
              data={membershipStatuses.map((value) => ({
                value,
                label: t.memberships.statuses[value],
              }))}
              comboboxProps={{ withinPortal: false, floatingStrategy: "fixed" }}
              clearable
            />
          ),
        }}
        refresh={{
          label: copy.refresh,
          onRefresh: refresh,
          loading: loading && items !== undefined,
          disabled: initialLoading,
        }}
        primaryAction={
          <Button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setAssignOpen(true)}
            leftSection={<IconPlus size={16} aria-hidden />}
          >
            {copy.assignPackage}
          </Button>
        }
      />
      <DataListPaper component="section">
        {Boolean(items?.length) && table}
        <Box p={error ? "md" : undefined}>
          <ListState
            embedded
            empty={copy.empty}
            noResults={search || status ? copy.noMatches : undefined}
            error={error}
            hasData={items !== undefined}
            isEmpty={items?.length === 0}
            loading={initialLoading}
            loadingLabel={copy.loading}
            loadingPlaceholder={table}
            onRetry={refresh}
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
                onPage={(next) => navigateList({ ...context, page: next })}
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
      <CSAFirstAssignmentDialog
        opened={assignOpen && !selectedId}
        context={context}
        onClose={() => setAssignOpen(false)}
      />
    </Stack>
  );
}
