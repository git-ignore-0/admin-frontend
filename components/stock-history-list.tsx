"use client";

import { Anchor, Badge, Box, CloseButton, Divider, Group, Stack, Table, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DataListPaper } from "@/components/data-list-paper";
import { ListState } from "@/components/list-state";
import { ListToolbar, type ListFilterOptions } from "@/components/list-toolbar";
import { DataState, Status } from "@/components/nfv-controls";
import { Pagination } from "@/components/pagination";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { formatAdminDate, formatAdminDateTime } from "@/lib/admin-date";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { stockHistoryQuery, type StockHistoryFilter } from "@/lib/stock-ledger-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";

const typeColors = {
  receipt: "gray",
  sale: "blue",
  return: "green",
  expired: "red",
  cancelled: "gray",
  damaged: "orange",
  lost: "orange",
} as const;

/** Every stock movement of a Farm or a product, newest first, 30 per page. */
export function StockHistoryList({
  filter,
  columns,
  filterPopover,
  onClearTypes,
  onPage,
  onAccessLost,
}: {
  filter: StockHistoryFilter;
  /** Product and Farm columns; a screen fixed to one of them hides it. */
  columns: { product: boolean; farm: boolean };
  filterPopover: ListFilterOptions;
  onClearTypes: () => void;
  onPage: (page: number) => void;
  onAccessLost?: (cause: unknown) => void;
}) {
  const { locale, t } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const typeLabel = filter.types?.map((type) => s.historyTypes[type]).join(", ");
  const result = useQuery({ ...stockHistoryQuery(filter) });
  const denied = isProtectedDataError(result.error);
  // A previous filter's rows would link to this filter's pages: show loading instead.
  const data = denied || result.isPlaceholderData ? undefined : result.data;
  const initialLoading = result.isFetching && !data;
  const showingError = Boolean(result.error && !result.isFetching);
  const lastPage = data
    ? Math.max(1, Math.ceil(data.meta.total / data.meta.page_size))
    : filter.page;

  useEffect(() => {
    if (denied) onAccessLost?.(result.error);
  }, [denied, onAccessLost, result.error]);
  const settled = Boolean(data);
  useEffect(() => {
    if (settled && lastPage < filter.page) onPage(lastPage);
  }, [settled, filter.page, lastPage, onPage]);

  // Lost access mid-session: say so instead of an empty screen.
  if (denied) return <DataState kind="error" title={requestErrorMessage(result.error, t)} />;
  const columnCount = 5 + Number(columns.product) + Number(columns.farm);
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={900}
      role="region"
      aria-label={s.tabHistory}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={s.tabHistory} aria-busy={result.isFetching || undefined}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">{s.historyColumns.time}</Table.Th>
            {columns.product && <Table.Th scope="col">{s.historyColumns.product}</Table.Th>}
            {columns.farm && <Table.Th scope="col">{s.historyColumns.farm}</Table.Th>}
            <Table.Th scope="col">{s.historyColumns.type}</Table.Th>
            <Table.Th scope="col">{s.historyColumns.quantity}</Table.Th>
            <Table.Th scope="col">{s.historyColumns.batch}</Table.Th>
            <Table.Th scope="col">{s.historyColumns.detail}</Table.Th>
            <Table.Th scope="col">{s.historyColumns.actor}</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows columns={columnCount} height={20} />
          ) : (
            data?.data.map((entry) => {
              const amount = formatCommerceQuantity(
                Math.abs(entry.quantity),
                entry.batch.sale_mode,
                locale,
              );
              return (
                <Table.Tr key={entry.id}>
                  <Table.Td>{formatAdminDateTime(entry.occurred_at)}</Table.Td>
                  {columns.product && (
                    <Table.Td style={{ overflowWrap: "anywhere" }}>
                      {locale === "vi" ? entry.product.name_vi : entry.product.name_en}
                    </Table.Td>
                  )}
                  {columns.farm && (
                    <Table.Td style={{ overflowWrap: "anywhere" }}>
                      {locale === "vi" ? entry.farm.name_vi : entry.farm.name_en}
                    </Table.Td>
                  )}
                  <Table.Td>
                    <Status
                      status={entry.type}
                      color={typeColors[entry.type]}
                      label={
                        entry.cause === "order_deleted"
                          ? s.returnDeleted
                          : s.historyTypes[entry.type]
                      }
                    />
                  </Table.Td>
                  <Table.Td>
                    <Text
                      span
                      fw={600}
                      inherit
                      c={entry.quantity > 0 ? "green" : undefined}
                      style={{ whiteSpace: "nowrap" }}
                    >
                      {entry.quantity > 0 ? "+" : "−"}
                      {amount}
                    </Text>
                  </Table.Td>
                  <Table.Td style={{ whiteSpace: "nowrap" }}>
                    {formatAdminDate(entry.batch.start_date)} –{" "}
                    {formatAdminDate(entry.batch.end_date)}
                  </Table.Td>
                  <Table.Td style={{ overflowWrap: "anywhere" }}>
                    {/* A deleted order cannot be opened; its code stays for the record. */}
                    {entry.order?.deleted ? (
                      s.deletedOrder.replace("{code}", entry.order.reference_code)
                    ) : entry.order ? (
                      <Anchor
                        component={AdminNavigationLink}
                        href={`/store-orders/${entry.order.id}`}
                      >
                        {entry.order.reference_code}
                      </Anchor>
                    ) : (
                      entry.reason || "—"
                    )}
                  </Table.Td>
                  <Table.Td>
                    {/* Core does not keep who received a batch; that is not the system. */}
                    {entry.actor?.name ||
                      (entry.actor || entry.type === "receipt" ? "—" : s.system)}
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
    <Stack gap="sm" miw={0}>
      <ListToolbar
        busy={result.isFetching}
        filterPopover={filterPopover}
        refresh={{
          label: s.refresh,
          onRefresh: () => result.refetch({ cancelRefetch: false }).then(() => undefined),
          loading: result.isFetching,
        }}
      />
      {typeLabel && (
        <Group gap="xs" aria-label={s.activeFilters} role="group">
          <Badge
            variant="light"
            color="gray"
            tt="none"
            rightSection={
              <CloseButton
                size="xs"
                aria-label={s.removeFilter.replace("{label}", typeLabel)}
                onClick={onClearTypes}
              />
            }
          >
            {typeLabel}
          </Badge>
        </Group>
      )}
      <DataListPaper>
        {Boolean(data?.data.length) && table}
        <Box p={showingError || (data && result.isFetching) ? "md" : undefined}>
          <ListState
            embedded
            loadingPlaceholder={table}
            loading={result.isFetching}
            loadingLabel={s.loadingHistory}
            hasData={Boolean(data)}
            isEmpty={data?.data.length === 0}
            empty={
              filter.farmId || filter.categoryId || typeLabel
                ? s.stockFilteredEmpty
                : s.historyEmpty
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
                disabled={result.isFetching}
                onPage={onPage}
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
