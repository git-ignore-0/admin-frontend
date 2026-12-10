"use client";
import { Box, Button, Divider, Stack, Table } from "@mantine/core";

import { IconPlus } from "@tabler/icons-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { adminListHref, readAdminListPage } from "@/lib/admin-list-navigation";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { DataListPaper } from "@/components/data-list-paper";
import { ListState } from "@/components/list-state";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";
import { ListToolbar, listFilterSelectProps } from "@/components/list-toolbar";
import { DataListRecordLink } from "@/components/data-list-record-link";
import { openRecordFromRow } from "@/components/record-row-navigation";
import { FormSelect, Status } from "@/components/nfv-controls";
import { Pagination } from "@/components/pagination";
import { formatAdminDate } from "@/lib/admin-date";
import { apiEnvelope } from "@/lib/client-api";
import {
  couponErrorMessage,
  couponOffer,
  couponScopeSummary,
  requireAdminCoupon,
  type AdminCoupon,
  type CouponApplicationScope,
  type CouponDiscountType,
  type CouponStatus,
} from "@/lib/csa-coupons";
import type { PaginationMeta } from "@/lib/types";
import { usePaginatedList } from "@/lib/use-paginated-list";
import styles from "./csa-coupon-list.module.css";

const statuses: CouponStatus[] = ["active", "inactive", "scheduled", "expired", "exhausted"];
const discountTypes: CouponDiscountType[] = ["percent", "fixed"];
const applicationScopes: CouponApplicationScope[] = ["csa", "store", "both"];

