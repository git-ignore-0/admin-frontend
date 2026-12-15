import { StoreOrderDetail } from "@/components/store-order-detail";
import { publicFeOrigin } from "@/lib/config";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") query.set(name, value);
    else if (value) for (const entry of value) query.append(name, entry);
  }
  return (
    <StoreOrderDetail orderId={id} listSearch={query.toString()} publicOrigin={publicFeOrigin()} />
  );
}
