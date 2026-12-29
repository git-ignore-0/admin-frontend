import { notFound } from "next/navigation";

import { StoreOrderCreate } from "@/components/store-order-create";
import { StoreOrderDuplicate } from "@/components/store-order-duplicate";
import { getAdminLocale } from "@/lib/admin-locale";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { publicFeOrigin } from "@/lib/config";
import { storeOrdersCopy } from "@/lib/store-orders-copy";

export async function generateMetadata() {
  return { title: storeOrdersCopy(await getAdminLocale()).createOrder };
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ duplicate?: string | string[] }>;
}) {
  const { duplicate } = await searchParams;
  if (duplicate === undefined) return <StoreOrderCreate publicOrigin={publicFeOrigin()} />;
  if (typeof duplicate !== "string" || !UUID_PATH_SEGMENT.test(duplicate)) notFound();
  const sourceOrderId = duplicate.toLowerCase();
  return (
    <StoreOrderDuplicate
      key={sourceOrderId}
      sourceOrderId={sourceOrderId}
      publicOrigin={publicFeOrigin()}
    />
  );
}
