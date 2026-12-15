"use client";

import {
  Anchor,
  Box,
  Divider,
  Group,
  Stack,
  Table,
  Text,
  Tooltip,
  VisuallyHidden,
} from "@mantine/core";
import { IconAlertTriangle, IconInfoCircle } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DataListPaper } from "@/components/data-list-paper";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { ListState } from "@/components/list-state";
import { DataState } from "@/components/nfv-controls";
import { ListToolbar } from "@/components/list-toolbar";
import { Pagination } from "@/components/pagination";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { SortableTh } from "@/components/sortable-th";
import { useStockFilters, type StockFarmFilter } from "@/components/stock-filters";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { formatCommerceQuantity, type CommerceSaleMode } from "@/lib/commerce-quantity";
import {
  sameUnit,
  stockLedgerQuery,
  currentUnit,
  unitKey,
  type StockFarmSummary,
  type StockHistoryType,
  type StockLedgerGroup,
  type StockLedgerNumbers,
  type StockLedgerRow,
  type StockLedgerSort,
  type StockUnit,
  type StockProductSummary,
} from "@/lib/stock-ledger-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import type { StockLedgerView } from "@/lib/stock-ledger-navigation";

type StockLedgerChange = Partial<{
  search: string;
  sort: StockLedgerSort;
  page: number;
  farmId: string | null;
  categoryId: string | null;
}>;

type Props = {
  group: StockLedgerGroup;
  farmId?: string;
  categoryId?: string;
  productId?: string;
  view: StockLedgerView;
  searchable?: boolean;
  onChange: (change: StockLedgerChange) => void;
  /** Farm picker for the filter popover; the screen chooses which Farms it offers. */
  farmFilter: StockFarmFilter;
  primaryAction?: ReactNode;
  /** History of some movement types, for one row or (without a row) for the whole table. */
  historyHref: (types: readonly StockHistoryType[], row?: StockLedgerRow) => string;
  rowHref: (row: StockLedgerRow) => string;
};

/**
 * Ledger columns in the order of the stock formula:
 * opening + received − sold + returned − expired − cancelled − damaged/lost = closing.
 */
const ledgerColumns = [
  { key: "opening", sign: "", types: [] },
  { key: "received", sign: "+", types: ["receipt"] },
  { key: "sold", sign: "−", types: ["sale"] },
  { key: "returned", sign: "+", types: ["return"] },
  { key: "expired", sign: "−", types: ["expired"], loss: true },
  { key: "cancelled", sign: "−", types: ["cancelled"], loss: true },
  { key: "damaged", sign: "−", types: ["damaged", "lost"], loss: true },
] as const satisfies readonly {
  key: string;
  sign: string;
  types: readonly StockHistoryType[];
  loss?: boolean;
}[];
type LedgerColumn = (typeof ledgerColumns)[number];

function columnValue(numbers: StockLedgerNumbers, key: LedgerColumn["key"]) {
  return key === "damaged" ? numbers.damaged + numbers.lost : numbers[key];
}

/** Same rule as Core: expired, damaged and lost units over received units. */
function wasteRate(numbers: StockLedgerNumbers) {
  return numbers.received
    ? (numbers.expired + numbers.damaged + numbers.lost) / numbers.received
    : null;
}

/** Rounded down, so a rate under the high-waste threshold never shows as reaching it. */
function percent(value: number, locale: string) {
  // The epsilon keeps binary fractions such as 0.29 × 1000 from dropping a tenth.
  const shown = Math.floor(value * 1000 + 1e-9) / 1000;
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(
    shown,
  );
}

const numberCell = { textAlign: "right", fontVariantNumeric: "tabular-nums" } as const;
const closingStyle = {
  ...numberCell,
  borderLeft: "1px solid var(--border)",
} as const;

