"use client";

import { useListFilterDraft } from "@/lib/use-list-filter-draft";
import { commerceWeightCopy } from "@/lib/commerce-weight-copy";

import { Alert, Box, Button, Checkbox, Select, Table, Text } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import {
  useAdminRecordScope,
  useIsAdminQueryScopeCurrent,
} from "@/components/admin-query-provider";
import { FarmProductCategoryFilter } from "@/components/farm-product-category-filter";
import { ProductIdentity } from "@/components/product-identity";
import { ProductPickerToolbar } from "@/components/product-picker-toolbar";
import { listFilterSelectProps } from "@/components/list-toolbar";
import { RecoveryAlert } from "@/components/recovery-alert";
import { SelectionDialog } from "@/components/selection-dialog";
import { StockStatusSelect } from "@/components/stock-status-select";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { storeOrderProductKind, type StoreOrderInitialStatus } from "@/lib/admin-store-order-api";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { listStoreCategories, listStoreProducts } from "@/lib/commerce-api";
import { formatDecimalInput } from "@/lib/numeric-input";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import { MAX_ORDER_LINES, storeOrderProductName } from "@/lib/store-order-draft";
import { formatCommercePrice } from "@/lib/commerce-quantity";
import { CLEARED_STOCK_STATUS, DEFAULT_STOCK_STATUS, narrowsByStock } from "@/lib/stock-status";
import type { StoreProduct } from "@/lib/types";

const pickerCopy = {
  vi: {
    select: "Chọn {name} ({sku})",
    selectPage: "Chọn sản phẩm trên trang này",
    add: "Thêm sản phẩm",
    added: "Đã thêm",
    unit: "Quy cách",
    catalogPrice: "Giá tham chiếu",
    selection: "Đã chọn {count}",
    selectedProducts: "Sản phẩm đã chọn",
    browseProducts: "Quay lại danh sách sản phẩm",
    noSelection: "Chưa chọn sản phẩm nào.",
    removeUnavailable: "Bỏ chọn các sản phẩm không còn khả dụng để tiếp tục.",
    checking: "Đang kiểm tra sản phẩm đã chọn",
    limit: "Tối đa {limit} dòng sản phẩm mỗi đơn.",
  },
  en: {
    select: "Select {name} ({sku})",
    selectPage: "Select products on this page",
    add: "Add products",
    added: "Already added",
    unit: "Selling unit",
    catalogPrice: "Reference price",
    selection: "{count} selected",
    selectedProducts: "Selected products",
    browseProducts: "Back to catalog",
    noSelection: "No products selected.",
    removeUnavailable: "Remove unavailable selections to continue.",
    checking: "Checking selected products",
    limit: "Up to {limit} product lines per order.",
  },
} as const;

type PickerProps = {
  opened: boolean;
  status: StoreOrderInitialStatus;
  selected: readonly Pick<StoreProduct, "id">[];
  onClose: () => void;
  onAdd: (products: StoreProduct[]) => void;
};

type Selection = { product: StoreProduct; unavailable?: boolean };

export function StoreOrderProductPicker({ opened, ...props }: PickerProps) {
  return opened ? <ProductSelection key={props.status} {...props} /> : null;
}

/** A discontinued product can only join an order that is already delivered. */
function lockedForStatus(status: StoreOrderInitialStatus, product: Pick<StoreProduct, "status">) {
  return status !== "delivered" && product.status !== "active";
}

