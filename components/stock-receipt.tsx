"use client";

import { useSearchParams } from "next/navigation";
import { Stack } from "@mantine/core";
import { useMemo, useState } from "react";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FarmBulkSupply, type ReceiptFarmState } from "@/components/farm-bulk-supply";
import { PageHeading } from "@/components/page-heading";
import { StockReceiptFarm, StockReceiptFormPlaceholder } from "@/components/stock-receipt-farm";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  STOCK_RECEIPT_PATH,
  readStockFarm,
  readStockReceiptProduct,
  stockListHref,
} from "@/lib/stock-ledger-navigation";

/**
 * Receive stock on one screen: the Farm section on top, its supply form below once chosen.
 * The Farm section stays mounted when the Farm changes; only the form below starts over.
 */
export function StockReceipt() {
  const { locale, t } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const search = useSearchParams();
  const farmId = readStockFarm(search);
  const productId = readStockReceiptProduct(search);
  const [farmState, setFarmState] = useState<ReceiptFarmState>();
  // Only what the open Farm's form reported; a Farm just chosen is not read yet.
  const open = farmId && farmState?.farmId === farmId ? farmState : undefined;
  const crumbs = useMemo(
    () => [{ label: t.common.stock, href: stockListHref() }, { label: s.receiptTitle }],
    [s.receiptTitle, t.common.stock],
  );
  return (
    <>
      <AdminBreadcrumbForRoute
        pathname={STOCK_RECEIPT_PATH}
        search={search?.toString() ?? ""}
        items={crumbs}
      />
      <PageHeading title={s.receiptTitle} visuallyHiddenTitle />
      <Stack gap="md" miw={0}>
        <StockReceiptFarm
          farmId={farmId}
          productId={productId}
          // The open Farm's form reads the Farm; the field does not read it again.
          selectedFarm={farmId ? (open?.farm ?? null) : undefined}
          disabled={open?.disabled}
        />
        {farmId ? (
          // It starts over for each Farm by itself.
          <FarmBulkSupply farmId={farmId} productId={productId} onFarmState={setFarmState} />
        ) : (
          <StockReceiptFormPlaceholder />
        )}
      </Stack>
    </>
  );
}
