"use client";

import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { commerceWeightCopy } from "@/lib/commerce-weight-copy";
import {
  ActionIcon,
  Box,
  Button,
  Collapse,
  Divider,
  Flex,
  Grid,
  Group,
  Paper,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { IconChevronDown, IconChevronUp, IconX } from "@tabler/icons-react";
import { useEffect, useId, useState, type ReactNode } from "react";

import { DataListPaper } from "@/components/data-list-paper";
import { ListState } from "@/components/list-state";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import {
  FarmSupplyPeriodFields,
  FarmSupplyQuantityInput,
  farmSupplyFieldCopy,
  useFarmSupplyQuantities,
  type FarmSupplyErrors,
} from "@/components/farm-supply-fields";
import { ListToolbar, type ListFilterOptions } from "@/components/list-toolbar";
import { Pagination } from "@/components/pagination";
import { RecordDetailField } from "@/components/record-detail-fields";
import { adminDictionaries, type AdminLocale } from "@/lib/admin-i18n";
import {
  FARM_SUPPLY_LIMIT,
  farmSupplyProductName,
  farmSupplyProductUnit,
  type FarmSupplyDraft,
  type FarmSupplyInput,
  type FarmSupplyProduct,
} from "@/lib/farm-supply-form";
import { farmsCopy } from "@/lib/farms-copy";
import { useElementWidth } from "@/lib/use-element-width";
import { formatDecimalInput } from "@/lib/numeric-input";

import styles from "./farm-bulk-supply-form.module.css";

const labels = {
  en: {
    summary: "Supply summary",
    search: "Search products",
    empty: "This farm has no products eligible for additional supply.",
    noResults: "No eligible products match your search.",
    available: "Remaining",
    saleUnit: "Sale unit",
    remove: "Remove {name}",
    count: "{count} products",
    singular: "{count} product",
    total: "Total",
    view: "View details",
    hide: "Hide details",
    review: "Check the products highlighted in the summary.",
    limitExceeded: "Remove products from the summary to keep at most {max}.",
    submit: "Submit",
    refresh: "Refresh products",
  },
  vi: {
    summary: "Tổng hợp nguồn cung",
    search: "Tìm sản phẩm",
    empty: "Trang trại chưa có sản phẩm đủ điều kiện bổ sung nguồn cung.",
    noResults: "Không tìm thấy sản phẩm đủ điều kiện khớp với tìm kiếm.",
    available: "Còn lại",
    saleUnit: "Đơn vị bán",
    remove: "Bỏ {name}",
    count: "{count} sản phẩm",
    singular: "{count} sản phẩm",
    total: "Tổng",
    view: "Xem chi tiết",
    hide: "Thu gọn chi tiết",
    review: "Kiểm tra các sản phẩm có lỗi trong phần tổng hợp.",
    limitExceeded: "Bỏ bớt sản phẩm trong phần tổng hợp để còn tối đa {max}.",
    submit: "Xác nhận",
    refresh: "Làm mới danh sách sản phẩm",
  },
};

type Props<P extends FarmSupplyProduct> = {
  locale: AdminLocale;
  draft: FarmSupplyDraft<P>;
  onDraftChange: (draft: FarmSupplyDraft<P>) => void;
  products: P[] | undefined;
  remaining?: (product: P) => number;
  showSaleUnitColumn?: boolean;
  submitLabel?: string;
  quantityLabel?: string;
  quantityMax?: number;
  emptyLabel?: string;
  noResultsLabel?: string;
  loading?: boolean;
  refreshing?: boolean;
  error?: string;
  onRetry?: () => void;
  search: string;
  onSearch: (value: string) => void;
  /** Extra filters, such as category, beside the search. */
  filterPopover?: ListFilterOptions;
  pagination?: { page: number; pageSize: number; total: number; onChange: (page: number) => void };
  locked?: boolean;
  cancelDisabled?: boolean;
  submitDisabled?: boolean;
  submitting?: boolean;
  errors?: FarmSupplyErrors;
  review?: ReactNode;
  onSubmit: (input: FarmSupplyInput<P>) => void;
  onCancel?: () => void;
};

export function FarmSupplyForm<P extends FarmSupplyProduct>({
  locale,
  draft,
  onDraftChange,
  products,
  remaining,
  showSaleUnitColumn = false,
  submitLabel,
  quantityLabel,
  quantityMax,
  emptyLabel,
  noResultsLabel,
  loading = false,
  refreshing = false,
  error = "",
  onRetry,
  search,
  onSearch,
  filterPopover,
  pagination,
  locked = false,
  cancelDisabled = false,
  submitDisabled = false,
  submitting = false,
  errors,
  review,
  onSubmit,
  onCancel,
}: Props<P>) {
  const id = useId();
  const datesId = `${id}-dates`;
  const summaryHeadingId = `${id}-summary-heading`;
  const summaryId = `${id}-summary`;
  const formId = `${id}-supply`;
  const [searchText, setSearchText] = useState(search);
  const [summaryOpen, setSummaryOpen] = useState(false);
  // Read before paint: the form mounts again for each Farm and must not flash its narrow layout.
  const { ref: layoutRef, width: contentWidth } = useElementWidth();
  const desktop = contentWidth >= 880;
  const showRemaining = Boolean(remaining);
  const c = { ...labels[locale], ...farmSupplyFieldCopy[locale] };
  const f = farmsCopy(locale);
  const t = adminDictionaries[locale];
  const number = new Intl.NumberFormat(locale);
  const quantityTitle = quantityLabel ?? c.quantity;
  const fieldsLocked = locked || submitting;
  const quantities = useFarmSupplyQuantities({
    locale,
    draft,
    onDraftChange,
    locked: fieldsLocked,
    quantityMax,
    errors,
  });
  const { summary, entries, changeQuantity, quantityError, hasErrors: hasFieldErrors } = quantities;
  const productCount = summary.items.filter(({ quantity }) => quantity !== "").length;
  const overLimit = productCount > FARM_SUPPLY_LIMIT;
  // Product mistakes are told in the summary, which a narrow screen keeps closed.
  const hasProductErrors = summary.items.some(({ product }) => quantityError(product.product_id));
  const blocked = fieldsLocked || submitDisabled || hasFieldErrors;
  const canSubmit = Boolean(summary.input) && !blocked;
  const dockSummary = !desktop && !blocked && !overLimit && !review && !error;
  useEffect(() => setSearchText(search), [search]);

  function clearSearch() {
    setSearchText("");
    onSearch("");
  }

  function saleUnit(product: FarmSupplyProduct) {
    if (product.sale_mode === "weight") return "kg";
    return `${formatDecimalInput(product.unit_size)} ${farmSupplyProductUnit(product, locale)}`;
  }

  const initialLoading = loading && !products;
  const compact = showSaleUnitColumn && products?.some((row) => row.sale_mode === "weight");
  const productRows = products?.length
    ? products.map((row) => {
        const key = row.product_id;
        const entry = entries.get(key);
        const product = entry?.product ?? row;
        const name = farmSupplyProductName(product, locale);
        const available = remaining
          ? formatCommerceQuantity(remaining(row), row.sale_mode, locale)
          : undefined;
        const total = entry?.total ?? "—";
        const unit = saleUnit(product);
        const productInfo = (
          <Stack gap={4} miw={0} className={styles.wrap}>
            <Text size="md" fw={600} c="var(--primary)">
              {name}
            </Text>
            <Text size="sm" c="dimmed">
              {!showSaleUnitColumn ? `${product.sku} · ${unit}` : product.sku}
              {compact && <span className={styles.compactUnit}> · {unit}</span>}
            </Text>
          </Stack>
        );
        const quantityInput = (
          <FarmSupplyQuantityInput
            id={`${id}-quantity-${key}`}
            formId={formId}
            locale={locale}
            row={row}
            draft={draft}
            quantities={quantities}
            label={quantityTitle}
            compact={showSaleUnitColumn}
            disabled={fieldsLocked}
          />
        );

        return (
          <Table.Tr key={key}>
            <Table.Td>{productInfo}</Table.Td>
            {showSaleUnitColumn && <Table.Td className={styles.compactHidden}>{unit}</Table.Td>}
            {showRemaining && <Table.Td ta="right">{available}</Table.Td>}
            <Table.Td>{quantityInput}</Table.Td>
            <Table.Td ta="right" className={showSaleUnitColumn ? styles.compactHidden : undefined}>
              {total}
            </Table.Td>
          </Table.Tr>
        );
      })
    : undefined;

  const saveButton = (
    <Button
      key="save"
      type="submit"
      flex={desktop ? undefined : 2}
      miw={0}
      disabled={!canSubmit}
      loading={submitting}
    >
      {submitLabel ?? c.submit}
    </Button>
  );
  const cancelButton = onCancel && (
    <Button
      key="cancel"
      type="button"
      flex={desktop ? undefined : 1}
      miw={0}
      variant="default"
      onClick={onCancel}
      disabled={cancelDisabled || submitting}
    >
      {f.cancel}
    </Button>
  );

  const table = (
    <Table.ScrollContainer
      type="native"
      className={compact ? styles.compactTable : undefined}
      classNames={{ scrollContainerInner: styles.scrollInner }}
      minWidth={showSaleUnitColumn ? 560 : showRemaining ? 540 : 460}
      role="region"
      aria-label={f.productColumn}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
    >
      <Table
        aria-label={f.products}
        aria-busy={refreshing || undefined}
        classNames={{ td: styles.wrap, th: styles.wrap }}
        layout="fixed"
        withRowBorders
      >
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col">{f.productColumn}</Table.Th>
            {showSaleUnitColumn && (
              <Table.Th scope="col" w="clamp(5rem, 16%, 8rem)" className={styles.compactHidden}>
                {c.saleUnit}
              </Table.Th>
            )}
            {showRemaining && (
              <Table.Th scope="col" ta="right" w="5.5rem">
                {c.available}
              </Table.Th>
            )}
            <Table.Th
              scope="col"
              w={showSaleUnitColumn ? undefined : "9rem"}
              className={showSaleUnitColumn ? styles.quantityHeading : undefined}
            >
              {quantityTitle}
            </Table.Th>
            <Table.Th
              scope="col"
              ta="right"
              w={showSaleUnitColumn ? "clamp(6.5rem, 18%, 9rem)" : "7rem"}
              className={showSaleUnitColumn ? styles.compactHidden : undefined}
            >
              {c.converted}
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading ? (
            <TableSkeletonRows
              columns={3 + Number(showSaleUnitColumn) + Number(showRemaining)}
              height={36}
              alignments={[
                undefined,
                ...(showSaleUnitColumn ? [undefined] : []),
                ...(showRemaining ? ["right" as const] : []),
                undefined,
                "right",
              ]}
            />
          ) : (
            productRows
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );

  return (
    <Box ref={layoutRef} miw={0}>
      <Grid columns={10} gutter="md" className={styles.layout}>
        <Grid.Col span={desktop ? 7 : 10} miw={0}>
          <Stack gap="md" className={styles.entry}>
            <FarmSupplyPeriodFields
              id={datesId}
              formId={formId}
              locale={locale}
              draft={draft}
              onDraftChange={onDraftChange}
              dateErrors={summary.dateErrors}
              errors={errors}
              disabled={fieldsLocked}
              title={c.period}
            />
            <ListToolbar
              growSearch
              filterPopover={filterPopover}
              refresh={
                onRetry && {
                  label: c.refresh,
                  onRefresh: onRetry,
                  loading: refreshing,
                  disabled: loading,
                }
              }
              search={{
                label: c.search,
                submitLabel: f.searchButton,
                placeholder: f.productPlaceholder,
                value: searchText,
                appliedValue: search,
                formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
                onChange: setSearchText,
                onSubmit: onSearch,
                clearLabel: t.common.clearSearch,
                onClear: clearSearch,
              }}
            />
            <DataListPaper component="section" aria-label={f.products}>
              {productRows && table}
              <Box p={error && !refreshing ? "md" : undefined}>
                <ListState
                  embedded
                  loadingPlaceholder={table}
                  empty={emptyLabel ?? c.empty}
                  noResults={
                    search || filterPopover?.activeCount
                      ? (noResultsLabel ?? c.noResults)
                      : undefined
                  }
                  loading={initialLoading}
                  loadingLabel={f.loadingSupply}
                  hasData={Boolean(products)}
                  isEmpty={products?.length === 0}
                  error={refreshing ? "" : error}
                  onRetry={() => onRetry?.()}
                  retryLabel={t.common.retry}
                  action={
                    search && products?.length === 0 ? (
                      <Button variant="default" onClick={clearSearch}>
                        {t.common.clearSearch}
                      </Button>
                    ) : undefined
                  }
                />
              </Box>
              {pagination && (
                <>
                  <Divider />
                  <Box component="footer" px="md" py="sm">
                    <Pagination
                      page={pagination.page}
                      pageSize={pagination.pageSize}
                      total={pagination.total}
                      onPage={pagination.onChange}
                      disabled={loading || refreshing}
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
        </Grid.Col>

        <Grid.Col
          span={desktop ? 3 : 10}
          miw={0}
          className={styles.summaryColumn}
          data-docked={dockSummary || undefined}
        >
          <Paper
            component="section"
            aria-labelledby={summaryHeadingId}
            p="md"
            className={styles.summary}
            data-wide={desktop || undefined}
          >
            <form
              id={formId}
              onSubmit={(event) => {
                event.preventDefault();
                if (canSubmit && summary.input) onSubmit(summary.input);
              }}
            >
              <Stack gap="sm">
                <Group justify="space-between" gap="xs" wrap="nowrap">
                  <Title
                    order={2}
                    id={summaryHeadingId}
                    size="md"
                    fw={600}
                    miw={0}
                    className={styles.wrap}
                  >
                    {c.summary}
                  </Title>
                  {!desktop && (
                    <ActionIcon
                      type="button"
                      variant="subtle"
                      aria-label={summaryOpen ? c.hide : c.view}
                      aria-controls={summaryId}
                      aria-expanded={summaryOpen}
                      onClick={() => setSummaryOpen((open) => !open)}
                    >
                      {summaryOpen ? (
                        <IconChevronUp size={16} aria-hidden />
                      ) : (
                        <IconChevronDown size={16} aria-hidden />
                      )}
                    </ActionIcon>
                  )}
                </Group>
                <Flex
                  direction={desktop ? "column" : "row"}
                  justify="space-between"
                  align="baseline"
                  gap={desktop ? 4 : "xs"}
                  aria-live="polite"
                  aria-atomic="true"
                >
                  <Text size="md" miw={0} className={styles.wrap}>
                    {(productCount === 1 ? c.singular : c.count).replace(
                      "{count}",
                      number.format(productCount),
                    )}
                  </Text>
                  <Text
                    size="md"
                    fw={600}
                    ta={desktop ? undefined : "right"}
                    miw={0}
                    className={styles.wrap}
                  >
                    {desktop && `${c.total}: `}
                    {summary.totals.join(" · ") || "—"}
                  </Text>
                </Flex>
                <Collapse id={summaryId} in={desktop || summaryOpen}>
                  <Stack gap="sm" className={styles.summaryDetails}>
                    <Divider />
                    <Box component="dl" m={0}>
                      <RecordDetailField label={c.period}>
                        {summary.dates ? `${draft.start_date} – ${draft.end_date}` : null}
                      </RecordDetailField>
                    </Box>
                    {summary.items.length > 0 && (
                      <Stack
                        component="ul"
                        aria-label={c.summary}
                        gap="sm"
                        m={0}
                        p={0}
                        className={styles.summaryList}
                      >
                        {summary.items.map(({ product, quantity, quantityError: code, total }) => {
                          const name = farmSupplyProductName(product, locale);
                          const message = quantityError(product.product_id);
                          return (
                            <Stack component="li" key={product.product_id} gap={4}>
                              <Divider />
                              <Group justify="space-between" wrap="nowrap" gap="xs">
                                <Text size="md" fw={600} miw={0} className={styles.wrap}>
                                  {name}
                                </Text>
                                <ActionIcon
                                  type="button"
                                  variant="subtle"
                                  color="gray"
                                  disabled={fieldsLocked}
                                  aria-label={c.remove.replace("{name}", name)}
                                  onClick={() => changeQuantity(product, "")}
                                >
                                  <IconX size={16} aria-hidden />
                                </ActionIcon>
                              </Group>
                              {quantity && (
                                <Group
                                  gap="xs"
                                  justify="space-between"
                                  align="baseline"
                                  wrap="nowrap"
                                >
                                  <Text size="sm" c="dimmed" miw={0} className={styles.wrap}>
                                    {product.sale_mode === "weight"
                                      ? commerceWeightCopy(locale).weight
                                      : `${code ? quantity : number.format(Number(quantity))} × ${saleUnit(product)}`}
                                  </Text>
                                  <Text
                                    size="sm"
                                    fw={600}
                                    ta="right"
                                    miw={0}
                                    className={styles.wrap}
                                  >
                                    {total}
                                  </Text>
                                </Group>
                              )}
                              {message && (
                                <Text size="sm" c="danger" className={styles.wrap}>
                                  {message}
                                </Text>
                              )}
                            </Stack>
                          );
                        })}
                      </Stack>
                    )}
                  </Stack>
                </Collapse>
                {review}
                {hasProductErrors && !desktop && !summaryOpen && (
                  <Text size="sm" c="danger">
                    {c.review}
                  </Text>
                )}
                {overLimit && (
                  <Text size="sm" c="danger" role="alert">
                    {c.limitExceeded.replace("{max}", String(FARM_SUPPLY_LIMIT))}
                  </Text>
                )}
                {(desktop || summaryOpen) && <Divider />}
                <Flex direction={desktop ? "column" : "row"} gap="xs">
                  {desktop ? [saveButton, cancelButton] : [cancelButton, saveButton]}
                </Flex>
              </Stack>
            </form>
          </Paper>
        </Grid.Col>
      </Grid>
    </Box>
  );
}