function ProductSelection({ status, selected, onClose, onAdd }: Omit<PickerProps, "opened">) {
  const { locale, t } = useAdminI18n();
  const copy = pickerCopy[locale];
  const catalog = t.storeCatalog;
  const currentSession = useIsAdminQueryScopeCurrent();
  const scope = useAdminRecordScope("store-order-picker");
  const client = useQueryClient();
  const tableId = useId();
  const tableContainer = useRef<HTMLDivElement>(null);
  const browseButton = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  // Waiting orders start on the products that are on sale; a delivered order sees them all.
  const defaultProductStatus = status === "delivered" ? "all" : "active";
  const [productStatus, setProductStatus] = useState<"all" | "active" | "discontinued">(
    defaultProductStatus,
  );
  const [categoryId, setCategoryId] = useState("");
  const [stockStatus, setStockStatus] = useState(DEFAULT_STOCK_STATUS);
  const filters = useListFilterDraft({
    category: categoryId,
    status: productStatus,
    stockStatus,
  });
  const filterCount =
    Number(Boolean(categoryId)) +
    Number(productStatus !== defaultProductStatus) +
    Number(narrowsByStock(stockStatus));
  const [selection, setSelection] = useState(() => new Map<string, Selection>());
  const [reviewing, setReviewing] = useState(false);
  const [filterOpened, setFilterOpened] = useState(false);
  const [checking, setChecking] = useState(false);
  const [verificationError, setVerificationError] = useState<unknown>(null);
  const queryKey = [
    "store-products",
    "order-picker",
    search,
    categoryId,
    productStatus,
    stockStatus,
    page,
  ];
  const query = useQuery({
    queryKey,
    // Browse every orderable and discontinued product; the status decides which can be chosen.
    queryFn: ({ signal }) =>
      listStoreProducts(
        {
          page,
          search,
          order_kind: "historical",
          stock_status: stockStatus,
          ...(categoryId && { category_id: categoryId }),
          ...(productStatus !== "all" && { status: productStatus }),
        },
        signal,
      ),
  });
  const categoriesQuery = useQuery({
    queryKey: ["store-products", "order-picker", "categories"],
    queryFn: ({ signal }) => listStoreCategories(undefined, signal),
  });

  const denied =
    !currentSession() ||
    isProtectedDataError(query.error) ||
    isProtectedDataError(verificationError);
  const data = denied ? undefined : query.data;
  const lastPage = data ? Math.max(1, Math.ceil(data.meta.total / data.meta.page_size)) : page;
  const rows = page <= lastPage ? (data?.data ?? []) : [];
  const addable =
    Boolean(data) &&
    !query.error &&
    !query.isFetching &&
    !query.isPaused &&
    !checking &&
    page <= lastPage;
  const existing = new Set(selected.map(({ id }) => id));
  const remaining = Math.max(0, MAX_ORDER_LINES - existing.size);
  const selectable = rows.filter(
    (product) => !existing.has(product.id) && !lockedForStatus(status, product),
  );
  const checkedHere = selectable.filter(({ id }) => selection.has(id)).length;
  const allChecked = selectable.length > 0 && checkedHere === selectable.length;
  const pageFits = selection.size + selectable.length - checkedHere <= remaining;
  const unavailable = [...selection.values()].some((item) => item.unavailable);
  const canAdd =
    !denied && !checking && selection.size > 0 && selection.size <= remaining && !unavailable;
  // A refresh keeps the rows on screen; only a new filter or page waits on the skeleton.
  const showLoading = (!data && query.isFetching) || page > lastPage;
  // As on the other lists, a retry or refresh hides the last error while it loads.
  const error = query.isFetching
    ? ""
    : query.error
      ? requestErrorMessage(query.error, t)
      : query.isPaused
        ? t.users.offline
        : "";

  useEffect(() => {
    if (!query.error && page > lastPage) setPage(lastPage);
  }, [lastPage, page, query.error]);

  useLayoutEffect(() => {
    if (reviewing && unavailable && !checking && !denied) {
      tableContainer.current
        ?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
        ?.focus();
    }
  }, [checking, denied, reviewing, unavailable]);

  const refetch = () => query.refetch({ cancelRefetch: false }).then(() => undefined);

  function applySearch(value: string) {
    const normalized = value.trim();
    setInput(normalized);
    setSearch(normalized);
    setPage(1);
    if (page === 1 && search === normalized) void refetch();
  }

  function applyFilter(change: typeof filters.draft) {
    setCategoryId(change.category);
    setProductStatus(change.status);
    setStockStatus(change.stockStatus);
    setPage(1);
  }

  function selectProducts(products: readonly StoreProduct[], checked: boolean) {
    if (!currentSession() || denied || checking || (checked && !addable)) return;
    setVerificationError(null);
    setSelection((previous) => {
      const next = new Map(previous);
      for (const product of products) {
        if (!checked) next.delete(product.id);
        else if (
          !existing.has(product.id) &&
          !next.has(product.id) &&
          !lockedForStatus(status, product)
        )
          next.set(product.id, { product });
      }
      return !checked || next.size <= remaining ? next : previous;
    });
  }

  async function verifySelection() {
    if (!currentSession() || !canAdd) return;
    const read = scope.beginRead();
    const ids = [...selection.keys()];
    setChecking(true);
    try {
      const { data: products } = await listStoreProducts(
        { order_kind: storeOrderProductKind(status), product_ids: ids },
        read.signal,
      );
      if (!read.current() || isProtectedDataError(client.getQueryState(queryKey)?.error)) return;
      setVerificationError(null);
      const verified = new Map(products.map((product) => [product.id, product]));
      const latest = new Map<string, Selection>();
      for (const [id, item] of selection) {
        const product = verified.get(id);
        latest.set(id, product ? { product } : { ...item, unavailable: true });
      }
      const items = [...latest.values()];
      if (items.some((item) => item.unavailable)) {
        setSelection(latest);
        setFilterOpened(false);
        setReviewing(true);
        return;
      }
      onAdd(items.map(({ product }) => product));
      onClose();
    } catch (caught) {
      if (read.current()) setVerificationError(caught);
    } finally {
      if (read.current()) setChecking(false);
    }
  }

  const tableLabel = reviewing ? copy.selectedProducts : catalog.products;
  const table = (skeleton: boolean) => (
    <Table.ScrollContainer
      type="native"
      minWidth={430}
      role="region"
      aria-label={tableLabel}
      aria-hidden={skeleton || undefined}
      tabIndex={skeleton ? undefined : 0}
    >
      <Table aria-label={tableLabel}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th scope="col" w={44}>
              {!reviewing && (
                <Checkbox
                  aria-label={copy.selectPage}
                  checked={allChecked}
                  indeterminate={checkedHere > 0 && !allChecked}
                  disabled={
                    skeleton || !addable || !selectable.length || (!allChecked && !pageFits)
                  }
                  onChange={(event) => selectProducts(selectable, event.currentTarget.checked)}
                />
              )}
            </Table.Th>
            <Table.Th scope="col">{catalog.productName}</Table.Th>
            <Table.Th scope="col">{copy.unit}</Table.Th>
            <Table.Th scope="col" ta="right">
              {copy.catalogPrice}
            </Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {skeleton ? (
            <TableSkeletonRows columns={4} height={48} />
          ) : (
            (reviewing ? [...selection.values()].map(({ product }) => product) : rows).map(
              (product) => {
                const name = storeOrderProductName(product, locale);
                const alreadyAdded = existing.has(product.id);
                const checked = selection.has(product.id) || alreadyAdded;
                const invalid = selection.get(product.id)?.unavailable;
                const locked = !reviewing && lockedForStatus(status, product);
                const issueId = invalid ? `${tableId}-${product.id}` : undefined;
                return (
                  <Table.Tr key={product.id} data-selected={checked || undefined}>
                    <Table.Td>
                      <Checkbox
                        aria-label={
                          reviewing
                            ? storeOrderCreateCopy(locale).removeProduct.replace(
                                "{product}",
                                `${name} (${product.sku})`,
                              )
                            : copy.select.replace("{name}", name).replace("{sku}", product.sku)
                        }
                        aria-invalid={invalid || undefined}
                        aria-describedby={issueId}
                        checked={checked}
                        disabled={
                          reviewing
                            ? checking
                            : !addable ||
                              alreadyAdded ||
                              locked ||
                              (!checked && selection.size >= remaining)
                        }
                        onChange={(event) => {
                          const checkbox = event.currentTarget;
                          if (reviewing && !checkbox.checked) {
                            const row = checkbox.closest("tr");
                            const adjacent = row?.nextElementSibling ?? row?.previousElementSibling;
                            const target =
                              adjacent?.querySelector<HTMLInputElement>('input[type="checkbox"]') ??
                              browseButton.current;
                            target?.focus();
                          }
                          selectProducts([product], checkbox.checked);
                        }}
                      />
                    </Table.Td>
                    <Table.Td>
                      <ProductIdentity name={name} image={product.primary_image}>
                        <Text c="dimmed" size="sm">
                          {product.sku}
                        </Text>
                        {alreadyAdded && (
                          <Text c="dimmed" size="sm">
                            {copy.added}
                          </Text>
                        )}
                        {locked && (
                          <Text c="dimmed" size="sm">
                            {storeOrderCreateCopy(locale).productLocked}
                          </Text>
                        )}
                        {invalid && (
                          <Text id={issueId} c="danger" size="sm">
                            {storeOrderCreateCopy(locale).productUnavailable}
                          </Text>
                        )}
                      </ProductIdentity>
                    </Table.Td>
                    <Table.Td style={{ overflowWrap: "anywhere" }}>
                      {product.sale_mode === "weight"
                        ? commerceWeightCopy(locale).weight
                        : `${formatDecimalInput(product.unit_size)} ${locale === "vi" ? product.unit_label_vi : product.unit_label_en}`}
                    </Table.Td>
                    <Table.Td ta="right">
                      {formatCommercePrice(product.retail_price_vnd, locale, product.sale_mode)}
                    </Table.Td>
                  </Table.Tr>
                );
              },
            )
          )}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );

  return (
    <SelectionDialog
      opened
      title={copy.add}
      onClose={onClose}
      closeButtonLabel={t.common.close}
      busy={checking}
      closeOnEscape={!filterOpened}
      toolbar={
        reviewing && !denied ? (
          <Box>
            <Button
              ref={browseButton}
              variant="default"
              type="button"
              onClick={() => {
                setReviewing(false);
                (reviewButton.current ?? cancelButton.current)?.focus();
              }}
            >
              {copy.browseProducts}
            </Button>
          </Box>
        ) : (
          <ProductPickerToolbar
            busy={checking || denied}
            search={{
              value: input,
              onChange: (value) => setInput(Array.from(value).slice(0, 200).join("")),
              onSubmit: applySearch,
              appliedValue: search,
            }}
            filterPopover={{
              label: t.users.filter,
              activeCount: filterCount,
              clearLabel: t.common.clearFilters,
              onOpen: () => {
                filters.reset();
                setFilterOpened(true);
              },
              onDismiss: () => {
                filters.reset();
                setFilterOpened(false);
              },
              clearDisabled: !filterCount && !filters.changed,
              onClear: () => {
                const next = {
                  category: "",
                  status: defaultProductStatus,
                  stockStatus: CLEARED_STOCK_STATUS,
                } as const;
                filters.setDraft(next);
                if (filterCount) applyFilter(next);
              },
              apply: {
                label: t.users.applyFilters,
                disabled: !filters.changed,
                onApply: () => {
                  applyFilter(filters.draft);
                  setFilterOpened(false);
                },
              },
              children: (
                <>
                  <FarmProductCategoryFilter
                    categories={categoriesQuery.isSuccess ? categoriesQuery.data : []}
                    error={
                      categoriesQuery.error
                        ? requestErrorMessage(categoriesQuery.error, t)
                        : undefined
                    }
                    pending={categoriesQuery.isPending}
                    fetching={categoriesQuery.isFetching}
                    disabled={checking || denied || !categoriesQuery.isSuccess}
                    value={filters.draft.category}
                    onChange={(value) =>
                      filters.setDraft((current) => ({ ...current, category: value ?? "" }))
                    }
                  />
                  <StockStatusSelect
                    disabled={checking || denied}
                    value={filters.draft.stockStatus}
                    onChange={(value) =>
                      filters.setDraft((current) => ({ ...current, stockStatus: value }))
                    }
                  />
                  <Select
                    {...listFilterSelectProps}
                    role="combobox"
                    label={catalog.status}
                    allowDeselect={false}
                    disabled={checking || denied}
                    value={filters.draft.status}
                    onChange={(value) =>
                      filters.setDraft((current) => ({
                        ...current,
                        status: (value as typeof productStatus | null) ?? "all",
                      }))
                    }
                    data={[
                      { value: "all", label: catalog.all },
                      { value: "active", label: catalog.selling },
                      { value: "discontinued", label: catalog.discontinued },
                    ]}
                  />
                </>
              ),
            }}
            onRefresh={async () => {
              await Promise.all([
                refetch(),
                categoriesQuery.isError && categoriesQuery.refetch({ cancelRefetch: false }),
              ]);
            }}
            refreshing={query.isFetching && Boolean(data)}
          />
        )
      }
      list={{
        id: tableId,
        ref: tableContainer,
        content:
          !denied && (reviewing ? selection.size > 0 : rows.length > 0) ? table(false) : undefined,
        state: {
          empty: reviewing ? copy.noSelection : catalog.noProducts,
          noResults:
            !reviewing &&
            (search || categoryId || productStatus !== "all" || narrowsByStock(stockStatus))
              ? catalog.noMatchingProducts
              : undefined,
          error: reviewing && !denied ? "" : error,
          hasData: (reviewing && !denied) || (Boolean(data) && page <= lastPage),
          isEmpty:
            reviewing && !denied
              ? !selection.size
              : Boolean(data) && page <= lastPage && rows.length === 0,
          loading: !reviewing && showLoading,
          loadingPlaceholder: table(true),
          loadingLabel: catalog.loading,
          retryLabel: t.common.retry,
          onRetry: () => void refetch(),
        },
        pagination:
          !reviewing && data && page <= lastPage
            ? {
                page,
                pageSize: data.meta.page_size,
                total: data.meta.total,
                onPage: setPage,
                disabled: !addable,
                previousLabel: t.common.previous,
                nextLabel: t.common.next,
                summary: t.common.pagination,
                resultCountLabel: t.common.resultCount,
                resultCountSingularLabel: t.common.resultCountSingular,
              }
            : undefined,
      }}
      afterList={
        !denied && (selection.size >= remaining || (!reviewing && !pageFits)) ? (
          <Text c="dimmed" size="sm" role="status">
            {copy.limit.replace("{limit}", String(MAX_ORDER_LINES))}
          </Text>
        ) : undefined
      }
      summary={
        <>
          {selection.size && !denied ? (
            <Button
              ref={reviewButton}
              type="button"
              variant="subtle"
              size="compact-sm"
              aria-pressed={reviewing}
              aria-controls={tableId}
              onClick={() => {
                setFilterOpened(false);
                setReviewing(!reviewing);
              }}
            >
              {copy.selection.replace("{count}", String(selection.size))}
            </Button>
          ) : (
            <Text size="sm">{copy.selection.replace("{count}", "0")}</Text>
          )}
        </>
      }
      actions={
        <>
          <Button ref={cancelButton} type="button" variant="default" onClick={onClose}>
            {catalog.cancel}
          </Button>
          <Button
            type="button"
            loading={checking}
            aria-label={checking ? copy.checking : undefined}
            disabled={!canAdd}
            onClick={() => void verifySelection()}
          >
            {copy.add}
          </Button>
        </>
      }
    >
      {verificationError != null &&
        (denied ? (
          <Alert color="danger" role="alert">
            {requestErrorMessage(verificationError, t)}
          </Alert>
        ) : (
          <RecoveryAlert
            message={requestErrorMessage(verificationError, t)}
            retryLabel={t.common.retry}
            onRetry={() => void verifySelection()}
            loading={checking}
          />
        ))}
      {unavailable && !denied && (
        <Alert color="danger" role="alert">
          {copy.removeUnavailable}
        </Alert>
      )}
    </SelectionDialog>
  );
}
