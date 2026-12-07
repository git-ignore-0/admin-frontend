"use client";

import { Button, Group, Select, Stack, Tabs, Text, Title } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DataListPaper } from "@/components/data-list-paper";
import { BatchToolbar } from "@/components/farm-stock-batches";
import { ListState } from "@/components/list-state";
import { ListToolbar, listFilterSelectProps } from "@/components/list-toolbar";
import { StockFarmBatches } from "@/components/stock-farm-batches";
import { StockPeriodFilter } from "@/components/stock-period-filter";
import { useToast } from "@/components/toast-provider";
import { farmName, stockFarmQuery } from "@/components/stock-farm-select";
import type { StockHistoryBadge } from "@/components/stock-history-list";
import { StockHistoryPanel, type StockHistoryChange } from "@/components/stock-history-panel";
import { StockLedgerPanel, type StockLedgerChange } from "@/components/stock-ledger-table";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { stockLedgerQuery } from "@/lib/stock-ledger-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  readStockFarm,
  readStockHistoryView,
  readStockLedgerView,
  readStockProductTab,
  stockListHref,
  stockProductHref,
  stockProductTabs,
  stockReceiptHref,
  withStockParams,
  type StockParams,
  type StockProductTab,
} from "@/lib/stock-ledger-navigation";

/**
 * Stock of one product. The ledger and history tabs cover every Farm unless
 * filtered; the batches tab works on one Farm, the first listed unless the URL
 * names one, and is where stock is received.
 * The period above the tabs applies to all three; a tab change keeps it and
 * resets the Farm and type filters.
 */