export function CSACouponList() {
  const { locale, t } = useAdminI18n();
  const copy = t.csaCoupons;
  const router = useRouter();
  const params = useSearchParams();
  const status = statuses.find((value) => value === params.get("status")) ?? "";
  const discountType = discountTypes.find((value) => value === params.get("discount_type")) ?? "";
  const applicationScope =
    applicationScopes.find((value) => value === params.get("application_scope")) ?? "";
  const page = readAdminListPage(params);
  const [draft, setDraft] = useState<{
    status: CouponStatus | "";
    discountType: CouponDiscountType | "";
    applicationScope: CouponApplicationScope | "";
  }>({ status, discountType, applicationScope });
  function resetDraft() {
    setDraft({ status, discountType, applicationScope });
  }
  function navigate(patch: Record<string, string>) {
    router.push(adminListHref("/csa-coupons", params, patch), { scroll: false });
  }
  const fetchPage = useCallback(
    (page: number, signal: AbortSignal) => {
      const params = new URLSearchParams({ page: String(page) });
      if (status) params.set("status", status);
      if (discountType) params.set("discount_type", discountType);
      if (applicationScope) params.set("application_scope", applicationScope);
      return apiEnvelope<AdminCoupon[], PaginationMeta>(`admin/vouchers?${params}`, { signal });
    },
    [status, discountType, applicationScope],
  );
  const getErrorMessage = useCallback((error: unknown) => couponErrorMessage(error, t), [t]);
  const { error, items, loading, meta, reload, setPage } = usePaginatedList({
    fetchPage,
    validateRecord: requireAdminCoupon,
    getErrorMessage,
    controlledPage: page,
    onPage: (next) => navigate({ page: next > 1 ? String(next) : "" }),
    requestKey: JSON.stringify([status, discountType, applicationScope]),
  });
  useEffect(() => {
    if (loading || !meta) return;
    const lastPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
    if (page <= lastPage) return;
    router.replace(
      adminListHref("/csa-coupons", params, { page: lastPage > 1 ? String(lastPage) : "" }),
      { scroll: false },
    );
  }, [loading, meta, page, params, router]);

  const initialLoading = loading && items === null;
  const columns = [copy.code, copy.offer, copy.scope, copy.validity, copy.used, copy.status];
  const filterCount =
    Number(Boolean(status)) + Number(Boolean(discountType)) + Number(Boolean(applicationScope));
  function clearFilters() {
    setDraft({ status: "", discountType: "", applicationScope: "" });
    navigate({ status: "", discount_type: "", application_scope: "", page: "" });
  }

  const table = (
    <Table.ScrollContainer
      type="native"
      role="region"
      aria-label={copy.title}
      aria-hidden={initialLoading || undefined}
      tabIndex={initialLoading ? undefined : 0}
      minWidth={840}
    >
      <Table
        aria-label={copy.title}
        aria-busy={loading || undefined}
        withRowBorders
        classNames={{ td: styles.cell, th: styles.cell }}
      >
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
            <TableSkeletonRows columns={columns.length} height={30} />
          ) : (
            items?.map((item) => (
              <Table.Tr key={item.id} onClick={openRecordFromRow} style={{ cursor: "pointer" }}>
                <Table.Td>
                  <DataListRecordLink
                    component={AdminNavigationLink}
                    data-record-link
                    href={`/csa-coupons/${item.id}`}
                  >
                    {item.code}
                  </DataListRecordLink>
                </Table.Td>
                <Table.Td>
                  <span>{couponOffer(item, locale)}</span>
                </Table.Td>
                <Table.Td>
                  <span>{couponScopeSummary(item, t)}</span>
                </Table.Td>
                <Table.Td>
                  <span>
                    {formatAdminDate(item.starts_at)} –{" "}
                    {formatAdminDate(
                      new Date(new Date(item.expires_at).getTime() - 1).toISOString(),
                    )}
                  </span>
                </Table.Td>
                <Table.Td>
                  <span>
                    {item.used_count} / {item.usage_limit}
                  </span>
                </Table.Td>
                <Table.Td>
                  <Status
                    domain="voucher"
                    status={item.status}
                    label={copy.statuses[item.status]}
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
        primaryAction={
          <Button
            component={AdminNavigationLink}
            href="/csa-coupons/new"
            leftSection={<IconPlus size={16} aria-hidden />}
          >
            {copy.create}
          </Button>
        }
        filterPopover={{
          label: t.users.filter,
          activeCount: filterCount,
          onOpen: resetDraft,
          onDismiss: resetDraft,
          clearDisabled:
            !filterCount && !draft.status && !draft.discountType && !draft.applicationScope,
          clearLabel: t.common.clearFilters,
          onClear: clearFilters,
          apply: {
            label: t.users.applyFilters,
            disabled:
              draft.status === status &&
              draft.discountType === discountType &&
              draft.applicationScope === applicationScope,
            onApply: () =>
              navigate({
                status: draft.status,
                discount_type: draft.discountType,
                application_scope: draft.applicationScope,
                page: "",
              }),
          },
          children: (
            <>
              <FormSelect
                {...listFilterSelectProps}
                label={copy.filterScope}
                value={draft.applicationScope}
                onChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    applicationScope: applicationScopes.find((scope) => scope === value) ?? "",
                  }))
                }
                data={[
                  { value: "", label: copy.all },
                  ...applicationScopes.map((value) => ({
                    value,
                    label: copy.applicationScopes[value],
                  })),
                ]}
              />
              <FormSelect
                {...listFilterSelectProps}
                label={copy.filterStatus}
                value={draft.status}
                onChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    status: statuses.find((status) => status === value) ?? "",
                  }))
                }
                data={[
                  { value: "", label: copy.all },
                  ...statuses.map((value) => ({ value, label: copy.statuses[value] })),
                ]}
              />
              <FormSelect
                {...listFilterSelectProps}
                label={copy.filterType}
                value={draft.discountType}
                onChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    discountType: discountTypes.find((type) => type === value) ?? "",
                  }))
                }
                data={[
                  { value: "", label: copy.all },
                  ...discountTypes.map((value) => ({ value, label: copy.types[value] })),
                ]}
              />
            </>
          ),
        }}
      />
      <DataListPaper>
        {Boolean(items?.length) && table}
        <Box p={error && !loading ? "md" : undefined}>
          <ListState
            embedded
            empty={copy.empty}
            noResults={filterCount ? t.membershipCatalog.noMatches : undefined}
            action={
              filterCount && items?.length === 0 ? (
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
            loadingPlaceholder={table}
            onRetry={reload}
            retryLabel={t.common.retry}
          />
        </Box>
        {meta && (
          <>
            <Divider />
            <Box component="footer" px="md" py="sm">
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
      </DataListPaper>
    </Stack>
  );
}
