"use client";

import { Avatar, Box, Button, Divider, Group, Stack, Table, Text } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { adminListHref, readAdminListPage } from "@/lib/admin-list-navigation";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { DataListPaper } from "@/components/data-list-paper";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { ListState } from "@/components/list-state";
import { ListToolbar, listFilterSelectProps } from "@/components/list-toolbar";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";
import { FormSelect, Status } from "@/components/nfv-controls";
import { Pagination } from "@/components/pagination";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { requireResponseEntity } from "@/lib/api-response";
import { formatAdminDateTime } from "@/lib/admin-date";
import { apiEnvelope } from "@/lib/client-api";
import { invalidApiResponse, requestErrorMessage } from "@/lib/client-error";
import { mediaUrlForWidth } from "@/lib/media";
import type { PaginationMeta, Testimonial, TestimonialStatus, TestimonialType } from "@/lib/types";
import { usePaginatedList } from "@/lib/use-paginated-list";

const statuses: TestimonialStatus[] = ["draft", "published", "hidden"];
const types: TestimonialType[] = ["customer", "farmer"];

function validateTestimonialRecord(item: Testimonial) {
  requireResponseEntity(item);
  if (typeof item.display_name !== "string") throw invalidApiResponse();
}

export function TestimonialList() {
  const { t } = useAdminI18n();
  const router = useRouter();
  const params = useSearchParams();
  const search = params.get("search")?.trim() ?? "";
  const status = statuses.find((value) => value === params.get("status")) ?? "";
  const type = types.find((value) => value === params.get("type")) ?? "";
  const page = readAdminListPage(params);
  const [query, setQuery] = useState(search);
  const filters = useListFilterDraft({ status, type });
  const activeFilterCount = Number(Boolean(status)) + Number(Boolean(type));

  useEffect(() => setQuery(search), [search]);

  function navigate(patch: Record<string, string>) {
    router.push(adminListHref("/testimonials", params, patch), { scroll: false });
  }

  const fetchPage = useCallback(
    (page: number, signal: AbortSignal) => {
      const params = new URLSearchParams({
        page: String(page),
        page_size: "20",
        search,
        status,
        type,
      });
      return apiEnvelope<Testimonial[], PaginationMeta>(`admin/testimonials?${params}`, { signal });
    },
    [search, status, type],
  );
  const getErrorMessage = useCallback((caught: unknown) => requestErrorMessage(caught, t), [t]);
  const { error, items, loading, meta, reload, setPage } = usePaginatedList({
    fetchPage,
    validateRecord: validateTestimonialRecord,
    getErrorMessage,
    controlledPage: page,
    onPage: (next) => navigate({ page: next > 1 ? String(next) : "" }),
    requestKey: JSON.stringify([search, status, type]),
  });

  useEffect(() => {
    if (loading || !meta) return;
    const lastPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
    if (page <= lastPage) return;
    router.replace(
      adminListHref("/testimonials", params, { page: lastPage > 1 ? String(lastPage) : "" }),
      { scroll: false },
    );
  }, [loading, meta, page, params, router]);

  const initialLoading = loading && items === null;
  const columns = [
    t.testimonials.testimonial,
    t.testimonials.typeLabel,
    t.testimonials.statusLabel,
    t.testimonials.featured,
    t.testimonials.updatedAt,
  ];
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={760}
      role="region"
      aria-label={t.common.testimonials}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={t.common.testimonials} aria-busy={loading || undefined} withRowBorders>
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
            <TableSkeletonRows columns={columns.length} height={40} />
          ) : (
            items?.map((item) => (
              <Table.Tr key={item.id} onClick={openRecordFromRow} style={{ cursor: "pointer" }}>
                <Table.Td>
                  <Group gap="sm" wrap="nowrap" miw={0}>
                    <Avatar
                      src={item.image ? mediaUrlForWidth(item.image, 80) : null}
                      alt=""
                      size={40}
                      radius="xl"
                      color="forest"
                      aria-hidden
                    >
                      {item.display_name.slice(0, 1).toUpperCase()}
                    </Avatar>
                    <DataListRecordLink
                      component={AdminNavigationLink}
                      aria-label={`${t.testimonials.view}: ${item.display_name}`}
                      href={`/testimonials/${item.id}`}
                      data-record-link
                      style={{ overflowWrap: "anywhere" }}
                    >
                      {item.display_name}
                    </DataListRecordLink>
                  </Group>
                </Table.Td>
                <Table.Td>{t.testimonials.types[item.type]}</Table.Td>
                <Table.Td>
                  <Status
                    domain="testimonial"
                    status={item.status}
                    label={t.testimonials.statuses[item.status]}
                  />
                </Table.Td>
                <Table.Td>
                  {item.featured ? t.testimonials.featured : t.testimonials.notFeatured}
                </Table.Td>
                <Table.Td>
                  <Stack gap={4}>
                    <Text component="time" dateTime={item.updated_at} size="sm">
                      {formatAdminDateTime(item.updated_at)}
                    </Text>
                    {item.published_at && (
                      <Text size="xs" c="dimmed">
                        {t.testimonials.publishedAt}: {formatAdminDateTime(item.published_at)}
                      </Text>
                    )}
                  </Stack>
                </Table.Td>
              </Table.Tr>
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
          label: t.testimonials.searchLabel,
          placeholder: t.testimonials.searchPlaceholder,
          value: query,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: setQuery,
          onSubmit: (value) => {
            const nextSearch = value.trim();
            if (nextSearch === search && page === 1) reload();
            else navigate({ search: nextSearch, page: "" });
          },
          submitLabel: t.testimonials.search,
          clearLabel: t.common.clearFilters,
          onClear: () => {
            setQuery("");
            navigate({ search: "", page: "" });
          },
        }}
        filterPopover={{
          label: t.users.filter,
          activeCount: activeFilterCount,
          onOpen: filters.reset,
          onDismiss: filters.reset,
          clearLabel: t.common.clearFilters,
          clearDisabled: !status && !type && !filters.changed,
          onClear: () => {
            filters.setDraft({ status: "", type: "" });
            if (activeFilterCount) navigate({ status: "", type: "", page: "" });
          },
          apply: {
            label: t.users.applyFilters,
            disabled: !filters.changed,
            onApply: () =>
              navigate({ status: filters.draft.status, type: filters.draft.type, page: "" }),
          },
          children: (
            <>
              <FormSelect
                {...listFilterSelectProps}
                label={t.testimonials.filterStatus}
                value={filters.draft.status}
                onChange={(value) =>
                  filters.setDraft((current) => ({
                    ...current,
                    status: statuses.find((status) => status === value) ?? "",
                  }))
                }
                data={[
                  { value: "", label: t.testimonials.allStatuses },
                  ...statuses.map((value) => ({ value, label: t.testimonials.statuses[value] })),
                ]}
              />
              <FormSelect
                {...listFilterSelectProps}
                label={t.testimonials.filterType}
                value={filters.draft.type}
                onChange={(value) =>
                  filters.setDraft((current) => ({
                    ...current,
                    type: types.find((type) => type === value) ?? "",
                  }))
                }
                data={[
                  { value: "", label: t.testimonials.allTypes },
                  ...types.map((value) => ({ value, label: t.testimonials.types[value] })),
                ]}
              />
            </>
          ),
        }}
        refresh={{
          label: t.common.refreshList,
          onRefresh: reload,
          loading: loading && items !== null,
          disabled: initialLoading,
        }}
        primaryAction={
          <Button
            component={AdminNavigationLink}
            href="/testimonials/new"
            leftSection={<IconPlus size={16} aria-hidden />}
          >
            {t.testimonials.create}
          </Button>
        }
      />
      <DataListPaper>
        {Boolean(items?.length) && table}
        <Box p={error && !loading ? "md" : undefined}>
          <ListState
            embedded
            empty={t.testimonials.empty}
            noResults={search || status || type ? t.testimonials.empty : undefined}
            error={error}
            hasData={items !== null}
            isEmpty={items?.length === 0}
            loading={loading}
            loadingLabel={t.testimonials.loading}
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
