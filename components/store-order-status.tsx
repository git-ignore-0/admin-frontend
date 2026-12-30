"use client";

import { Badge } from "@mantine/core";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { Status } from "@/components/nfv-controls";
import { storeOrdersCopy, storeOrderStatusLabel } from "@/lib/store-orders-copy";
import type { StoreOrder } from "@/lib/types";

export function StoreOrderStatusBadge({
  order,
}: {
  order: Pick<
    StoreOrder,
    "status" | "csa" | "payment_status" | "return_request" | "partially_returned"
  >;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const status = order.status;
  return (
    <>
      <Status
        domain="order"
        className="store-order-status"
        status={status}
        label={storeOrderStatusLabel(status, locale)}
      />
      {order.return_request?.status === "pending" && (
        <Badge color="yellow">{c.returnPending}</Badge>
      )}
      {order.partially_returned && <Badge color="neutral">{c.returnPartly}</Badge>}
    </>
  );
}
