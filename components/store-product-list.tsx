"use client";

import {
  Box,
  Button,
  Divider,
  Group,
  Paper,
  Select,
  Skeleton,
  Stack,
  Table,
  Text,
} from "@mantine/core";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { FarmProductCategoryFilter } from "@/components/farm-product-category-filter";
import { ListState } from "@/components/list-state";
import { ListToolbar, listFilterSelectProps } from "@/components/list-toolbar";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { PageHeading } from "@/components/page-heading";
import { Pagination } from "@/components/pagination";
import { ProductLifecycleStatus } from "@/components/product-lifecycle-status";
import { ProductThumbnail } from "@/components/product-thumbnail";
import { RecoveryAlert } from "@/components/recovery-alert";
import { SortableTh } from "@/components/sortable-th";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";
import { formatAdminDate } from "@/lib/admin-date";
import { listStoreCategories, listStoreProducts } from "@/lib/commerce-api";
import { formatCommercePrice } from "@/lib/commerce-quantity";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { buildCategoryOptions } from "@/lib/store-categories";
import {
  DEFAULT_PRODUCT_LIST_SORT,
  DEFAULT_PRODUCT_LIST_STATUS,
  readStoreProductListContext,
  STORE_PRODUCTS_PATH,
  storeProductHref,
} from "@/lib/store-product-navigation";
import type { SortDirection, StoreCategory, StoreProduct, StoreProductSort } from "@/lib/types";
import { usePaginatedList } from "@/lib/use-paginated-list";

function booleanFilter(value: string) {
  return value === "true" ? true : value === "false" ? false : undefined;
}

