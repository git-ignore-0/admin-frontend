"use client";

import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { Box, Button, Divider, Group, Select, Stack, Table, Text, Title } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DataListPaper } from "@/components/data-list-paper";
import { ListState } from "@/components/list-state";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { Status } from "@/components/nfv-controls";
import { Pagination } from "@/components/pagination";
import { formatAdminDate } from "@/lib/admin-date";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { farmListCanShowData } from "@/lib/farm-query";
import { farmsCopy } from "@/lib/farms-copy";
import { farmBatchQuery, type FarmBatchFilter } from "@/lib/farm-supply-query";
import { formatDecimalInput } from "@/lib/numeric-input";
import type { FarmBatchScope, FarmProduct, FarmStockBatch, StockBatchStatus } from "@/lib/types";

type Props = {
  source: FarmProduct;
  filter: FarmBatchFilter;
  onFilterChange: (filter: FarmBatchFilter) => void;
  locked: boolean;
  reviewingBatchId?: string;
  onAccessLost?: (cause: unknown) => void;
  onEdit: (batch: FarmStockBatch) => void;
  onCancel: (batch: FarmStockBatch) => void;
};

export function FarmStockBatches({
  source,
  filter,
  onFilterChange,
  locked,
  reviewingBatchId,
  onAccessLost,
  onEdit,
  onCancel,
}: Props) {
  const { locale, t } = useAdminI18n();
  const c = farmsCopy(locale);
  const removed = source.supply_status === "removed";
  const result = useQuery(farmBatchQuery(source, filter));
  const denied = isProtectedDataError(result.error);
  const data = farmListCanShowData(result.error) ? result.data : undefined;
  const initialLoading = result.isFetching && !data;
  const showingError = Boolean(result.error && !result.isFetching);
  const lastPage = data
    ? Math.max(1, Math.ceil(data.meta.total / data.meta.page_size))
    : filter.page;

  useEffect(() => {
    if (denied) onAccessLost?.(result.error);
  }, [denied, onAccessLost, result.error]);
  useEffect(() => {
    if (lastPage < filter.page) onFilterChange({ ...filter, page: lastPage });
  }, [filter, lastPage, onFilterChange]);

  if (denied) return null;
  const statuses: Record<StockBatchStatus, string> = {
    upcoming: c.batchStatusUpcoming,
    active: c.batchStatusActive,
    expired: c.batchStatusExpired,
    cancelled: c.batchStatusCancelled,
  };
  const actions = !removed && filter.scope !== "history";
  const canWrite = !locked && result.isSuccess && !result.isFetching;
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={actions ? 600 : 490}
      role="region"
      aria-label={c.stockBatches}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={c.stockBatches} aria-busy={result.isFetching || undefined}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">{c.batchPeriod}</Table.Th>
            <Table.Th scope="col">{c.batchInitial}</Table.Th>
            <Table.Th scope="col">{c.batchBalance}</Table.Th>
            <Table.Th scope="col">{c.status}</Table.Th>
            {actions && <Table.Th scope="col">{c.moreActions}</Table.Th>}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows columns={actions ? 5 : 4} height={actions ? 36 : 26} />
          ) : (
            data?.data.map((batch) => {
              const editable =
                actions &&
                !batch.is_historical &&
                (batch.status === "active" || batch.status === "upcoming");
              return (
                <Table.Tr key={batch.id}>
                  <Table.Td>
                    {formatAdminDate(batch.start_date)} – {formatAdminDate(batch.end_date)}
                    {batch.id === reviewingBatchId && (
                      <Text size="xs" c="dimmed">
                        {c.batchPendingReview}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    {formatCommerceQuantity(batch.quantity_units, batch.sale_mode, locale)}
                    {batch.sale_mode === "unit" && (
                      <Text size="xs" c="dimmed">
                        {formatDecimalInput(batch.unit_size)}{" "}
                        {locale === "vi" ? batch.unit_label_vi : batch.unit_label_en}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    {formatCommerceQuantity(batch.remaining_quantity, batch.sale_mode, locale)}
                    {batch.net_sold_quantity > 0 && (
                      <Text size="xs" c="dimmed">
                        {c.batchSold.replace(
                          "{count}",
                          formatCommerceQuantity(batch.net_sold_quantity, batch.sale_mode, locale),
                        )}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <Status
                      domain="farm-stock"
                      status={batch.is_historical ? "inactive" : batch.status}
                      label={batch.is_historical ? c.batchHistoryStatus : statuses[batch.status]}
                    />
                    {batch.is_historical && (
                      <Text size="xs" c="dimmed">
                        {c.batchDateStatus.replace("{status}", statuses[batch.status])}
                      </Text>
                    )}
                  </Table.Td>
                  {actions && (
                    <Table.Td>
                      {editable && (
                        <Group gap={4} wrap="wrap">
                          <Button
                            variant="subtle"
                            disabled={!canWrite}
                            aria-label={c.editBatch}
                            onClick={canWrite ? () => onEdit(batch) : undefined}
                          >
                            {c.editBatchShort}
                          </Button>
                          <Button
                            color="red"
                            variant="subtle"
                            disabled={!canWrite}
                            aria-label={c.cancelBatch}
                            onClick={canWrite ? () => onCancel(batch) : undefined}
                          >
                            {c.cancelBatchShort}
                          </Button>
                        </Group>
                      )}
                    </Table.Td>
                  )}
                </Table.Tr>
              );
            })
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );

  return (
    <Stack gap="sm" miw={0}>
      <Group justify="space-between" gap="sm" align="end">
        <Stack gap={4}>
          <Title order={3} size="h4">
            {c.stockBatches}
          </Title>
          <Text size="xs" c="dimmed">
            {c.batchSellingUnits}
          </Text>
        </Stack>
        <Group gap="sm" align="end">
          {!removed && (
            <Select
              label={c.batchScope}
              role="combobox"
              value={filter.scope}
              allowDeselect={false}
              data={[
                { value: "current", label: c.currentBatches },
                { value: "history", label: c.historicalBatches },
                { value: "all", label: c.allBatches },
              ]}
              onChange={(value) => {
                if (value) onFilterChange({ ...filter, scope: value as FarmBatchScope, page: 1 });
              }}
            />
          )}
          <Select
            label={c.batchStatus}
            role="combobox"
            value={filter.status ?? ""}
            allowDeselect={false}
            data={[
              { value: "", label: c.batchStatusAll },
              ...Object.entries(statuses).map(([value, label]) => ({ value, label })),
            ]}
            onChange={(value) =>
              onFilterChange({
                ...filter,
                status: (value || undefined) as StockBatchStatus | undefined,
                page: 1,
              })
            }
          />
        </Group>
      </Group>
      <DataListPaper>
        {Boolean(data?.data.length) && table}
        <Box p={showingError || (data && result.isFetching) ? "md" : undefined}>
          <ListState
            embedded
            loadingPlaceholder={table}
            loading={result.isFetching || lastPage < filter.page}
            loadingLabel={c.loadingSupply}
            hasData={Boolean(data)}
            isEmpty={data?.data.length === 0}
            empty={
              filter.scope === "history"
                ? c.noHistoricalBatches
                : filter.scope === "current"
                  ? c.noCurrentBatches
                  : c.batchEmpty
            }
            error={showingError ? requestErrorMessage(result.error, t) : ""}
            onRetry={() => void result.refetch({ cancelRefetch: false })}
            retryLabel={t.common.retry}
          />
        </Box>
        {data && (
          <>
            <Divider />
            <Box component="footer" px="md" py="sm">
              <Pagination
                page={filter.page}
                pageSize={data.meta.page_size}
                total={data.meta.total}
                disabled={result.isFetching || lastPage < filter.page}
                onPage={(page) => onFilterChange({ ...filter, page })}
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