/** Period filter and the per-product or per-Farm stock ledger. */
export function StockLedgerPanel({
  group,
  farmId,
  categoryId,
  productId,
  view,
  searchable = false,
  farmFilter,
  primaryAction,
  onChange,
  historyHref,
  rowHref,
}: Props) {
  const { locale, t } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const filterPopover = useStockFilters({ farmId, categoryId, productId, farmFilter, onChange });
  const sortFocus = useRef<string | null>(null);
  const [searchDraft, setSearchDraft] = useState(view.search);
  const result = useQuery(stockLedgerQuery({ ...view, group, farmId, categoryId, productId }));
  const denied = isProtectedDataError(result.error);
  // A previous filter's rows would link to this filter's pages: show loading instead.
  const data = denied || result.isPlaceholderData ? undefined : result.data;
  const initialLoading = result.isFetching && !data;
  const waitingForNetwork = result.isPaused && !data;
  const showingError = Boolean(result.error && !result.isFetching);
  const lastPage = data ? Math.max(1, Math.ceil(data.meta.total / data.meta.page_size)) : view.page;

  useEffect(() => setSearchDraft(view.search), [view.search]);
  const settled = Boolean(data);
  useEffect(() => {
    if (settled && lastPage < view.page) onChange({ page: lastPage });
  }, [settled, lastPage, onChange, view.page]);

  // Lost access mid-session: say so instead of an empty screen.
  if (denied) return <DataState kind="error" title={requestErrorMessage(result.error, t)} />;
  const meta = data?.meta;
  const totals = group === "farm" ? (meta?.summary as StockFarmSummary | undefined) : undefined;
  const highWasteRate = meta?.high_waste_rate ?? 0.15;
  const highWasteCount =
    group === "product" ? ((meta?.summary as StockProductSummary | undefined)?.high_waste ?? 0) : 0;
  const unitLabel = (unit: StockUnit) =>
    locale === "vi" ? unit.unit_label_vi : unit.unit_label_en;
  // Two pack sizes can share a label; then the size tells their rows and totals apart.
  // The product's current unit counts too: a page may hold only a row in an earlier size.
  const shownUnits = [
    ...(data?.data ?? []).flatMap((row) => [row.unit, currentUnit(row.product)]),
    ...(totals?.totals ?? []).map((total) => total.unit),
    currentUnit(totals?.product),
  ].filter((unit): unit is StockUnit => unit !== undefined);
  const sharedLabels = new Set(
    shownUnits
      .filter((unit, index) =>
        shownUnits.some(
          (other, at) =>
            at < index && unitLabel(other) === unitLabel(unit) && unitKey(other) !== unitKey(unit),
        ),
      )
      .map(unitLabel),
  );
  const unitName = (unit: StockUnit) =>
    sharedLabels.has(unitLabel(unit))
      ? s.unitWithSize
          .replace("{unit}", unitLabel(unit))
          .replace(
            "{size}",
            new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(
              Number(unit.unit_size),
            ),
          )
      : unitLabel(unit);
  // A product that changed its sale mode keeps rows in the unit its earlier batches used.
  const earlierUnit = (row: StockLedgerRow) => {
    const current = row.product ?? totals?.product;
    return current && !sameUnit(row.unit, current)
      ? s.earlierUnit.replace("{unit}", unitName(row.unit))
      : undefined;
  };

  function quantity(value: number, mode: CommerceSaleMode | undefined): ReactNode {
    if (value !== 0) return formatCommerceQuantity(value, mode, locale);
    return (
      <>
        <Text span c="dimmed" inherit aria-hidden>
          —
        </Text>
        <VisuallyHidden>0</VisuallyHidden>
      </>
    );
  }

  function numberCells(
    numbers: StockLedgerNumbers,
    mode: CommerceSaleMode | undefined,
    name: string,
    row?: StockLedgerRow,
  ) {
    return ledgerColumns.map((column) => {
      const value = columnValue(numbers, column.key);
      const lossShown = "loss" in column && value > 0;
      let content = quantity(value, mode);
      if (lossShown)
        content = (
          <Anchor
            component={AdminNavigationLink}
            href={historyHref(column.types, row)}
            c="red"
            inherit
            // The label replaces the link text, so it carries the amount shown.
            aria-label={s.openHistory
              .replace("{amount}", formatCommerceQuantity(value, mode, locale))
              .replace("{type}", s.columns[column.key].toLowerCase())
              .replace("{name}", name)}
          >
            {content}
          </Anchor>
        );
      return (
        <Table.Td key={column.key} style={numberCell}>
          {content}
        </Table.Td>
      );
    });
  }

  function closingCell(
    numbers: { closing: number; unclosed?: number },
    mode: CommerceSaleMode | undefined,
    bold = false,
  ) {
    const unclosed = numbers.unclosed ?? 0;
    const note = s.unclosed.replace("{quantity}", formatCommerceQuantity(unclosed, mode, locale));
    return (
      <Table.Td style={closingStyle} fw={bold ? 600 : undefined}>
        <Group gap={4} wrap="nowrap" justify="flex-end">
          {unclosed > 0 && (
            <Tooltip
              label={note}
              multiline
              w={260}
              events={{ hover: true, focus: true, touch: true }}
            >
              <Box
                component="span"
                tabIndex={0}
                role="img"
                aria-label={note}
                c="orange"
                style={{ display: "inline-flex" }}
              >
                <IconAlertTriangle size={14} aria-hidden />
              </Box>
            </Tooltip>
          )}
          <span>{formatCommerceQuantity(numbers.closing, mode, locale)}</span>
        </Group>
      </Table.Td>
    );
  }

  function rateCell(rate: number | null) {
    if (rate === null) return <Table.Td style={numberCell}>—</Table.Td>;
    const high = rate >= highWasteRate;
    return (
      <Table.Td style={numberCell}>
        <Group gap={4} wrap="nowrap" justify="flex-end" c={high ? "red" : undefined}>
          {high && <IconAlertTriangle size={14} aria-label={s.highWaste} />}
          <span>{percent(rate, locale)}</span>
        </Group>
      </Table.Td>
    );
  }

  const sortProps = {
    sort: view.sort,
    disabled: initialLoading,
    focusRef: sortFocus,
    onSort: (sort: StockLedgerSort) => onChange({ sort, page: 1 }),
  };
  const columnCount = ledgerColumns.length + 3;
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={900}
      role="region"
      aria-label={s.ledgerTable}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table aria-label={s.ledgerTable} aria-busy={result.isFetching || undefined}>
        <Table.Thead>
          <Table.Tr>
            <SortableTh {...sortProps} column="name" firstDirection="asc">
              {group === "product" ? s.columns.product : s.columns.farm}
            </SortableTh>
            {ledgerColumns.map((column) => (
              <Table.Th key={column.key} scope="col" style={numberCell}>
                <Group gap={4} wrap="nowrap" justify="flex-end">
                  <span>
                    {column.sign && <span aria-hidden>{column.sign} </span>}
                    {s.columns[column.key]}
                  </span>
                  {column.key === "received" && (
                    <Tooltip
                      label={s.receivedNote}
                      multiline
                      w={260}
                      events={{ hover: true, focus: true, touch: true }}
                    >
                      <Box
                        component="span"
                        tabIndex={0}
                        role="img"
                        aria-label={s.receivedNote}
                        style={{ display: "inline-flex" }}
                      >
                        <IconInfoCircle size={14} aria-hidden />
                      </Box>
                    </Tooltip>
                  )}
                </Group>
              </Table.Th>
            ))}
            <Table.Th scope="col" style={closingStyle}>
              <span aria-hidden>= </span>
              {s.columns.closing}
            </Table.Th>
            <SortableTh {...sortProps} column="waste" firstDirection="desc" style={numberCell}>
              {s.columns.wasteRate}
            </SortableTh>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows columns={columnCount} height={36} />
          ) : (
            data?.data.map((row) => {
              const mode = row.unit.sale_mode;
              const label = row.product ?? row.farm;
              if (!label) return null;
              const name = locale === "vi" ? label.name_vi : label.name_en;
              const earlier = earlierUnit(row);
              return (
                <Table.Tr
                  key={`${label.id}:${unitKey(row.unit)}`}
                  onClick={openRecordFromRow}
                  style={{ cursor: "pointer" }}
                >
                  <Table.Td>
                    <DataListRecordLink
                      component={AdminNavigationLink}
                      href={rowHref(row)}
                      data-record-link
                    >
                      {name}
                    </DataListRecordLink>
                    {(row.product || earlier) && (
                      <Text size="sm" c="dimmed">
                        {[row.product?.sku, earlier].filter(Boolean).join(" · ")}
                      </Text>
                    )}
                  </Table.Td>
                  {numberCells(row, mode, name, row)}
                  {closingCell(row, mode, true)}
                  {rateCell(row.waste_rate)}
                </Table.Tr>
              );
            })
          )}
        </Table.Tbody>
        {totals && !initialLoading && Boolean(data?.data.length) && (
          <Table.Tfoot>
            {totals.totals.map((total) => {
              // Units are never added together: one total per unit.
              const label =
                totals.totals.length > 1
                  ? s.totalInUnit.replace("{unit}", unitName(total.unit))
                  : s.total;
              return (
                <Table.Tr key={unitKey(total.unit)} fw={600}>
                  <Table.Th scope="row">{label}</Table.Th>
                  {numberCells(total, total.unit.sale_mode, label)}
                  {closingCell(total, total.unit.sale_mode)}
                  {rateCell(wasteRate(total))}
                </Table.Tr>
              );
            })}
          </Table.Tfoot>
        )}
      </Table>
    </Table.ScrollContainer>
  );

  return (
    <Stack gap="sm" miw={0}>
      <ListToolbar
        busy={result.isFetching}
        growSearch
        search={
          searchable
            ? {
                label: s.ledgerSearch,
                placeholder: s.ledgerSearchPlaceholder,
                value: searchDraft,
                onChange: setSearchDraft,
                onSubmit: (value) => onChange({ search: value, page: 1 }),
                submitLabel: s.ledgerSearchSubmit,
                clearLabel: s.ledgerSearchClear,
                onClear: () => {
                  setSearchDraft("");
                  onChange({ search: "", page: 1 });
                },
              }
            : undefined
        }
        filterPopover={filterPopover}
        refresh={{
          label: s.refresh,
          onRefresh: () => result.refetch({ cancelRefetch: false }).then(() => undefined),
          loading: result.isFetching,
        }}
        primaryAction={primaryAction}
      />
      {highWasteCount > 0 && (
        <Group gap={4} c="red" wrap="nowrap">
          <IconAlertTriangle size={16} aria-hidden />
          <Text size="sm" inherit>
            {s.highWasteCount
              .replace("{count}", String(highWasteCount))
              .replace("{rate}", percent(highWasteRate, locale))}
          </Text>
        </Group>
      )}
      <DataListPaper>
        {/* Keep the same scroll container while sorting the rightmost column. */}
        {(initialLoading || Boolean(data?.data.length)) && table}
        {waitingForNetwork ? (
          <Text role="status" p="md" size="sm">
            {t.users.offline}
          </Text>
        ) : initialLoading ? (
          <VisuallyHidden role="status">{s.loadingLedger}</VisuallyHidden>
        ) : (
          <Box p={showingError || (data && result.isFetching) ? "md" : undefined}>
            <ListState
              embedded
              loading={result.isFetching}
              loadingLabel={s.loadingLedger}
              hasData={Boolean(data)}
              isEmpty={data?.data.length === 0}
              empty={categoryId || farmId || view.search ? s.stockFilteredEmpty : s.ledgerEmpty}
              error={showingError ? requestErrorMessage(result.error, t) : ""}
              onRetry={() => void result.refetch({ cancelRefetch: false })}
              retryLabel={t.common.retry}
            />
          </Box>
        )}
        {data && (
          <>
            <Divider />
            <Box component="footer" px="md" py="sm">
              <Pagination
                page={view.page}
                pageSize={data.meta.page_size}
                total={data.meta.total}
                disabled={result.isFetching}
                onPage={(page) => onChange({ page })}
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