export function StoreProductList() {
  const { locale, t } = useAdminI18n();
  const copy = t.storeCatalog;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { search, categoryId, status, csa, sort, page } = readStoreProductListContext(searchParams);
  const nameLocale = sort.startsWith("name_") ? locale : undefined;
  const activeFilterCount = [categoryId, status !== DEFAULT_PRODUCT_LIST_STATUS, csa].filter(
    Boolean,
  ).length;
  const hasAppliedFilters = Boolean(search || activeFilterCount);
  const [query, setQuery] = useState(search);
  const sortFocus = useRef<string | null>(null);
  const filters = useListFilterDraft({ categoryId, status, csa });
  const [categoryRows, setCategories] = useState<StoreCategory[] | null>(null);
  const [categoryError, setCategoryError] = useState<unknown>(null);
  const [categoryRevision, setCategoryRevision] = useState(0);
  const [categoriesFetching, setCategoriesFetching] = useState(true);
  const categoryRequest = useRef<AbortController | null>(null);

  useEffect(() => setQuery(search), [search]);

  function navigate(patch: Record<string, string>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    params.delete("is_active");
    params.delete("is_published");
    const next = params.toString();
    router.push(`${STORE_PRODUCTS_PATH}${next ? `?${next}` : ""}`, { scroll: false });
  }

  useEffect(() => {
    const controller = new AbortController();
    categoryRequest.current = controller;
    listStoreCategories(undefined, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setCategoriesFetching(false);
          setCategories(items);
          setCategoryError(null);
        }
      })
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setCategoriesFetching(false);
          setCategories(null);
          setCategoryError(caught);
        }
      });
    return () => controller.abort();
  }, [categoryRevision]);

  const fetchPage = useCallback(
    (page: number, signal: AbortSignal) =>
      listStoreProducts(
        {
          page,
          search,
          category_id: categoryId || undefined,
          status: status === DEFAULT_PRODUCT_LIST_STATUS ? undefined : status,
          csa_eligible: booleanFilter(csa),
          sort: sort === DEFAULT_PRODUCT_LIST_SORT ? undefined : sort,
          locale: nameLocale,
        },
        signal,
      ),
    [search, categoryId, status, csa, sort, nameLocale],
  );
  const getErrorMessage = useCallback(
    (caught: unknown) => {
      if (isProtectedDataError(caught)) {
        categoryRequest.current?.abort();
        setCategoriesFetching(false);
        setCategories(null);
      }
      return requestErrorMessage(caught, t);
    },
    [t],
  );
  const { items, meta, loading, error, reload, setPage } = usePaginatedList<StoreProduct>({
    fetchPage,
    getErrorMessage,
    controlledPage: page,
    enabled: !isProtectedDataError(categoryError),
    requestKey: JSON.stringify([search, categoryId, status, csa, sort, nameLocale]),
    onPage: (next) => navigate({ page: next > 1 ? String(next) : "" }),
  });
  const lastPage = meta ? Math.max(1, Math.ceil(meta.total / meta.page_size)) : page;

  useEffect(() => {
    if (loading || page <= lastPage) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(lastPage));
    router.replace(storeProductHref(params), { scroll: false });
  }, [lastPage, loading, page, router, searchParams]);

  function reloadCategories() {
    categoryRequest.current?.abort();
    setCategoriesFetching(true);
    setCategoryRevision((value) => value + 1);
  }

  function reloadProducts() {
    reloadCategories();
    reload();
  }

  function submit(value: string) {
    const applied = value.trim();
    if (applied === search && page === 1) reloadProducts();
    else navigate({ search: applied, page: "" });
  }

  function clearFilters() {
    setQuery("");
    navigate({ search: "", category_id: "", status: "", csa_eligible: "", page: "" });
  }

  const { categoryOptions, labels } = useMemo(() => {
    const options = buildCategoryOptions(categoryRows ?? [], locale);
    return {
      categoryOptions: options,
      labels: new Map(options.map(({ value, label }) => [value, label])),
    };
  }, [categoryRows, locale]);
  const initialLoading = items === null && loading;
  const columns: {
    label: string;
    sortColumn?: "name" | "price" | "updated";
    firstDirection?: SortDirection;
  }[] = [
    { label: copy.productName, sortColumn: "name", firstDirection: "asc" },
    { label: copy.category },
    { label: copy.price, sortColumn: "price" },
    { label: copy.saleType },
    { label: copy.status },
    { label: copy.updatedAt, sortColumn: "updated" },
  ];
  const sortBy = (next: StoreProductSort) =>
    navigate({ sort: next === DEFAULT_PRODUCT_LIST_SORT ? "" : next, page: "" });
  const table = (
    <Table.ScrollContainer
      type="native"
      minWidth={700}
      role="region"
      aria-label={copy.products}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
      style={{ outlineOffset: -2 }}
    >
      <Table aria-label={copy.products} aria-busy={loading || undefined} withRowBorders>
        <Table.Thead>
          <Table.Tr>
            {columns.map(({ label, sortColumn, firstDirection = "desc" }) =>
              sortColumn ? (
                <SortableTh
                  key={label}
                  column={sortColumn}
                  sort={sort}
                  firstDirection={firstDirection}
                  disabled={initialLoading}
                  focusRef={sortFocus}
                  onSort={sortBy}
                >
                  {label}
                </SortableTh>
              ) : (
                <Table.Th key={label} scope="col">
                  {label}
                </Table.Th>
              ),
            )}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {initialLoading
            ? Array.from({ length: 5 }, (_, row) => (
                <Table.Tr key={row}>
                  {columns.map(({ label }) => (
                    <Table.Td key={label}>
                      <Skeleton height={label === copy.productName ? 48 : 16} width="72%" />
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))
            : items?.map((item) => {
                const translation =
                  item.translations.find((value) => value.locale === locale && value.name) ||
                  item.translations[0];
                const name = translation?.name || item.sku;
                return (
                  <Table.Tr key={item.id}>
                    <Table.Td>
                      <Group gap="sm" wrap="nowrap" miw={0}>
                        <ProductThumbnail image={item.primary_image} />
                        <Stack
                          gap="calc(var(--mantine-spacing-xs) / 2)"
                          miw={0}
                          style={{ overflowWrap: "anywhere" }}
                        >
                          <DataListRecordLink
                            component={AdminNavigationLink}
                            href={storeProductHref(searchParams, item.id)}
                          >
                            {name}
                          </DataListRecordLink>
                          {translation?.subtitle?.trim() && (
                            <Text size="sm" c="dimmed" lineClamp={2}>
                              {translation.subtitle}
                            </Text>
                          )}
                          <Text size="sm" c="dimmed">
                            {item.sku}
                          </Text>
                        </Stack>
                      </Group>
                    </Table.Td>
                    <Table.Td style={{ overflowWrap: "anywhere" }}>
                      {labels.get(item.category_id) ?? item.category_slug}
                    </Table.Td>
                    <Table.Td>
                      {formatCommercePrice(item.retail_price_vnd, locale, item.sale_mode)}
                    </Table.Td>
                    <Table.Td>
                      {item.csa_quota_group_id ? copy.csaEligible : copy.retailOnly}
                    </Table.Td>
                    <Table.Td>
                      <ProductLifecycleStatus status={item.status} />
                    </Table.Td>
                    <Table.Td>
                      <Text component="time" dateTime={item.updated_at} size="sm" c="dimmed">
                        {formatAdminDate(item.updated_at)}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );

  return (
    <Stack component="section" aria-busy={loading} gap="md" miw={0}>
      <PageHeading title={copy.products} visuallyHiddenTitle />
      <ListToolbar
        busy={loading}
        refresh={{
          label: t.common.refreshList,
          onRefresh: reloadProducts,
          loading: loading && items !== null,
          disabled: initialLoading,
        }}
        primaryAction={
          <Button
            component={AdminNavigationLink}
            href={storeProductHref(searchParams, undefined, "new")}
          >
            {copy.addProduct}
          </Button>
        }
        search={{
          label: copy.search,
          placeholder: copy.searchProduct,
          value: query,
          appliedValue: search,
          formatAppliedValue: (value) => t.users.appliedSearch.replace("{query}", value),
          onChange: setQuery,
          onSubmit: submit,
          clearLabel: t.common.clearFilters,
          onClear: clearFilters,
        }}
        filterPopover={{
          label: t.users.filter,
          activeCount: activeFilterCount,
          clearLabel: t.common.clearFilters,
          onOpen: filters.reset,
          onDismiss: filters.reset,
          clearDisabled: !activeFilterCount && !filters.changed,
          onClear: () => {
            filters.setDraft({ categoryId: "", status: DEFAULT_PRODUCT_LIST_STATUS, csa: "" });
            if (activeFilterCount)
              navigate({ category_id: "", status: "", csa_eligible: "", page: "" });
          },
          apply: {
            label: t.users.applyFilters,
            disabled: !filters.changed,
            onApply: () =>
              navigate({
                category_id: filters.draft.categoryId,
                status:
                  filters.draft.status === DEFAULT_PRODUCT_LIST_STATUS ? "" : filters.draft.status,
                csa_eligible: filters.draft.csa,
                page: "",
              }),
          },
          children: (
            <>
              <FarmProductCategoryFilter
                allowDeselect
                searchable={false}
                categoryOptions={categoryOptions}
                pending={categoryRows === null && categoriesFetching}
                fetching={categoriesFetching}
                disabled={loading || categoriesFetching || categoryRows === null}
                value={filters.draft.categoryId}
                onChange={(value) =>
                  filters.setDraft((current) => ({ ...current, categoryId: value ?? "" }))
                }
              />
              <Select
                {...listFilterSelectProps}
                role="combobox"
                label={copy.status}
                disabled={loading}
                value={filters.draft.status}
                onChange={(value) =>
                  filters.setDraft((current) => ({
                    ...current,
                    status:
                      value === "draft" || value === "active" || value === "discontinued"
                        ? value
                        : DEFAULT_PRODUCT_LIST_STATUS,
                  }))
                }
                data={[
                  { value: "all", label: copy.all },
                  { value: "draft", label: copy.productDraft },
                  { value: "active", label: copy.selling },
                  { value: "discontinued", label: copy.discontinued },
                ]}
              />
              <Select
                {...listFilterSelectProps}
                role="combobox"
                label={copy.saleType}
                disabled={loading}
                value={filters.draft.csa}
                onChange={(value) =>
                  filters.setDraft((current) => ({
                    ...current,
                    csa: value === "true" || value === "false" ? value : "",
                  }))
                }
                data={[
                  { value: "", label: copy.all },
                  { value: "true", label: copy.csaSaleOption },
                  { value: "false", label: copy.retailOnly },
                ]}
              />
            </>
          ),
        }}
      />
      <Paper w="100%" miw={0} style={{ overflow: "hidden" }}>
        {categoryError != null && (
          <Box p="md">
            <RecoveryAlert
              message={requestErrorMessage(categoryError, t)}
              retryLabel={t.common.retry}
              onRetry={reloadCategories}
            />
          </Box>
        )}
        {Boolean(items?.length) && table}
        <Box p={error && !loading ? "md" : undefined}>
          <ListState
            embedded
            empty={copy.noProducts}
            error={loading ? "" : error}
            hasData={items !== null}
            isEmpty={items?.length === 0}
            loading={initialLoading}
            loadingLabel={copy.loading}
            loadingPlaceholder={initialLoading ? table : undefined}
            noResults={hasAppliedFilters ? copy.noMatchingProducts : undefined}
            onRetry={reloadProducts}
            retryLabel={t.common.retry}
          />
        </Box>
        {meta && (
          <>
            <Divider />
            <Box px="md" py="sm">
              <Pagination
                disabled={loading}
                nextLabel={t.common.next}
                onPage={setPage}
                page={meta.page}
                pageSize={meta.page_size}
                previousLabel={t.common.previous}
                resultCountLabel={t.common.resultCount}
                resultCountSingularLabel={t.common.resultCountSingular}
                summary={t.common.pagination}
                total={meta.total}
              />
            </Box>
          </>
        )}
      </Paper>
    </Stack>
  );
}
