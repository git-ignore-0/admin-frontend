"use client";
import { Box, Button, Divider, Stack, Table } from "@mantine/core";
import { FormSelect, Status } from "@/components/nfv-controls";

import { IconPlus } from "@tabler/icons-react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { useCallback, useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { adminListHref } from "@/lib/admin-list-navigation";
import { DataListPaper } from "@/components/data-list-paper";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { ListState } from "@/components/list-state";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { ListToolbar, listFilterSelectProps } from "@/components/list-toolbar";
import { ListResultSummary } from "@/components/pagination";
import { listStoreCategories } from "@/lib/commerce-api";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { categoryName, categoryTreeRows } from "@/lib/store-categories";
import type { StoreCategory } from "@/lib/types";

export function StoreCategoryList() {
  const { locale, t } = useAdminI18n();
  const copy = t.storeCatalog;
  const router = useRouter();
  const params = useSearchParams();
  const search = params.get("search")?.trim() ?? "";
  const active = ["true", "false"].includes(params.get("is_active") ?? "")
    ? params.get("is_active")!
    : "";
  const [query, setQuery] = useState(search);
  const [draftActive, setDraftActive] = useState(active);
  useEffect(() => setQuery(search), [search]);
  function navigate(patch: Record<string, string>) {
    router.push(adminListHref("/store-catalog/categories", params, patch), { scroll: false });
  }
  const [snapshot, setSnapshot] = useState<{ key: string; rows: StoreCategory[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((value) => value + 1), []);
  const key = JSON.stringify([search, active]);
  const items = snapshot?.key === key ? snapshot.rows : null;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError("");
    listStoreCategories({ search, ...(active ? { is_active: active === "true" } : {}) }, signal)
      .then((result) => {
        if (!signal.aborted) setSnapshot({ key, rows: result });
      })
      .catch((caught) => {
        if (signal.aborted) return;
        if (isProtectedDataError(caught)) setSnapshot(null);
        setError(requestErrorMessage(caught, t));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [search, active, key, reloadKey, t]);

  function submit(input: string) {
    const value = input.trim();
    if (value === search) reload();
    else navigate({ search: value });
  }

  function clearFilters() {
    setQuery("");
    setDraftActive("");
    navigate({ search: "", is_active: "" });
  }

  const initialLoading = loading && items === null;
  const rows = categoryTreeRows(items ?? []);
  const filtered = Boolean(search || active);
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={480}
      role="region"
      aria-label={copy.categories}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={copy.categories} styles={{ td: { overflowWrap: "anywhere" } }}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">{copy.categoryName}</Table.Th>
            <Table.Th scope="col">{copy.levelHeading}</Table.Th>
            <Table.Th scope="col">{copy.order}</Table.Th>
            <Table.Th scope="col">{copy.status}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows columns={4} height={30} />
          ) : (
            rows.map(({ category, depth }) => (
              <Table.Tr key={category.id} onClick={openRecordFromRow} style={{ cursor: "pointer" }}>
                <Table.Td>
                  <Stack gap={4} ms={`${Math.min(depth - 1, 2) * 1.25}rem`}>
                    <DataListRecordLink
                      component={AdminNavigationLink}
                      href={`/store-catalog/categories/${category.id}`}
                      data-record-link
                    >
                      {categoryName(category, locale)}
                    </DataListRecordLink>
                  </Stack>
                </Table.Td>
                <Table.Td>{copy.level.replace("{level}", String(depth))}</Table.Td>
                <Table.Td>{category.sort_order}</Table.Td>
                <Table.Td>
                  <Status
                    domain="availability"
                    status={category.is_active ? "active" : "inactive"}
                    label={category.is_active ? copy.active : copy.inactive}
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
    <Stack component="section" aria-busy={loading} gap="md" miw={0}>
      <ListToolbar
        busy={loading}
        refresh={{
          label: t.common.refreshList,
          onRefresh: reload,
          loading: loading && items !== null,
          disabled: initialLoading,
        }}
        search={{
          label: copy.search,
          placeholder: copy.searchCategory,
          value: query,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: setQuery,
          onSubmit: submit,
          clearLabel: t.common.clearFilters,
          onClear: () => {
            setQuery("");
            navigate({ search: "" });
          },
        }}
        primaryAction={
          <Button
            component={AdminNavigationLink}
            href="/store-catalog/categories/new"
            leftSection={<IconPlus size={16} aria-hidden />}
          >
            {copy.addCategory}
          </Button>
        }
        filterPopover={{
          label: t.users.filter,
          activeCount: active ? 1 : 0,
          clearLabel: t.common.clearFilters,
          clearDisabled: !active && !draftActive,
          onOpen: () => setDraftActive(active),
          onDismiss: () => setDraftActive(active),
          onClear: () => {
            setDraftActive("");
            navigate({ is_active: "" });
          },
          apply: {
            label: t.users.applyFilters,
            disabled: draftActive === active,
            onApply: () => navigate({ is_active: draftActive }),
          },
          children: (
            <FormSelect
              label={copy.status}
              disabled={loading}
              {...listFilterSelectProps}
              value={draftActive}
              onChange={(selection) => setDraftActive(selection ?? "")}
              data={[
                { value: "", label: copy.all },
                { value: "true", label: copy.active },
                { value: "false", label: copy.inactive },
              ]}
            />
          ),
        }}
      />
      <DataListPaper>
        {rows.length > 0 && table}
        <Box p={error && !loading ? "md" : undefined}>
          <ListState
            embedded
            loadingPlaceholder={table}
            empty={copy.noCategories}
            noResults={filtered ? copy.noMatchingCategories : undefined}
            action={
              filtered && items?.length === 0 ? (
                <Button variant="default" onClick={clearFilters}>
                  {t.common.clearFilters}
                </Button>
              ) : undefined
            }
            error={loading ? "" : error}
            hasData={items !== null}
            isEmpty={items?.length === 0}
            loading={initialLoading}
            loadingLabel={copy.loading}
            onRetry={reload}
            retryLabel={t.common.retry}
          />
        </Box>
        {items && (
          <>
            <Divider />
            <Box component="footer" px="md" py="sm">
              <ListResultSummary
                count={items.length}
                label={t.common.resultCount}
                singularLabel={t.common.resultCountSingular}
              />
            </Box>
          </>
        )}
      </DataListPaper>
    </Stack>
  );
}
