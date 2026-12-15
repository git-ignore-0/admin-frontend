"use client";

import { Paper, Stack } from "@mantine/core";
import { useRouter, useSearchParams } from "next/navigation";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { StockFarmSelect } from "@/components/stock-farm-select";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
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
  const router = useRouter();
  const period = readStockReceiptPeriod(useSearchParams());
  return (
    <Paper component="section" aria-label={s.farm} p="md" miw={0}>
      <Stack gap="xs" maw={420}>
        <StockFarmSelect
          clearable={false}
          label={s.farm}
          placeholder={s.chooseFarm}
          value={farmId}
          selectedFarm={selectedFarm}
          disabled={disabled}
          onChange={(id) => {
            if (id && id !== farmId)
              router.replace(stockReceiptHref({ farmId: id, productId, period }));
          }}
        />
      </Stack>
    </Paper>
  );
}
