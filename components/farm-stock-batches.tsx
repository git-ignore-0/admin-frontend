"use client";

import {
  ActionIcon,
  Box,
  Divider,
  Group,
  Menu,
  Stack,
  Table,
  Text,
  VisuallyHidden,
} from "@mantine/core";
import { IconDots } from "@tabler/icons-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DataListPaper } from "@/components/data-list-paper";
import { ListState } from "@/components/list-state";
import { ListToolbar } from "@/components/list-toolbar";
import { DataState, Status } from "@/components/nfv-controls";
import { Pagination } from "@/components/pagination";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { formatAdminDate } from "@/lib/admin-date";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { farmListCanShowData } from "@/lib/farm-query";
import { farmsCopy } from "@/lib/farms-copy";
import { farmBatchQuery, farmSourceQuery, type FarmBatchFilter } from "@/lib/farm-supply-query";
import { formatDecimalInput } from "@/lib/numeric-input";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import type { FarmProduct, FarmStockBatch } from "@/lib/types";

type Props = {
  source: FarmProduct;
  filter: FarmBatchFilter;
  onFilterChange: (filter: FarmBatchFilter) => void;
  locked: boolean;
  reviewingBatchId?: string;
  onAccessLost?: (cause: unknown) => void;
  onEdit: (batch: FarmStockBatch) => void;
  onCancel: (batch: FarmStockBatch) => void;
  onWriteOff?: (batch: FarmStockBatch) => void;
  /** Shown only for batches Core reports as untouched. */
  onDelete?: (batch: FarmStockBatch) => void;
  /** Controls the screen places before the toolbar's filter, such as the Farm picker. */
  toolbarStart?: ReactNode;
  /** The screen's main action, placed at the end of the toolbar. */
  primaryAction?: ReactNode;
};

const numberCell = { textAlign: "right", fontVariantNumeric: "tabular-nums" } as const;

/** Toolbar row shared by the batch list and the states shown before it can load. */
export function BatchToolbar({ start, children }: { start?: ReactNode; children?: ReactNode }) {
  if (!start && !children) return null;
  return (
    <Group align="flex-start" gap="xs" wrap="nowrap">
      <Box miw={0} flex="0 1 20rem">
        {start}
      </Box>
      <Box miw={0} flex="1 1 auto">
        {children}
      </Box>
    </Group>
  );
}

