import { notFound, redirect } from "next/navigation";

import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import {
  readFarmRouteSearch,
  readFarmSupplyProduct,
  type FarmRouteSearch,
} from "@/lib/farm-navigation";
import { stockReceiptHref } from "@/lib/stock-ledger-navigation";

/** Supply entry moved to the stock screens; old links keep working. */
export default async function FarmBulkSupplyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<FarmRouteSearch>;
}) {
  const { id } = await params;
  if (!UUID_PATH_SEGMENT.test(id)) notFound();
  redirect(
    stockReceiptHref({
      farmId: id.toLowerCase(),
      productId: readFarmSupplyProduct(readFarmRouteSearch(await searchParams)),
    }),
  );
}