export function StockProductDetail({ productId }: { productId: string }) {
  const { locale, t } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const router = useRouter();
  const search = useSearchParams();
  const tab = readStockProductTab(search);
  const urlFarmId = readStockFarm(search);
  const view = readStockLedgerView(search);
  const period = { start: view.start, end: view.end };
  const base = stockProductHref(productId);
  const current = base + (search?.size ? `?${search}` : "");
  const go = useCallback(
    (values: StockParams) => router.push(withStockParams(current, values), { scroll: false }),
    [current, router],
  );
  const onLedgerChange = useCallback((change: StockLedgerChange) => go(change), [go]);
  const onHistoryChange = useCallback((change: StockHistoryChange) => go(change), [go]);

  // The ledger's own cache entry: it names the product and lists the supplying Farms.
  const ledger = useQuery({
    ...stockLedgerQuery({ ...view, group: "farm", productId }),
    placeholderData: keepPreviousData,
  });
  const denied = isProtectedDataError(ledger.error);
  const summary = denied ? undefined : ledger.data?.meta.summary;
  const product = summary?.product;
  const rows = denied ? [] : (ledger.data?.data ?? []).flatMap((row) => (row.farm ? [row] : []));
  // A Farm has a row per unit it received the product in; only the current unit holds stock.
  const farms = rows.filter(
    (row, index) => rows.findIndex((other) => other.farm?.id === row.farm?.id) === index,
  );
  const title = product ? (locale === "vi" ? product.name_vi : product.name_en) : s.productStock;
  const stockAt = (id: string) =>
    rows
      .filter((row) => row.farm?.id === id)
      .reduce((sum, row) => sum + row.sellable + row.reserved, 0);
  // Every Farm of the product, including one linked before its first batch. An older
  // Core lists only the Farms on this ledger page.
  const choices =
    summary?.farms ??
    farms.map((row) => ({ ...row.farm!, supplying: true, stock: stockAt(row.farm!.id) }));
  // The batches tab always shows one Farm; without one in the URL, the first listed.
  const selectedId = urlFarmId ?? (tab === "batches" ? choices[0]?.id : undefined);
  const selectedRow = choices.find((choice) => choice.id === selectedId);
  const farm = useQuery({
    ...stockFarmQuery(selectedId ?? ""),
    // Only a Farm the loaded ledger does not list needs its own read.
    enabled: Boolean(selectedId) && Boolean(ledger.data) && !selectedRow,
  });
  const selectedName = selectedRow
    ? farmName(selectedRow, locale)
    : farm.data
      ? farmName(farm.data, locale)
      : undefined;

  const stockHref = stockListHref({ period });
  const breadcrumbs = useMemo(
    () => [{ label: t.common.stock, href: stockHref }, { label: title }],
    [stockHref, t.common.stock, title],
  );
  const farmBadges: StockHistoryBadge[] = urlFarmId
    ? [
        {
          key: "farm",
          label: s.farmFilter.replace("{name}", selectedName ?? "…"),
          onRemove: () => go({ farmId: null, page: 1, historyPage: 1 }),
        },
      ]
    : [];
  const mode = product?.sale_mode;
  const quantity = (value: number) => formatCommerceQuantity(value, mode, locale);
  // The whole product; an older Core leaves only this page's rows to add up.
  const sellable = summary?.stock?.sellable ?? rows.reduce((sum, row) => sum + row.sellable, 0);
  const reserved = summary?.stock?.reserved ?? rows.reduce((sum, row) => sum + row.reserved, 0);
  const farmNames = choices.map((choice) => ({
    value: choice.id,
    label: farmName(choice, locale),
  }));
  const farmOptions = choices.map((choice) => ({
    value: choice.id,
    label: s.farmStockOption
      .replace("{name}", farmName(choice, locale))
      .replace("{count}", quantity(choice.stock)),
  }));
  // A Farm from the URL that Core does not list (an older Core) still shows by name.
  if (selectedId && !selectedRow && selectedName)
    farmOptions.unshift({ value: selectedId, label: selectedName });
  if (selectedId && !selectedRow && selectedName)
    farmNames.unshift({ value: selectedId, label: selectedName });
  const farmPicker = (
    <Select
      role="combobox"
      aria-label={s.chooseFarmForBatches}
      placeholder={s.chooseFarm}
      searchable
      allowDeselect={false}
      value={selectedId ?? null}
      data={farmOptions}
      onChange={(value) => {
        if (value && value !== selectedId) go({ farmId: value });
      }}
    />
  );
  // Ledger and history filter: every Farm by default.
  const farmFilter = (
    <Select
      {...listFilterSelectProps}
      role="combobox"
      label={s.farm}
      placeholder={s.allFarms}
      searchable
      clearable
      value={urlFarmId ?? null}
      data={farmNames}
      onChange={(value) => go({ farmId: value, page: 1, historyPage: 1 })}
    />
  );
  const toast = useToast();
  const receiveLabel = selectedName ? s.receiveFor.replace("{name}", selectedName) : s.receive;
  // A Farm that removed the product takes no new stock of it; Core would refuse it too.
  // The button stays, and says why in a toast rather than text the toolbar has no room for.
  const receive =
    selectedRow?.supplying === false ? (
      <Button
        leftSection={<IconPlus size={16} aria-hidden />}
        onClick={() =>
          toast(s.receiveRemoved.replace("{name}", farmName(selectedRow, locale)), "error")
        }
      >
        {receiveLabel}
      </Button>
    ) : (
      <Button
        component={AdminNavigationLink}
        href={stockReceiptHref({ farmId: selectedId, productId, period })}
        leftSection={<IconPlus size={16} aria-hidden />}
      >
        {receiveLabel}
      </Button>
    );
  const tabLabels: Record<StockProductTab, string> = {
    batches: s.tabBatches,
    ledger: s.tabLedger,
    history: s.tabHistory,
  };

  return (
    <>
      <AdminBreadcrumbForRoute
        pathname={base}
        search={search?.toString() ?? ""}
        items={breadcrumbs}
      />
      <Group component="header" gap="sm" align="flex-start" wrap="nowrap" mb="md">
        <Stack gap="xs" miw={0} flex={1}>
          <Title order={1} style={{ overflowWrap: "anywhere" }}>
            {title}
          </Title>
          {product && (
            <Text size="sm" c="dimmed">
              {product.sku} · {locale === "vi" ? product.unit_label_vi : product.unit_label_en}
              {farms.length > 0 &&
                ` · ${s.stockNow
                  .replace("{sellable}", quantity(sellable))
                  .replace("{reserved}", quantity(reserved))}`}
            </Text>
          )}
        </Stack>
      </Group>
      <StockPeriodFilter
        key={`${view.start}:${view.end}`}
        period={period}
        disabled={ledger.isFetching && !ledger.data}
        onChange={(next) => go({ period: next, page: 1, historyPage: 1 })}
      />
      <Tabs
        mt="md"
        value={tab}
        onChange={(value) => {
          if (stockProductTabs.includes(value as StockProductTab))
            go({
              tab: value as StockProductTab,
              farmId: null,
              types: null,
              page: 1,
              historyPage: 1,
            });
        }}
      >
        <Tabs.List mb="md" aria-label={s.productStock}>
          {stockProductTabs.map((value) => (
            <Tabs.Tab key={value} value={value} px="sm">
              {tabLabels[value]}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="ledger">
          {tab === "ledger" && (
            <StockLedgerPanel
              group="farm"
              productId={productId}
              farmId={urlFarmId}
              view={view}
              farmFilter={farmFilter}
              filterBadges={farmBadges}
              onChange={onLedgerChange}
              historyHref={(types, row) =>
                withStockParams(current, {
                  tab: "history",
                  period,
                  types,
                  farmId: row?.farm?.id ?? urlFarmId ?? null,
                  page: 1,
                  historyPage: 1,
                })
              }
              rowHref={(row) =>
                withStockParams(current, { tab: "batches", farmId: row.farm?.id ?? null })
              }
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="history">
          {tab === "history" && (
            <StockHistoryPanel
              productId={productId}
              farmId={urlFarmId}
              view={readStockHistoryView(search)}
              leadingBadges={farmBadges}
              filterPopover={{
                label: t.users.filter,
                activeCount: urlFarmId ? 1 : 0,
                clearLabel: t.common.clearFilters,
                clearDisabled: !urlFarmId,
                onClear: () => go({ farmId: null, historyPage: 1 }),
                children: farmFilter,
              }}
              onChange={onHistoryChange}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="batches">
          {tab === "batches" &&
            (selectedId ? (
              <StockFarmBatches
                farmId={selectedId}
                productId={productId}
                period={period}
                toolbarStart={farmPicker}
                primaryAction={receive}
              />
            ) : (
              <Stack gap="sm" miw={0}>
                <BatchToolbar start={farmPicker}>
                  <ListToolbar primaryAction={receive} />
                </BatchToolbar>
                <DataListPaper p="md">
                  <ListState
                    embedded
                    loading={ledger.isPending}
                    loadingLabel={s.loadingLedger}
                    hasData={Boolean(ledger.data)}
                    isEmpty={Boolean(ledger.data)}
                    empty={s.noProductFarms}
                    error={
                      ledger.error && !ledger.isFetching ? requestErrorMessage(ledger.error, t) : ""
                    }
                    onRetry={() => void ledger.refetch()}
                    retryLabel={t.common.retry}
                  />
                </DataListPaper>
              </Stack>
            ))}
        </Tabs.Panel>
      </Tabs>
    </>
  );
}
