"use client";

import { useSearchParams } from "next/navigation";
import { Stack } from "@mantine/core";
import { useMemo, useState } from "react";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FarmBulkSupply } from "@/components/farm-bulk-supply";
import { FarmSupplyForm } from "@/components/farm-bulk-supply-form";
import { PageHeading } from "@/components/page-heading";
import { StockReceiptFarm } from "@/components/stock-receipt-farm";
import { emptyFarmBulkSupplyDraft, type FarmBulkSupplyProduct } from "@/lib/farm-bulk-draft";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  STOCK_RECEIPT_PATH,
  readStockFarm,
  readStockReceiptProduct,
  stockListHref,
} from "@/lib/stock-ledger-navigation";

/** Receive stock on one screen: the Farm section on top, its supply form below once chosen. */
export function StockReceipt() {
  const search = useSearchParams();
  const farmId = readStockFarm(search);
  const productId = readStockReceiptProduct(search);
  if (farmId) return <FarmBulkSupply key={farmId} farmId={farmId} productId={productId} />;
  return <ChooseFarm productId={productId} />;
}

function ChooseFarm({ productId }: { productId?: string }) {
  const { locale, t } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const search = useSearchParams();
  const [emptyDraft] = useState(emptyFarmBulkSupplyDraft);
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
        <StockReceiptFarm productId={productId} />
        {/* The same form as for a chosen Farm, waiting for one, so the screen never changes shape. */}
        <FarmSupplyForm<FarmBulkSupplyProduct>
          locale={locale}
          draft={emptyDraft}
          onDraftChange={() => undefined}
          products={[]}
          emptyLabel={s.receiptFarmHint}
          search=""
          onSearch={() => undefined}
          locked
          submitDisabled
          submitLabel={locale === "vi" ? "Lưu nguồn cung" : "Save supply"}
          onSubmit={() => undefined}
        />
      </Stack>
    </>
  );
}
