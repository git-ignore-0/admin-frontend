"use client";

import { Status } from "@/components/nfv-controls";

import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Divider,
  Group,
  Image,
  Stack,
  Table,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconArrowDown, IconArrowUp, IconGripVertical, IconPlus } from "@tabler/icons-react";

import NextImage from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { DragEvent, useCallback, useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { adminListHref, readAdminListPage } from "@/lib/admin-list-navigation";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { requirePaginatedList } from "@/lib/api-response";
import { ListState } from "@/components/list-state";
import { ListToolbar } from "@/components/list-toolbar";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { DataListPaper } from "@/components/data-list-paper";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { Pagination } from "@/components/pagination";
import { apiEnvelope } from "@/lib/client-api";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { mediaUrlForWidth } from "@/lib/media";
import { requireReward } from "@/lib/rewards";
import type { PaginationMeta, Reward } from "@/lib/types";
import { usePaginatedList } from "@/lib/use-paginated-list";

export function RewardList() {
  const { locale, t } = useAdminI18n();
  const router = useRouter();
  const params = useSearchParams();
  const page = readAdminListPage(params);
  function navigatePage(nextPage: number) {
    router.push(adminListHref("/rewards", params, { page: nextPage > 1 ? String(nextPage) : "" }), {
      scroll: false,
    });
  }
  const [reorderError, setReorderError] = useState("");
  const [reordering, setReordering] = useState(false);
  const [draggedId, setDraggedId] = useState("");
  const fetchPage = useCallback(
    (page: number, signal: AbortSignal) =>
      apiEnvelope<Reward[], PaginationMeta>(`admin/rewards?page=${page}`, { signal }),
    [],
  );
  const getErrorMessage = useCallback((caught: unknown) => requestErrorMessage(caught, t), [t]);
  const { error, items, loading, meta, reload, replaceData, retire, setPage } = usePaginatedList({
    fetchPage,
    validateRecord: requireReward,
    getErrorMessage,
    controlledPage: page,
    onPage: (next) => navigatePage(next),
  });
  const busy = loading || reordering;
  useEffect(() => {
    if (loading || !meta) return;
    const lastPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
    if (page <= lastPage) return;
    router.replace(
      adminListHref("/rewards", params, { page: lastPage > 1 ? String(lastPage) : "" }),
      { scroll: false },
    );
  }, [loading, meta, page, params, router]);

  async function moveReward(sourceId: string, targetId?: string) {
    if (!items || !targetId || busy || sourceId === targetId) return;
    const sourceIndex = items.findIndex((item) => item.id === sourceId);
    const targetIndex = items.findIndex((item) => item.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;

    const previous = items;
    const ordered = [...items];
    const [moved] = ordered.splice(sourceIndex, 1);
    ordered.splice(targetIndex, 0, moved);
    replaceData(ordered);
    setReorderError("");
    setReordering(true);
    try {
      const payload = await apiEnvelope<Reward[], PaginationMeta>("admin/rewards/reorder", {
        method: "POST",
        body: JSON.stringify({ page, reward_ids: ordered.map((item) => item.id) }),
      });
      const { data, meta } = requirePaginatedList(payload, requireReward, page);
      replaceData(data, meta);
    } catch (caught) {
      if (isProtectedDataError(caught)) {
        retire(caught);
        return;
      }
      replaceData(previous);
      setReorderError(
        caught instanceof Error && caught.message === "reward_reorder_conflict"
          ? t.rewards.reorderConflict
          : requestErrorMessage(caught, t),
      );
    } finally {
      setDraggedId("");
      setReordering(false);
    }
  }

  function startDragging(event: DragEvent<HTMLButtonElement>, rewardId: string) {
    if (busy) {
      event.preventDefault();
      return;
    }
    setDraggedId(rewardId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", rewardId);
  }

  function changePage(nextPage: number) {
    if (busy) return;
    setDraggedId("");
    setReorderError("");
    setPage(nextPage);
  }

  function retry() {
    setReorderError("");
    reload();
  }

  const initialLoading = loading && items === null;
  const columns = [t.rewards.order, t.rewards.reward, t.rewards.pointCost, t.rewards.statusLabel];
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={680}
      role="region"
      aria-label={t.common.rewards}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={t.common.rewards} aria-busy={busy || undefined} withRowBorders>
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
            items?.map((reward, index) => {
              const translation =
                reward.translations.find((item) => item.locale === locale) ??
                reward.translations[0];
              const name = translation?.name || t.rewards.untitled;
              return (
                <Table.Tr
                  key={reward.id}
                  onClick={openRecordFromRow}
                  bg={draggedId === reward.id ? "var(--primary-soft)" : undefined}
                  style={{ cursor: "pointer", opacity: draggedId === reward.id ? 0.62 : undefined }}
                  onDragOver={(event) => {
                    if (!busy && draggedId && draggedId !== reward.id) {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const sourceId = draggedId || event.dataTransfer.getData("text/plain");
                    void moveReward(sourceId, reward.id);
                  }}
                >
                  <Table.Td>
                    <Group gap={4} wrap="nowrap">
                      <Tooltip label={t.rewards.drag.replace("{name}", name)}>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          aria-label={t.rewards.drag.replace("{name}", name)}
                          disabled={busy}
                          draggable={!busy}
                          style={{ cursor: busy ? "not-allowed" : "grab" }}
                          onDragEnd={() => setDraggedId("")}
                          onDragStart={(event) => startDragging(event, reward.id)}
                          type="button"
                        >
                          <IconGripVertical size={16} aria-hidden />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label={t.rewards.moveUp.replace("{name}", name)}>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          aria-label={t.rewards.moveUp.replace("{name}", name)}
                          disabled={busy || index === 0}
                          onClick={() => void moveReward(reward.id, items?.[index - 1]?.id)}
                          type="button"
                        >
                          <IconArrowUp size={16} aria-hidden />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label={t.rewards.moveDown.replace("{name}", name)}>
                        <ActionIcon
                          variant="subtle"
                          color="gray"
                          aria-label={t.rewards.moveDown.replace("{name}", name)}
                          disabled={busy || index === (items?.length ?? 0) - 1}
                          onClick={() => void moveReward(reward.id, items?.[index + 1]?.id)}
                          type="button"
                        >
                          <IconArrowDown size={16} aria-hidden />
                        </ActionIcon>
                      </Tooltip>
                    </Group>
                  </Table.Td>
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
                          href={`/rewards/${reward.id}`}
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
    <Stack gap="md" miw={0} aria-busy={busy}>
      <ListToolbar
        busy={busy}
        refresh={{ label: t.common.refreshList, onRefresh: retry }}
        primaryAction={
          <Button
            component={AdminNavigationLink}
            href="/rewards/new"
            leftSection={<IconPlus size={16} aria-hidden />}
          >
            {t.rewards.create}
          </Button>
        }
      />
      {reordering && (
        <Text size="sm" c="dimmed" role="status" aria-live="polite">
          {t.rewards.reordering}
        </Text>
      )}
      {reorderError && (
        <Alert color="danger" role="alert">
          {reorderError}
        </Alert>
      )}
      <DataListPaper>
        {Boolean(items?.length) && table}
        <Box p={error && !loading ? "md" : undefined}>
          <ListState
            embedded
            empty={t.rewards.empty}
            error={error}
            hasData={items !== null}
            isEmpty={items?.length === 0}
            loading={loading}
            loadingLabel={t.rewards.loading}
            loadingPlaceholder={table}
            onRetry={retry}
            retryLabel={t.common.retry}
          />
        </Box>
        {meta && (
          <>
            <Divider />
            <Box component="footer" px="md" py="sm">
              <Pagination
                disabled={busy}
                nextLabel={t.common.next}
                onPage={changePage}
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
