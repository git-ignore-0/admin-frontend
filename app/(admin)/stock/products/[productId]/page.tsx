import { notFound } from "next/navigation";

import { StockProductDetail } from "@/components/stock-product-detail";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { getAdminLocale } from "@/lib/admin-locale";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";

export async function generateMetadata() {
  return { title: stockLedgerCopy(await getAdminLocale()).productStock };
}

export default async function StockProductPage({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  const { productId } = await params;
  if (!UUID_PATH_SEGMENT.test(productId)) notFound();
  return <StockProductDetail productId={productId.toLowerCase()} />;
}
