"use client";

import { Paper, Stack } from "@mantine/core";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { FarmSupplyForm } from "@/components/farm-bulk-supply-form";
import { ProductFarmPicker, useProductFarms } from "@/components/product-farm-picker";
import { StockFarmSelect } from "@/components/stock-farm-select";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  carryFarmBulkPeriod,
  emptyFarmBulkSupplyDraft,
  type FarmBulkSupplyProduct,
} from "@/lib/farm-bulk-draft";
import { readStockReceiptPeriod, stockReceiptHref } from "@/lib/stock-ledger-navigation";
import type { Farm } from "@/lib/types";

/**
 * The receipt screen's first section, the same before and after a Farm is chosen,
 * so choosing one only fills in the form below it.
 */
export function StockReceiptFarm({
  farmId,
  productId,
  selectedFarm,
  disabled,
}: {
  farmId?: string;
  productId?: string;
  selectedFarm?: Pick<Farm, "name_vi" | "name_en"> | null;
  disabled?: boolean;
}) {
  const { locale } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const period = readStockReceiptPeriod(useSearchParams());
  const client = useQueryClient();
  const currentSession = useIsAdminQueryScopeCurrent();
  function choose(id: string | null) {
    if (!id || id.toLowerCase() === farmId?.toLowerCase() || !currentSession()) return;
    // The supply period belongs to the screen, not the Farm: the next Farm's draft takes it.
    if (farmId) carryFarmBulkPeriod(client, farmId, id);
    // Only the address changes, as on the list screens: a router navigation would read the
    // page from the server again and show the route's loading screen in place of the form.
    window.history.replaceState(null, "", stockReceiptHref({ farmId: id, productId, period }));
  }
  return (
    <Paper component="section" aria-label={s.farm} p="md" miw={0}>
      {/* One product: its select keeps this width, with the add button beside it. */}
      <Stack gap="xs" maw={productId ? undefined : 420}>
        {productId ? (
          // Opened for one product: only the Farms supplying it, as on an order line.
          <ProductFarms
            productId={productId}
            farmId={farmId}
            disabled={disabled}
            onChange={choose}
          />
        ) : (
          <StockFarmSelect
            clearable={false}
            label={s.farm}
            placeholder={s.chooseFarm}
            value={farmId}
            selectedFarm={selectedFarm}
            disabled={disabled}
            onChange={choose}
          />
        )}
      </Stack>
    </Paper>
  );
}

function ProductFarms({
  productId,
  farmId,
  disabled,
  onChange,
}: {
  productId: string;
  farmId?: string;
  disabled?: boolean;
  onChange: (farmId: string) => void;
}) {
  const productFarms = useProductFarms(productId);
  // The first Farm supplying the product is chosen at once, as in the order line's dialog.
  const first = !farmId ? productFarms.farms[0]?.id : undefined;
  const chosen = useRef(false);
  useEffect(() => {
    if (!first || disabled || chosen.current) return;
    chosen.current = true;
    onChange(first);
  }, [first, disabled, onChange]);
  return (
    <ProductFarmPicker
      productId={productId}
      productFarms={productFarms}
      value={farmId}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

/** The supply form with nothing to edit before a Farm is chosen, in the shape it then has. */
export function StockReceiptFormPlaceholder() {
  const { locale } = useAdminI18n();
  const s = stockLedgerCopy(locale);
  const [emptyDraft] = useState(emptyFarmBulkSupplyDraft);
  return (
    <FarmSupplyForm<FarmBulkSupplyProduct>
      locale={locale}
      draft={emptyDraft}
      onDraftChange={() => undefined}
      products={[]}
      remaining={() => 0}
      emptyLabel={s.receiptFarmHint}
      search=""
      onSearch={() => undefined}
      locked
      submitDisabled
      submitLabel={s.receiptSave}
      onSubmit={() => undefined}
    />
  );
}
