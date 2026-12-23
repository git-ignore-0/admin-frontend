"use client";

import { Alert, Button, Stack, Text } from "@mantine/core";
import { CancelledError, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { FarmSupplyForm } from "@/components/farm-bulk-supply-form";
import { useFarmSupplySubmission } from "@/components/farm-supply-submission";
import { FarmProductCategoryFilter } from "@/components/farm-product-category-filter";
import { ListState } from "@/components/list-state";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";
import { requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import {
  emptyFarmBulkSupplyDraft,
  farmBulkSupplyProduct,
  type FarmBulkSupplyDraft,
} from "@/lib/farm-bulk-draft";
import {
  captureFarmDetail,
  farmDetailNeedsRead,
  farmDetailRead,
  shareFarmDetail,
} from "@/lib/farm-detail-snapshot";
import { normalizeFarmSupplySearch } from "@/lib/farm-navigation";
import { farmProductCategoriesQuery } from "@/lib/farm-supply-query";
import {
  farmAccess,
  farmAccessDenied,
  farmBulkDraftKey,
  farmBulkBlocksWrite,
  farmDetailKey,
  farmNotFound,
  farmSupplyKey,
  isFarmGone,
  retireFarmAccess,
  retryFarmAccess,
  useFarmAccess,
} from "@/lib/farm-query";
import { getFarm, getFarmProduct, listFarmProducts } from "@/lib/farms-api";
import type { Farm } from "@/lib/types";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  readStockReceiptPeriod,
  stockListHref,
  stockProductHref,
} from "@/lib/stock-ledger-navigation";

/** What the screen's Farm section shows of the Farm open below it. */
export type ReceiptFarmState = {
  farmId: string;
  farm: Farm | null;
  disabled: boolean;
};

type Props = {
  farmId: string;
  productId?: string;
  /** Tells the screen's Farm section which Farm is open and whether it may change. */
  onFarmState?: (state: ReceiptFarmState) => void;
};

/** Supply entry for one Farm, opened from the stock screens. */
export function FarmBulkSupply(props: Props) {
  const { revision } = useFarmAccess();
  return <BulkSupplyScreen key={`${props.farmId}:${revision}`} {...props} />;
}

function BulkSupplyScreen({ farmId, productId, onFarmState }: Props) {
  const { locale, t } = useAdminI18n();
  const vi = locale === "vi";
  const s = stockLedgerCopy(locale);
  const client = useQueryClient();
  const currentSession = useIsAdminQueryScopeCurrent();
  const router = useRouter();
  const params = useSearchParams();
  const access = useFarmAccess();
  // Stock opens unfiltered: the Farm chosen here is not a filter the user set there.
  const stockHref = stockListHref();
  // Back on the batches tab in the period it was opened from, where the new batch shows.
  const period = readStockReceiptPeriod(params);
  const returnHref = productId
    ? stockProductHref(productId, { tab: "batches", farmId, period })
    : stockHref;
  const [appliedSearch, setSearch] = useState<string>();
  const [page, setPage] = useState(1);
  // A long product list narrows faster by category; read categories once the filter opens.
  const [categoryId, setCategoryId] = useState("");
  const filters = useListFilterDraft({ categoryId });
  const [categoriesRequested, setCategoriesRequested] = useState(false);
  const draftKey = farmBulkDraftKey(farmId);
  const { data: cachedDraft } = useQuery<FarmBulkSupplyDraft>({
    queryKey: draftKey,
    queryFn: skipToken,
    gcTime: Infinity,
  });
  const [emptyDraft] = useState(emptyFarmBulkSupplyDraft);
  const draft = cachedDraft ?? emptyDraft;
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const usable = currentSession() && !access.error && !isFarmGone(client, farmId);
  const farmQuery = useQuery({
    queryKey: farmDetailKey(farmId),
    queryFn: async ({ signal }) => {
      const before = captureFarmDetail(client, farmId);
      const row = await getFarm(farmId, signal);
      if (signal.aborted || !currentSession() || isFarmGone(client, farmId))
        throw new CancelledError();
      return farmDetailRead(row, before);
    },
    enabled: usable,
    structuralSharing: shareFarmDetail,
    refetchOnMount: (query) => farmDetailNeedsRead(query.state),
  });
  const snapshot =
    usable && !farmAccessDenied(farmQuery.error) && !farmNotFound(farmQuery.error)
      ? farmQuery.data
      : undefined;
  const shortcut = useQuery({
    queryKey: [...farmSupplyKey(farmId), "source", productId ?? ""],
    queryFn: productId ? ({ signal }) => getFarmProduct(farmId, productId, signal) : skipToken,
    // Read alongside the Farm, not after it: the product list waits for both.
    enabled: usable && Boolean(productId) && appliedSearch === undefined,
  });
  const search =
    appliedSearch ?? (shortcut.data?.capabilities.can_create_batch ? shortcut.data.sku : "");
  // Opened for one product the Farm cannot take stock of (removed, or never linked):
  // say so instead of listing the Farm's other products as if they were that one.
  const shortcutBlocked =
    Boolean(productId) &&
    appliedSearch === undefined &&
    (shortcut.data
      ? !shortcut.data.capabilities.can_create_batch
      : (shortcut.error as ClientApiError | null)?.status === 404);
  const products = useQuery({
    queryKey: [
      ...farmSupplyKey(farmId),
      "eligible",
      "supplying",
      "active",
      search,
      categoryId,
      page,
    ],
    queryFn: ({ signal }) =>
      listFarmProducts(
        farmId,
        {
          supplyStatus: "supplying",
          productStatus: "active",
          page,
          search,
          ...(categoryId ? { category_id: categoryId } : {}),
        },
        signal,
      ),
    enabled:
      Boolean(snapshot) &&
      !shortcutBlocked &&
      (!productId || appliedSearch !== undefined || !shortcut.isPending),
  });
  const categories = useQuery({
    ...farmProductCategoriesQuery(farmId),
    enabled: Boolean(snapshot) && (categoriesRequested || Boolean(categoryId)),
  });
  const accessCause = [farmQuery.error, shortcut.error, products.error].find(farmAccessDenied);
  const farm = accessCause ? undefined : snapshot;
  const missingFarm = farmNotFound(farmQuery.error);
  useEffect(() => {
    if (missingFarm && currentSession())
      client.removeQueries({ queryKey: farmBulkDraftKey(farmId), exact: true });
  }, [client, currentSession, farmId, missingFarm]);
  useEffect(() => {
    if (accessCause && currentSession()) retireFarmAccess(client, accessCause);
  }, [accessCause, client, currentSession]);
  const submission = useFarmSupplySubmission({
    farmId,
    draft,
    // Applying a reviewed source goes through the same guards as typing.
    setDraft: editDraft,
    onSaved: () => router.replace(returnHref),
  });
  const { write, reviewing } = submission;

  const lastPage = products.data
    ? Math.max(1, Math.ceil(products.data.meta.total / products.data.meta.page_size))
    : page;
  useEffect(() => {
    if (!products.error && page > lastPage) setPage(lastPage);
  }, [lastPage, page, products.error]);

  function editDraft(next: FarmBulkSupplyDraft) {
    const currentAccess = farmAccess(client);
    if (
      !usable ||
      !currentSession() ||
      accessCause ||
      missingFarm ||
      currentAccess.error ||
      currentAccess.revision !== access.revision ||
      isFarmGone(client, farmId) ||
      write.locked ||
      write.confirmedIntent ||
      reviewing ||
      farmBulkBlocksWrite(client, farmId)
    )
      return;
    client.setQueryData(draftKey, next);
    if (write.failure?.kind === "rejected") write.resetFailure();
  }

  function discard() {
    if (write.locked || farmBulkBlocksWrite(client, farmId)) return;
    client.removeQueries({ queryKey: draftKey, exact: true });
    write.resetFailure();
    router.replace(returnHref);
  }

  function cancel() {
    if (write.locked || farmBulkBlocksWrite(client, farmId)) return;
    const current = client.getQueryData<FarmBulkSupplyDraft>(draftKey) ?? emptyDraft;
    if (
      Object.keys(current.items).length ||
      current.start_date !== emptyDraft.start_date ||
      current.end_date !== emptyDraft.end_date
    )
      setConfirmDiscard(true);
    else discard();
  }

  const data = products.data;
  const detailError = access.error ?? accessCause ?? farmQuery.error;
  const farmLocked = submission.locked;
  useEffect(() => {
    onFarmState?.({ farmId, farm: farm ?? null, disabled: farmLocked });
  }, [farm, farmId, farmLocked, onFarmState]);

  if (!currentSession()) return null;
  return (
    <>
      {/* While the Farm is read the form stays as it is once read, its products loading:
          changing Farm refills the list and keeps the period. A Farm found missing or out
          of reach retires its draft below. */}
      {detailError || (!farm && !farmQuery.isFetching) ? (
        <ListState
          empty={vi ? "Không tìm thấy trang trại" : "Farm not found"}
          error={detailError ? requestErrorMessage(detailError, t) : ""}
          hasData={false}
          isEmpty={!farm}
          loading={farmQuery.isFetching && !detailError}
          loadingLabel={vi ? "Đang tải trang trại" : "Loading farm"}
          retryLabel={vi ? "Thử lại" : "Try again"}
          onRetry={() => {
            if (access.error) retryFarmAccess(client);
            else void farmQuery.refetch();
          }}
        />
      ) : farm && shortcutBlocked ? (
        <Alert color="warning" role="status">
          <Stack gap="sm" align="flex-start">
            <Text size="sm">
              {shortcut.data
                ? (vi
                    ? "{product} không còn được {farm} cung cấp nên không nhập hàng được."
                    : "{farm} no longer supplies {product}, so stock cannot be received for it."
                  )
                    .replace("{product}", vi ? shortcut.data.name_vi : shortcut.data.name_en)
                    .replace("{farm}", vi ? farm.name_vi : farm.name_en)
                : vi
                  ? "Trang trại này không cung cấp sản phẩm đã chọn nên không nhập hàng được."
                  : "This Farm does not supply the chosen product, so stock cannot be received for it."}
            </Text>
            <Button variant="default" onClick={() => router.replace(returnHref)}>
              {vi ? "Quay lại kho" : "Back to stock"}
            </Button>
          </Stack>
        </Alert>
      ) : (
        <FarmSupplyForm
          locale={locale}
          draft={draft}
          onDraftChange={editDraft}
          products={data?.data.map(farmBulkSupplyProduct)}
          remaining={(product) => product.available_quantity}
          submitLabel={s.receiptSave}
          loading={products.isPending}
          refreshing={products.isFetching && !products.isPending}
          error={products.error ? requestErrorMessage(products.error, t) : undefined}
          onRetry={() => {
            void products.refetch();
          }}
          search={search}
          filterPopover={{
            label: t.users.filter,
            activeCount: categoryId ? 1 : 0,
            onOpen: () => {
              filters.reset();
              setCategoriesRequested(true);
            },
            onDismiss: filters.reset,
            clearLabel: t.common.clearFilters,
            clearDisabled: !categoryId && !filters.draft.categoryId,
            onClear: () => {
              filters.setDraft({ categoryId: "" });
              if (categoryId) {
                setCategoryId("");
                setPage(1);
              }
            },
            apply: {
              label: t.users.applyFilters,
              disabled: !filters.changed,
              onApply: () => {
                setCategoryId(filters.draft.categoryId);
                setPage(1);
              },
            },
            children: (
              <FarmProductCategoryFilter
                categories={categories.data ?? []}
                value={filters.draft.categoryId}
                onChange={(value) => filters.setDraft({ categoryId: value ?? "" })}
                pending={categories.isPending}
                fetching={categories.isFetching}
                disabled={!categories.isSuccess || categories.isFetching}
                error={categories.error ? requestErrorMessage(categories.error, t) : undefined}
              />
            ),
          }}
          onSearch={(value) => {
            const normalized = normalizeFarmSupplySearch(value);
            if (normalized === search && page === 1) void products.refetch();
            else {
              setSearch(normalized);
              setPage(1);
            }
          }}
          pagination={
            data && {
              page,
              pageSize: data.meta.page_size,
              total: data.meta.total,
              onChange: setPage,
            }
          }
          locked={farmLocked}
          submitDisabled={submission.submitBlocked || Boolean(products.error) || products.isPending}
          cancelDisabled={write.locked}
          submitting={write.pending}
          errors={submission.errors}
          review={submission.recovery}
          onSubmit={(input) => {
            if (!products.error) submission.submit(input);
          }}
          onCancel={cancel}
        />
      )}
      {confirmDiscard && usable && !accessCause && (
        <ConfirmationDialog
          title={vi ? "Bỏ bản nhập nguồn cung?" : "Discard supply draft?"}
          cancelLabel={vi ? "Tiếp tục chỉnh sửa" : "Keep editing"}
          confirmLabel={vi ? "Bỏ bản nhập" : "Discard draft"}
          busyLabel={vi ? "Đang hủy" : "Discarding"}
          busy={false}
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={discard}
        >
          <Text>
            {vi
              ? "Số lượng và thời gian chưa lưu sẽ bị xóa."
              : "Unsaved quantities and dates will be removed."}
          </Text>
        </ConfirmationDialog>
      )}
    </>
  );
}
