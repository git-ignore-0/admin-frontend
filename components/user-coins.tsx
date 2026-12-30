"use client";

import { Table, Text } from "@mantine/core";
import { useState } from "react";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { UserDetailSection } from "@/components/user-detail-section";
import {
  UserDetailTable,
  userTableMeta,
  type UserTableNavigation,
} from "@/components/user-detail-table";
import { formatAdminDateTime } from "@/lib/admin-date";
import { useAdminUserCoins } from "@/lib/admin-users-query";
import { formatXu } from "@/lib/commerce-quantity";
import { formatStoreMoney } from "@/lib/store-orders";
import type { CoinHistoryMeta } from "@/lib/types";

/** A user's coins (xu), read-only: only orders and returns change them, in Core. */
export function UserCoinsSection({
  userId,
  navigationBlocked,
}: {
  userId: string;
  navigationBlocked: boolean;
}) {
  const { locale, t } = useAdminI18n();
  const copy = t.users.coins;
  const [navigation, setNavigation] = useState<UserTableNavigation<CoinHistoryMeta>>({ page: 1 });
  const query = useAdminUserCoins(userId, navigation.page);
  const numbers = new Intl.NumberFormat(locale);
  const balance = userTableMeta(query, navigation)?.balance;

  function kindLabel(kind: string) {
    return Object.hasOwn(copy.kinds, kind)
      ? copy.kinds[kind as keyof typeof copy.kinds]
      : copy.unknownKind;
  }

  return (
    <UserDetailSection title={copy.title}>
      <RecordDetailFields>
        <RecordDetailField label={copy.balance}>
          {balance !== undefined &&
            `${formatXu(String(balance), locale)} (= ${formatStoreMoney(String(balance), locale)})`}
        </RecordDetailField>
      </RecordDetailFields>
      <UserDetailTable
        query={query}
        navigation={navigation}
        onNavigate={setNavigation}
        navigationBlocked={navigationBlocked}
        label={copy.title}
        minWidth={560}
        loadingLabel={copy.loading}
        empty={copy.empty}
        columns={
          <>
            <Table.Th scope="col" w="40%">
              {copy.reason}
            </Table.Th>
            <Table.Th scope="col" ta="right">
              {copy.amount}
            </Table.Th>
            <Table.Th scope="col">{copy.actor}</Table.Th>
            <Table.Th scope="col">{t.points.date}</Table.Th>
          </>
        }
        renderRow={(item) => (
          <>
            <Table.Td>
              {kindLabel(item.kind)}
              {item.by_shop && ` ${copy.byShop}`}
              {" · "}
              {item.order.id && !navigationBlocked ? (
                <AdminNavigationLink href={`/store-orders/${encodeURIComponent(item.order.id)}`}>
                  {item.order.reference_code}
                </AdminNavigationLink>
              ) : (
                item.order.reference_code
              )}
            </Table.Td>
            <Table.Td ta="right" className={item.amount > 0 ? "credit-value" : "debit-value"}>
              {item.amount > 0 ? "+" : "−"}
              {numbers.format(Math.abs(item.amount))}
            </Table.Td>
            <Table.Td>{item.actor?.name ?? "—"}</Table.Td>
            <Table.Td>
              <Text component="time" dateTime={item.created_at} size="md">
                {formatAdminDateTime(item.created_at)}
              </Text>
            </Table.Td>
          </>
        )}
      />
    </UserDetailSection>
  );
}
