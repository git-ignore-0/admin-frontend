"use client";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import type { ListFilterOptions } from "@/components/list-toolbar";
import { StockHistoryList, type StockHistoryBadge } from "@/components/stock-history-list";
import type { StockHistoryType, StockPeriod } from "@/lib/stock-ledger-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import type { StockHistoryView } from "@/lib/stock-ledger-navigation";

export type StockHistoryChange = Partial<{
  types: readonly StockHistoryType[] | null;
  period: StockPeriod;
  historyPage: number;
}>;

/**
 * Movement history narrowed by the screen's Farm, product and period.
 * The type filter from the URL shows as a removable badge after the caller's own.
 */
export function StockHistoryPanel({
  farmId,
  productId,
  view,
  leadingBadges = [],
  filterPopover,
  onChange,
  onAccessLost,
}: {
  farmId?: string;
  productId?: string;
  view: StockHistoryView;
  leadingBadges?: readonly StockHistoryBadge[];
  filterPopover?: ListFilterOptions;
  onChange: (change: StockHistoryChange) => void;
  onAccessLost?: (cause: unknown) => void;
}) {
  const { locale } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const badges = [...leadingBadges];
  if (view.types?.length) {
    badges.push({
      key: "types",
      label: view.types.map((type) => s.historyTypes[type]).join(", "),
      onRemove: () => onChange({ types: null, historyPage: 1 }),
    });
  }

  return (
    <StockHistoryList
      filter={{ farmId, productId, types: view.types, period: view.period, page: view.page }}
      columns={{ product: !productId, farm: !farmId }}
      badges={badges}
      filterPopover={filterPopover}
      onPage={(historyPage) => onChange({ historyPage })}
      onAccessLost={onAccessLost}
    />
  );
}
