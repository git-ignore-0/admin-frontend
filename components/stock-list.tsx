"use client";

import { Button, Tabs } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { PageHeading } from "@/components/page-heading";
import { StockFarmSelect, farmName, stockFarmQuery } from "@/components/stock-farm-select";
import { StockHistoryPanel, type StockHistoryChange } from "@/components/stock-history-panel";
import { StockPeriodFilter } from "@/components/stock-period-filter";
import { StockLedgerPanel, type StockLedgerChange } from "@/components/stock-ledger-table";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  readStockFarm,
  readStockHistoryView,
  readStockLedgerView,
  readStockTab,
  stockListHref,
  stockProductHref,
  stockReceiptHref,
  withStockParams,
  type StockParams,
  type StockTab,
} from "@/lib/stock-ledger-navigation";

/** Stock of every product, optionally narrowed to one Farm. Filters live in the URL. */
export function StockList() {
  const { locale } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const router = useRouter();
  const search = useSearchParams();
  const tab = readStockTab(search);
  const farmId = readStockFarm(search);
  const view = readStockLedgerView(search);
  const period = { start: view.start, end: view.end };
  const current = stockListHref() + (search?.size ? `?${search}` : "");
  const go = useCallback(
    (values: StockParams) => router.push(withStockParams(current, values), { scroll: false }),
    [current, router],
  );
  const onLedgerChange = useCallback((change: StockLedgerChange) => go(change), [go]);
  const onHistoryChange = useCallback((change: StockHistoryChange) => go(change), [go]);
  const farm = useQuery({ ...stockFarmQuery(farmId ?? ""), enabled: Boolean(farmId) });
  const name = farm.data ? farmName(farm.data, locale) : undefined;
  const changeFarm = (id: string | null) => go({ farmId: id, page: 1, historyPage: 1 });
  const farmFilter = (
    <StockFarmSelect
      inPopover
      label={s.farm}
      value={farmId}
      selectedFarm={farm.data ?? null}
      unresolvedLabel={s.unresolvedFarm}
      onChange={changeFarm}
    />
  );
  return (
    <>
      <PageHeading title={s.stockListTitle} visuallyHiddenTitle />
      <StockPeriodFilter
        key={`${view.start}:${view.end}`}
        period={period}
        onChange={(next) => go({ period: next, page: 1, historyPage: 1 })}
      />
      <Tabs
        mt="md"
        value={tab}
        onChange={(value) => {
          if (value === "stock" || value === "history")
            // The period and Farm belong to the page; the type filter to the history tab.
            go({ tab: value as StockTab, types: null, historyPage: 1 });
        }}
      >
        <Tabs.List mb="md" aria-label={s.stockListTitle}>
          <Tabs.Tab value="stock" px="sm">
            {s.tabStock}
          </Tabs.Tab>
          <Tabs.Tab value="history" px="sm">
            {s.tabHistory}
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="stock">
          {tab === "stock" && (
            <StockLedgerPanel
              group="product"
              farmId={farmId}
              view={view}
              searchable
              farmFilter={farmFilter}
              primaryAction={
                <Button
                  component={AdminNavigationLink}
                  href={stockReceiptHref({ farmId })}
                  leftSection={<IconPlus size={16} aria-hidden />}
                >
                  {name ? s.receiveFor.replace("{name}", name) : s.receive}
                </Button>
              }
              onChange={onLedgerChange}
              historyHref={(types, row) =>
                stockProductHref(row?.product?.id ?? "", { tab: "history", period, farmId, types })
              }
              rowHref={(row) => stockProductHref(row.product?.id ?? "", { period })}
            />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="history">
          {tab === "history" && (
            <StockHistoryPanel
              farmId={farmId}
              view={readStockHistoryView(search)}
              farmFilter={farmFilter}
              onClearFarm={() => changeFarm(null)}
              onChange={onHistoryChange}
            />
          )}
        </Tabs.Panel>
      </Tabs>
    </>
  );
}
