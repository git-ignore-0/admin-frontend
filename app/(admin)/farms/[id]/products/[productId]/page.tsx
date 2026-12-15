import { notFound, redirect } from "next/navigation";

import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { stockProductHref } from "@/lib/stock-ledger-navigation";

/** Old Farm product links open the product's stock at that Farm. */
export default async function FarmSourcePage({
  params,
}: {
  params: Promise<{ id: string; productId: string }>;
}) {
  const { id, productId } = await params;
  if (!UUID_PATH_SEGMENT.test(id) || !UUID_PATH_SEGMENT.test(productId)) notFound();
  redirect(stockProductHref(productId.toLowerCase(), { tab: "batches", farmId: id.toLowerCase() }));
}
