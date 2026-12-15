"use client";

import { Box, Button, Divider, Group, Stack, Table, Text } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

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
import { requireResponseEntity, requireResponseList } from "@/lib/api-response";
import { formatAdminDateTimeInZone } from "@/lib/admin-date";
import { api } from "@/lib/client-api";
import { invalidApiResponse, isApiObject, requestErrorMessage } from "@/lib/client-error";
import type { Workshop, WorkshopStatus } from "@/lib/types";

const statuses: WorkshopStatus[] = ["upcoming", "ongoing", "completed"];
const pageSize = 20;

function validateWorkshopRecord(workshop: Workshop) {
  requireResponseEntity(workshop);
  requireResponseList(workshop.translations, (translation) => {
    if (
      !isApiObject(translation) ||
      typeof translation.locale !== "string" ||
      typeof translation.title !== "string"
    ) {
      throw invalidApiResponse();
    }
  });
}

export function WorkshopList() {
  const { t } = useAdminI18n();
  const router = useRouter();
  const params = useSearchParams();
  const search = params.get("search")?.trim() ?? "";
  const status = statuses.find((value) => value === params.get("status")) ?? "";
  const page = readAdminListPage(params);
  const [query, setQuery] = useState(search);
  const [draftStatus, setDraftStatus] = useState<WorkshopStatus | "">(status);
  const [items, setItems] = useState<Workshop[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((current) => current + 1);

  useEffect(() => setQuery(search), [search]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setItems(null);
    setError("");
    api<Workshop[]>("admin/workshops/", { signal: controller.signal })
      .then((data) => requireResponseList(data, validateWorkshopRecord))
      .then((data) => {
        if (!controller.signal.aborted) setItems(data);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(requestErrorMessage(caught, t));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [t, attempt]);

  function navigate(patch: Record<string, string>) {
    router.push(adminListHref("/workshops", params, patch), { scroll: false });
  }

  const matched = items?.filter(
    (item) =>
      (!status || item.effective_status === status) &&
      (!search ||
        item.translations.some((translation) =>
          translation.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
        )),
  );
  const lastPage = Math.max(1, Math.ceil((matched?.length ?? 0) / pageSize));
  const currentPage = Math.min(page, lastPage);
  const visible = matched?.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    if (loading || items === null || page <= lastPage) return;
    router.replace(
      adminListHref("/workshops", params, { page: lastPage > 1 ? String(lastPage) : "" }),
      { scroll: false },
    );
  }, [items, lastPage, loading, page, params, router]);

  const columns = [
    t.workshops.tableWorkshop,
    t.workshops.tableTime,
    t.workshops.tableLanguages,
    t.workshops.tableStatus,
  ];
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={640}
      role="region"
      aria-label={t.common.workshops}
      aria-hidden={loading || undefined}
      tabIndex={loading ? undefined : 0}
    >
      <Table aria-label={t.common.workshops} aria-busy={loading || undefined} withRowBorders>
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
          {loading ? (
            <TableSkeletonRows columns={columns.length} />
          ) : (
            visible?.map((item) => {
              const title =
                item.translations.find((translation) => translation.locale === item.default_locale)
                  ?.title || t.workshops.untitled;
              return (
                <Table.Tr key={item.id} onClick={openRecordFromRow} style={{ cursor: "pointer" }}>
                  <Table.Td>
                    <DataListRecordLink
                      component={AdminNavigationLink}
                      href={`/workshops/${item.id}`}
                      data-record-link
                      style={{ overflowWrap: "anywhere" }}
                    >
                      {title}
                    </DataListRecordLink>
                  </Table.Td>
                  <Table.Td>
                    <Text component="time" dateTime={item.start_at} size="sm">
                      {formatAdminDateTimeInZone(item.start_at, item.event_timezone)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Group gap="xs">
                      {item.translations.map((translation) => (
                        <Status
                          domain="completion"
                          status={translation.is_ready ? "complete" : "incomplete"}
                          key={translation.locale}
                          label={translation.locale.toUpperCase()}
                        />
                      ))}
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Group gap="xs">
                      <Status
                        domain="workshop"
                        status={item.effective_status}
                        label={t.workshops.status[item.effective_status] ?? item.effective_status}
                      />
                      {item.has_published_revision && (
                        <Status
                          domain="visibility"
                          status="visible"
                          label={t.workshops.publiclyVisible}
                        />
                      )}
                    </Group>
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
    <Stack gap="md" miw={0}>
      <ListToolbar
        busy={loading}
        search={{
          label: t.workshops.searchLabel,
          placeholder: t.workshops.searchPlaceholder,
          value: query,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: setQuery,
          submitLabel: t.users.search,
          onSubmit: (value) => navigate({ search: value.trim(), page: "" }),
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
              label={t.workshops.tableStatus}
              value={draftStatus}
              onChange={(value) =>
                setDraftStatus(statuses.find((status) => status === value) ?? "")
              }
              data={[
                { value: "", label: t.workshops.allStatuses },
                ...statuses.map((value) => ({ value, label: t.workshops.status[value] })),
              ]}
            />
          ),
        }}
        refresh={{ label: t.common.refreshList, onRefresh: reload }}
        primaryAction={
          <Button
            component={AdminNavigationLink}
            href="/workshops/new"
            leftSection={<IconPlus size={16} aria-hidden />}
          >
            {t.workshops.create}
          </Button>
        }
      />
      <DataListPaper>
        {Boolean(visible?.length) && table}
        <Box p={error ? "md" : undefined}>
          <ListState
            embedded
            empty={t.workshops.empty}
            noResults={search || status ? t.workshops.noMatches : undefined}
            error={error}
            hasData={items !== null}
            isEmpty={visible?.length === 0}
            loading={loading}
            loadingLabel={t.workshops.loading}
            loadingPlaceholder={table}
            onRetry={reload}
            retryLabel={t.common.retry}
          />
        </Box>
        {matched && (
          <>
            <Divider />
            <Box component="footer" px="md" py="sm">
              <Pagination
                page={currentPage}
                total={matched.length}
                pageSize={pageSize}
                onPage={(next) => navigate({ page: next > 1 ? String(next) : "" })}
                disabled={loading}
                previousLabel={t.common.previous}
                nextLabel={t.common.next}
                summary={t.common.pagination}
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
