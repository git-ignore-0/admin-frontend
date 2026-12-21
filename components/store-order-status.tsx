"use client";

import { Badge } from "@mantine/core";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { Status } from "@/components/nfv-controls";
import { storeOrdersCopy, storeOrderStatusLabel } from "@/lib/store-orders-copy";
import type { StoreOrder } from "@/lib/types";

export function StoreOrderStatusBadge({
  order,
}: {
  order: Pick<StoreOrder, "status" | "csa" | "payment_status" | "return_request">;
}) {
  const { locale } = useAdminI18n();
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
        <Badge color="yellow">
          {storeOrdersCopy(locale).returnPending}
        </Badge>
      )}
    </>
  );
}
