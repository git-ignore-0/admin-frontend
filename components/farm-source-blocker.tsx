"use client";

import { Alert, Anchor, Group, Stack, Text } from "@mantine/core";

import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import type { CommerceSaleMode } from "@/lib/commerce-quantity";
import { farmsCopy, formatFarmSupplyShortfall } from "@/lib/farms-copy";
import type { FarmSourceBlocker } from "@/lib/types";

/** Why Core refused a supply change: open orders, a shortfall, or another rule. */
export function SourceBlocker({
  blocker,
  saleMode,
}: {
  blocker?: FarmSourceBlocker;
  saleMode?: CommerceSaleMode;
}) {
  const { locale } = useAdminI18n();
  const c = farmsCopy(locale);
  const { code, context } = blocker ?? {};
  if (code === "farm_product_has_open_allocations" && context && "orders" in context) {
    return (
      <Alert color="orange">
        <Stack gap="xs">
          <Text size="sm">{c.openAllocations}</Text>
          <Group gap="sm">
            {context.orders.map((order) => (
              <Anchor
                key={order.id}
                component={AdminNavigationLink}
                href={`/store-orders/${order.id}`}
                size="sm"
              >
                {order.reference_code}
              </Anchor>
            ))}
          </Group>
          {context.has_more && <Text size="sm">{c.moreOrders}</Text>}
        </Stack>
      </Alert>
    );
  }
  if (code === "farm_product_supply_shortfall" && context && "required_units" in context) {
    return <Alert color="orange">{formatFarmSupplyShortfall(context, locale, saleMode)}</Alert>;
  }
  return <Alert color="orange">{c.actionUnavailable}</Alert>;
}
