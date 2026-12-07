"use client";

import { Anchor, List, Text } from "@mantine/core";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { LockReasonList } from "@/components/lock-disclosure";
import { farmsCopy } from "@/lib/farms-copy";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import { stockProductHref } from "@/lib/stock-ledger-navigation";
import type { FarmDeleteReason } from "@/lib/types";

export function FarmDeleteReasons({
  farmId,
  reasons,
}: {
  farmId: string;
  reasons: FarmDeleteReason[];
}) {
  const { locale } = useAdminI18n();
  const c = farmsCopy(locale);
  if (!reasons.length) return null;
  return (
    <LockReasonList>
      {reasons.map((reason) => {
        if (reason.code === "stock_reserved")
          return <List.Item key={reason.code}>{c.deleteReasons.stock_reserved}</List.Item>;
        const label = !("name_vi" in reason)
          ? reason.label
          : (locale === "vi"
              ? reason.name_vi || reason.name_en
              : reason.name_en || reason.name_vi) || reason.label;
        const href =
          reason.code === "store_order"
            ? `/store-orders/${reason.id}`
            : reason.code === "farm_supply_request"
              ? `/farm-supply-requests/${reason.id}`
              : stockProductHref(reason.id, { tab: "batches", farmId });
        return (
          <List.Item key={reason.code}>
            {c.deleteReasons[reason.code]}
            {" · "}
            {"deleted" in reason && reason.deleted ? (
              // A deleted order still blocks, as stock history, but cannot be opened.
              <Text component="span" size="sm">
                {stockLedgerCopy(locale).deletedOrder.replace("{code}", label)}
              </Text>
            ) : (
              <Anchor component={AdminNavigationLink} href={href} size="sm">
                {label}
              </Anchor>
            )}
          </List.Item>
        );
      })}
    </LockReasonList>
  );
}
