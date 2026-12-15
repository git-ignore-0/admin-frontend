"use client";

import { Status } from "@/components/nfv-controls";

import { Box, Button, Divider, Group, Image, Select, Stack, Table, Text } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";

import NextImage from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { adminListHref } from "@/lib/admin-list-navigation";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { ListState } from "@/components/list-state";
import { ListToolbar, listFilterSelectProps } from "@/components/list-toolbar";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { DataListPaper } from "@/components/data-list-paper";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { Pagination } from "@/components/pagination";
import { requestErrorMessage } from "@/lib/client-error";
import { mediaUrlForWidth } from "@/lib/media";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { listAllAdminRewards } from "@/lib/admin-rewards-api";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";
import { readRewardListContext, rewardHref } from "@/lib/reward-navigation";

export function RewardList() {
  const { locale, t } = useAdminI18n();
  const router = useRouter();
  const params = useSearchParams();
  const { page, search, active } = readRewardListContext(params);
  const [query, setQuery] = useState(search);
  const filters = useListFilterDraft({ active });
  const scope = useAdminRecordScope("reward-list");
  const [collection, setCollection] = useState<Awaited<
    ReturnType<typeof listAllAdminRewards>
  > | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const reload = () => setAttempt((current) => current + 1);
  const error = loadError ? requestErrorMessage(loadError, t) : "";

  useEffect(() => setQuery(search), [search]);
  useEffect(() => {
    const { signal, current } = scope.beginRead();
    setLoading(true);
    setCollection(null);
    setLoadError(null);
    listAllAdminRewards(signal)
      .then((result) => {
        if (current()) setCollection(result);
      })
      .catch((caught) => {
        if (current()) setLoadError(() => caught);
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
  }, [attempt, scope]);

  function navigate(patch: Record<string, string>) {
    router.push(adminListHref("/rewards", params, patch), { scroll: false });
  }
  const needle = search.normalize("NFC").toLocaleLowerCase(locale);
  const matched = collection?.items.filter(
    (reward) =>
      (!active || reward.is_active === (active === "true")) &&
      (!needle ||
        reward.translations.some((translation) =>
          translation.name.normalize("NFC").toLocaleLowerCase(locale).includes(needle),
        )),
  );
  const pageSize = collection?.pageSize ?? 30;
  const lastPage = Math.max(1, Math.ceil((matched?.length ?? 0) / pageSize));
  const currentPage = Math.min(page, lastPage);
  const items = matched?.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  useEffect(() => {
    if (loading || collection === null || page <= lastPage) return;
    router.replace(
      adminListHref("/rewards", params, { page: lastPage > 1 ? String(lastPage) : "" }),
      { scroll: false },
    );
  }, [loading, collection, lastPage, page, params, router]);

  const initialLoading = loading && collection === null;
  const columns = [t.rewards.reward, t.rewards.pointCost, t.rewards.statusLabel];
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={560}
      role="region"
      aria-label={t.common.rewards}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={t.common.rewards} aria-busy={loading || undefined} withRowBorders>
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
            items?.map((reward) => {
              const translation =
                reward.translations.find((item) => item.locale === locale) ??
                reward.translations[0];
              const name = translation?.name || t.rewards.untitled;
              return (
                <Table.Tr key={reward.id} onClick={openRecordFromRow} style={{ cursor: "pointer" }}>
                  <Table.Td>
                    <Group gap="sm" wrap="nowrap" miw={0}>
                      <Image
                        component={NextImage}
                        alt=""
                        h={48}
                        w={64}
                        radius="sm"
                        height={48}
                        width={64}
                        src={mediaUrlForWidth(reward.image, 144)}
                        unoptimized
                      />
                      <Stack gap={4} miw={0} style={{ overflowWrap: "anywhere" }}>
                        <DataListRecordLink
                          component={AdminNavigationLink}
                          data-record-link
                          aria-label={`${t.rewards.edit}: ${name}`}
                          href={rewardHref(params, reward.id)}
                        >
                          {name}
                        </DataListRecordLink>
                        {translation?.short_description && (
                          <Text size="sm" c="dimmed">
                            {translation.short_description}
                          </Text>
                        )}
                      </Stack>
                    </Group>
                  </Table.Td>
                  <Table.Td>{reward.point_cost}</Table.Td>
                  <Table.Td>
                    <Status
                      domain="availability"
                      status={reward.is_active ? "active" : "inactive"}
                      label={reward.is_active ? t.rewards.active : t.rewards.inactive}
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
    <Stack gap="md" miw={0} aria-busy={loading}>
      <ListToolbar
        busy={loading}
        search={{
          label: t.rewards.searchLabel,
          placeholder: t.rewards.searchPlaceholder,
          value: query,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: setQuery,
          onSubmit: (value) => navigate({ search: value.trim(), page: "" }),
          submitLabel: t.users.search,
          clearLabel: t.common.clearSearch,
          onClear: () => {
            setQuery("");
            navigate({ search: "", page: "" });
          },
        }}
        filterPopover={{
          label: t.users.filter,
          activeCount: Number(Boolean(active)),
          onOpen: filters.reset,
          onDismiss: filters.reset,
          clearLabel: t.common.clearFilters,
          clearDisabled: !active && !filters.draft.active,
          onClear: () => {
            filters.setDraft({ active: "" });
            if (active) navigate({ is_active: "", page: "" });
          },
          apply: {
            label: t.users.applyFilters,
            disabled: !filters.changed,
            onApply: () => navigate({ is_active: filters.draft.active, page: "" }),
          },
          children: (
            <Select
              {...listFilterSelectProps}
              label={t.rewards.statusLabel}
              role="combobox"
              placeholder={t.rewards.allStatuses}
              value={filters.draft.active || null}
              disabled={loading}
              clearable
              clearButtonProps={{
                "aria-hidden": false,
                tabIndex: 0,
                "aria-label": `${t.common.clearFilters}: ${t.rewards.statusLabel}`,
              }}
              onChange={(value) =>
                filters.setDraft({ active: value === "true" || value === "false" ? value : "" })
              }
              data={[
                { value: "true", label: t.rewards.active },
                { value: "false", label: t.rewards.inactive },
              ]}
            />
          ),
        }}
        refresh={{ label: t.common.refreshList, onRefresh: reload }}
        primaryAction={
          <Button
            component={AdminNavigationLink}
            href={rewardHref(params, "new")}
            leftSection={<IconPlus size={16} aria-hidden />}
          >
            {t.rewards.create}
          </Button>
        }
      />
      <DataListPaper>
        {Boolean(items?.length) && table}
        <Box p={error && !loading ? "md" : undefined}>
          <ListState
            embedded
            empty={t.rewards.empty}
            noResults={search || active ? t.rewards.noMatches : undefined}
            error={error}
            hasData={collection !== null}
            isEmpty={items?.length === 0}
            loading={loading}
            loadingLabel={t.rewards.loading}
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
                disabled={loading}
                nextLabel={t.common.next}
                onPage={(next) => navigate({ page: next > 1 ? String(next) : "" })}
                page={currentPage}
                pageSize={pageSize}
                previousLabel={t.common.previous}
                summary={t.common.pagination}
                total={matched.length}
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
