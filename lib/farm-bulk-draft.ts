import type { QueryClient } from "@tanstack/react-query";

import { withCommerceLineModes } from "@/lib/commerce-contract";
import { farmBulkBlocksWrite, farmBulkDraftKey, isFarmGone } from "@/lib/farm-query";
import type { FarmBulkIntent } from "@/lib/farms-api";
import {
  emptyFarmSupplyDraft,
  type FarmSupplyDraft,
  type FarmSupplyInput,
  type FarmSupplyProduct,
} from "@/lib/farm-supply-form";
import type { FarmProduct } from "@/lib/types";

export type FarmBulkSupplyProduct = FarmSupplyProduct & {
  id: string;
  version: number;
  available_quantity: number;
};

export type FarmBulkSupplyDraft = FarmSupplyDraft<FarmBulkSupplyProduct>;
export type FarmBulkSupplyInput = Omit<FarmBulkIntent, "idempotency_key">;

export function emptyFarmBulkSupplyDraft(): FarmBulkSupplyDraft {
  return emptyFarmSupplyDraft();
}

/**
 * Give the next Farm's draft the period shown for the current one, keeping its own items,
 * so changing Farm on the receipt screen leaves the supply period as it is.
 */
export function carryFarmBulkPeriod(client: QueryClient, fromFarmId: string, toFarmId: string) {
  const from = client.getQueryData<FarmBulkSupplyDraft>(farmBulkDraftKey(fromFarmId));
  const to = client.getQueryData<FarmBulkSupplyDraft>(farmBulkDraftKey(toFarmId));
  // Neither was edited: both show the default period already. A draft the screen may not
  // edit (its save pending or unresolved, or the Farm gone) is left as it is.
  if ((!from && !to) || farmBulkBlocksWrite(client, toFarmId) || isFarmGone(client, toFarmId))
    return;
  const { start_date, end_date } = from ?? emptyFarmBulkSupplyDraft();
  client.setQueryData<FarmBulkSupplyDraft>(farmBulkDraftKey(toFarmId), {
    items: to?.items ?? {},
    start_date,
    end_date,
  });
}

export function farmBulkSupplyProduct(row: FarmProduct): FarmBulkSupplyProduct {
  return {
    id: row.id,
    sale_mode: row.sale_mode,
    product_id: row.product_id,
    sku: row.sku,
    name_vi: row.name_vi,
    name_en: row.name_en,
    unit_size: row.unit_size,
    unit_label_vi: row.unit_label_vi,
    unit_label_en: row.unit_label_en,
    version: row.version,
    available_quantity: row.available_quantity,
  };
}

export function farmBulkSupplyInput({
  items,
  ...dates
}: FarmSupplyInput<FarmBulkSupplyProduct>): FarmBulkSupplyInput {
  return {
    ...dates,
    items: withCommerceLineModes(
      items.map(({ product, quantity_units }) => ({
        product_id: product.product_id,
        expected_link_id: product.id,
        expected_version: product.version,
        quantity_units,
        ...(product.sale_mode && { sale_mode: product.sale_mode }),
      })),
    ),
  };
}
