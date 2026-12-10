"use client";

import { Box, Divider, Stack, Table, Text } from "@mantine/core";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { adminListHref, readAdminListPage } from "@/lib/admin-list-navigation";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { DataListPaper } from "@/components/data-list-paper";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { ListState } from "@/components/list-state";
import { ListToolbar, listFilterSelectProps } from "@/components/list-toolbar";
import { FormSelect, Status } from "@/components/nfv-controls";
import { Pagination } from "@/components/pagination";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { formatAdminDateTime } from "@/lib/admin-date";
import { apiEnvelope } from "@/lib/client-api";
import { requestErrorMessage } from "@/lib/client-error";
import { formatVietnamPhone } from "@/lib/phone-number";
import { requireRedemption } from "@/lib/rewards";
import type { PaginationMeta, RedemptionListItem, RedemptionStatus } from "@/lib/types";
import { usePaginatedList } from "@/lib/use-paginated-list";

const statuses: RedemptionStatus[] = ["pending", "contacted", "completed", "rejected"];

export function RedemptionList() {
  const { locale, t } = useAdminI18n();
  const router = useRouter();
  const params = useSearchParams();
  const search = params.get("search")?.trim() ?? "";
  const status = statuses.find((value) => value === params.get("status")) ?? "";
  const page = readAdminListPage(params);
  const [query, setQuery] = useState(search);
  const [draftStatus, setDraftStatus] = useState<RedemptionStatus | "">(status);
  useEffect(() => setQuery(search), [search]);

  function navigate(patch: Record<string, string>) {
    router.push(adminListHref("/redemptions", params, patch), { scroll: false });
  }

  const fetchPage = useCallback(
    (page: number, signal: AbortSignal) => {
      const params = new URLSearchParams({ page: String(page), search, status });
      return apiEnvelope<RedemptionListItem[], PaginationMeta>(`admin/redemptions?${params}`, {
        signal,
      });
    },
    [search, status],
  );
  const getErrorMessage = useCallback((caught: unknown) => requestErrorMessage(caught, t), [t]);
  const { error, items, loading, meta, reload, setPage } = usePaginatedList({
    fetchPage,
    validateRecord: requireRedemption,
    getErrorMessage,
    controlledPage: page,
    onPage: (next) => navigate({ page: next > 1 ? String(next) : "" }),
    requestKey: JSON.stringify([search, status]),
  });
  useEffect(() => {
    if (loading || !meta) return;
    const lastPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
    if (page <= lastPage) return;
    router.replace(
      adminListHref("/redemptions", params, { page: lastPage > 1 ? String(lastPage) : "" }),
      { scroll: false },
    );
  }, [loading, meta, page, params, router]);

  const initialLoading = loading && items === null;
  const columns = [
    t.redemptions.member,
    t.redemptions.reward,
    t.redemptions.points,
    t.redemptions.requestedAt,
    t.redemptions.status,
  ];
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={760}
      role="region"
      aria-label={t.common.redemptions}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={t.common.redemptions} aria-busy={loading || undefined} withRowBorders>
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
            <TableSkeletonRows columns={columns.length} height={48} />
          ) : (
            items?.map((item) => (
              <Table.Tr key={item.id} onClick={openRecordFromRow} style={{ cursor: "pointer" }}>
                <Table.Td>
                  <Stack gap={4} miw={0} style={{ overflowWrap: "anywhere" }}>
                    <DataListRecordLink
                      component={AdminNavigationLink}
                      data-record-link
                      aria-label={`${t.redemptions.view}: ${item.user.name}`}
                      href={`/redemptions/${item.id}`}
                    >
                      {item.user.name}
                    </DataListRecordLink>
                    <Text size="sm" c="dimmed">
                      {item.user.email}
                    </Text>
                    <Text size="sm" c="dimmed">
                      {formatVietnamPhone(item.user.phone) || "—"}
                    </Text>
                  </Stack>
                </Table.Td>
                <Table.Td style={{ overflowWrap: "anywhere" }}>
                  {locale === "en" ? item.reward_name_en_snapshot : item.reward_name_vi_snapshot}
                </Table.Td>
                <Table.Td>{item.point_cost_snapshot}</Table.Td>
                <Table.Td>
                  <Text component="time" dateTime={item.created_at} size="sm">
                    {formatAdminDateTime(item.created_at)}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Status
                    domain="redemption"
                    status={item.status}
                    label={t.redemptions.statuses[item.status]}
                  />
                </Table.Td>
              </Table.Tr>
            ))
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );

  return (
    <Stack gap="md" miw={0} aria-busy={loading}>
      <ListToolbar
        busy={loading}
        search={{
          label: t.redemptions.searchLabel,
          placeholder: t.users.searchPlaceholder,
          value: query,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: setQuery,
          submitLabel: t.users.search,
          onSubmit: (value) => {
            const nextSearch = value.trim();
            if (nextSearch === search && page === 1) reload();
            else navigate({ search: nextSearch, page: "" });
          },
          clearLabel: t.common.clearFilters,
          onClear: () => {
            setQuery("");
            navigate({ search: "", page: "" });
          },
        }}
        filterPopover={{
          label: t.users.filter,
          activeCount: Number(Boolean(status)),
          onOpen: () => setDraftStatus(status),
          onDismiss: () => setDraftStatus(status),
          clearLabel: t.common.clearFilters,
          clearDisabled: !status && !draftStatus,
          onClear: () => {
            setDraftStatus("");
            navigate({ status: "", page: "" });
          },
          apply: {
            label: t.users.applyFilters,
            disabled: draftStatus === status,
            onApply: () => navigate({ status: draftStatus, page: "" }),
          },
          children: (
            <FormSelect
              {...listFilterSelectProps}
              label={t.redemptions.filterStatus}
              value={draftStatus}
              onChange={(value) =>
                setDraftStatus(statuses.find((status) => status === value) ?? "")
              }
              data={[
                { value: "", label: t.redemptions.allStatuses },
                ...statuses.map((value) => ({ value, label: t.redemptions.statuses[value] })),
              ]}
            />
          ),
        }}
        refresh={{
          label: t.common.refreshList,
          onRefresh: reload,
          disabled: initialLoading,
          loading: loading && items !== null,
        }}
      />
      <DataListPaper>
        {Boolean(items?.length) && table}
        <Box p={error && !loading ? "md" : undefined}>
          <ListState
            embedded
            empty={t.redemptions.empty}
            noResults={search || status ? t.redemptions.empty : undefined}
            error={error}
            hasData={items !== null}
            isEmpty={items?.length === 0}
            loading={loading}
            loadingLabel={t.redemptions.loading}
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
                summary={t.common.pagination}
                total={meta.total}
                resultCountLabel={t.common.resultCount}
                resultCountSingularLabel={t.common.resultCountSingular}
              />
            </Box>
          </>
        )}
      </DataListPaper>
    </Stack>
  );
}