export function FarmStockBatches({
  source,
  filter,
  onFilterChange,
  locked,
  reviewingBatchId,
  onAccessLost,
  onEdit,
  onCancel,
  onWriteOff,
  onDelete,
  toolbarStart,
  primaryAction,
}: Props) {
  const { locale, t } = useAdminI18n();
  const c = farmsCopy(locale);
  const s = stockLedgerCopy(locale);
  const removed = source.supply_status === "removed";
  const client = useQueryClient();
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

  // Lost access mid-session: say so instead of an empty tab.
  if (denied) return <DataState kind="error" title={requestErrorMessage(result.error, t)} />;
  // A removed supply keeps its batches for the record only.
  const actions = !removed;
  const canWrite = !locked && result.isSuccess && !result.isFetching;
  const columns = s.batchColumns;
  const quantity = (value: number, batch: FarmStockBatch) =>
    formatCommerceQuantity(value, batch.sale_mode, locale);
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={actions ? 700 : 640}
      role="region"
      aria-label={s.batchTable}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={s.batchTable} aria-busy={result.isFetching || undefined}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">{columns.period}</Table.Th>
            <Table.Th scope="col" style={numberCell}>
              {columns.received}
            </Table.Th>
            <Table.Th scope="col" style={numberCell}>
              {columns.sold}
            </Table.Th>
            <Table.Th scope="col" style={numberCell}>
              {columns.loss}
            </Table.Th>
            <Table.Th scope="col" style={numberCell}>
              {columns.remaining}
            </Table.Th>
            <Table.Th scope="col">{columns.status}</Table.Th>
            {actions && (
              <Table.Th scope="col">
                <VisuallyHidden>{columns.actions}</VisuallyHidden>
              </Table.Th>
            )}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows columns={actions ? 7 : 6} height={36} />
          ) : (
            data?.data.map((batch) => {
              const period = `${formatAdminDate(batch.start_date)} – ${formatAdminDate(batch.end_date)}`;
              const editable =
                actions &&
                !batch.is_historical &&
                (batch.status === "active" || batch.status === "upcoming");
              // Hidden until Core reports write-offs, so an older Core never gets the request.
              const canWriteOff =
                editable &&
                onWriteOff !== undefined &&
                batch.written_off_quantity !== undefined &&
                batch.remaining_quantity > 0;
              const canDelete = editable && onDelete !== undefined && batch.deletable === true;
              return (
                <Table.Tr key={batch.id}>
                  <Table.Td>
                    {period}
                    {batch.id === reviewingBatchId && (
                      <Text size="sm" c="dimmed">
                        {c.batchPendingReview}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td style={numberCell}>
                    {quantity(batch.quantity_units, batch)}
                    {batch.sale_mode === "unit" && (
                      <Text size="sm" c="dimmed">
                        {formatDecimalInput(batch.unit_size)}{" "}
                        {locale === "vi" ? batch.unit_label_vi : batch.unit_label_en}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td style={numberCell}>{quantity(batch.net_sold_quantity, batch)}</Table.Td>
                  <Table.Td style={numberCell}>
                    {batch.written_off_quantity ? (
                      quantity(batch.written_off_quantity, batch)
                    ) : (
                      <Text component="span" inherit c="dimmed">
                        —
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td style={numberCell} fw={600}>
                    {quantity(batch.remaining_quantity, batch)}
                  </Table.Td>
                  <Table.Td>
                    <Status
                      domain="farm-stock"
                      status={batch.status}
                      label={s.batchStatuses[batch.status]}
                    />
                  </Table.Td>
                  {actions && (
                    <Table.Td>
                      {editable && (
                        <Group gap="xs" wrap="nowrap" justify="flex-end">
                          <Menu position="bottom-end" returnFocus disabled={!canWrite}>
                            <Menu.Target>
                              <ActionIcon
                                variant="subtle"
                                color="gray"
                                disabled={!canWrite}
                                aria-label={s.batchMoreActions.replace("{period}", period)}
                              >
                                <IconDots size={18} aria-hidden />
                              </ActionIcon>
                            </Menu.Target>
                            <Menu.Dropdown>
                              {canWriteOff && (
                                <Menu.Item onClick={() => onWriteOff(batch)}>
                                  {s.writeOff}
                                </Menu.Item>
                              )}
                              <Menu.Item onClick={() => onEdit(batch)}>{c.editBatch}</Menu.Item>
                              <Menu.Item color="danger" onClick={() => onCancel(batch)}>
                                {c.cancelBatch}
                              </Menu.Item>
                              {canDelete && (
                                <Menu.Item color="danger" onClick={() => onDelete(batch)}>
                                  {c.deleteBatch}
                                </Menu.Item>
                              )}
                            </Menu.Dropdown>
                          </Menu>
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
      <BatchToolbar start={toolbarStart}>
        <ListToolbar
          busy={result.isFetching}
          refresh={{
            label: s.refreshBatches,
            onRefresh: () => result.refetch({ cancelRefetch: false }).then(() => undefined),
            loading: result.isFetching,
          }}
          primaryAction={primaryAction}
        />
      </BatchToolbar>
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
            empty={s.noBatchesInPeriod}
            error={showingError ? requestErrorMessage(result.error, t) : ""}
            onRetry={() => {
              // A list Core changed may fail only against an outdated source: reread both.
              void client.invalidateQueries({
                queryKey: farmSourceQuery(source.farm_id, source.product_id).queryKey,
              });
              void result.refetch({ cancelRefetch: false });
            }}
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
