import { fireEvent, screen } from "@testing-library/react";
import { vi } from "vitest";

import { getFarm, listFarms } from "@/lib/farms-api";
import { listStockLedger } from "@/lib/stock-ledger-api";
import type { Farm, FarmProductDetail } from "@/lib/types";

/*
 * One product and its Farms, for the stock receipt dialog and the receipt screen. The test
 * files mock `@/lib/farms-api` and `@/lib/stock-ledger-api`; these helpers fill those mocks.
 */

export const productId = "aaaaaaaa-1234-4567-8934-123456789abc";
export const farmA = "bbbbbbbb-1234-4567-8934-123456789abc";
export const farmB = "cccccccc-1234-4567-8934-123456789abc";
export const farmGone = "dddddddd-1234-4567-8934-123456789abc";

export function farm(id: string, name: string, supplying = true) {
  return { id, name_vi: name, name_en: name, supplying, stock: 3 };
}

export function ledger(farms: ReturnType<typeof farm>[]) {
  vi.mocked(listStockLedger).mockResolvedValue({
    data: [],
    meta: {
      page: 1,
      page_size: 30,
      total: 0,
      summary: {
        product: { id: productId, name_vi: "Cải", name_en: "Greens", sku: "CAI" },
        totals: [],
        farms,
      },
    },
  } as unknown as Awaited<ReturnType<typeof listStockLedger>>);
}

export function source(farmId: string, canCreate = true) {
  return {
    id: `link-${farmId}`,
    farm_id: farmId,
    product_id: productId,
    version: 4,
    sale_mode: "unit",
    sku: "CAI",
    name_vi: "Cải",
    name_en: "Greens",
    unit_size: "1",
    unit_label_vi: "bó",
    unit_label_en: "bunch",
    available_quantity: 0,
    supply_status: "supplying",
    product_status: "active",
    capabilities: { can_create_batch: canCreate },
  } as unknown as FarmProductDetail;
}

/** Farm search offers these Farms; the new one is Farm B. */
export function farmSearch(...farms: Farm[]) {
  vi.mocked(listFarms).mockResolvedValue({
    data: farms,
    meta: { page: 1, page_size: 20, total: farms.length },
  } as Awaited<ReturnType<typeof listFarms>>);
  vi.mocked(getFarm).mockImplementation(async (id) => farms.find((item) => item.id === id) as Farm);
}

export const newFarm = { id: farmB, name_vi: "Farm New", name_en: "Farm New" } as Farm;

/** The Farm field: a select, as on the receipt screen. */
export const farmField = () => screen.findByRole("combobox", { name: "Farm" });

export async function chooseFarm(name: string) {
  fireEvent.click(await farmField());
  fireEvent.click(await screen.findByRole("option", { name }));
}
