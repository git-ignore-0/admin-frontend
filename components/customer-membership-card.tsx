"use client";

import { Box, Group, Paper, Stack, Text, Title } from "@mantine/core";

import { csaMembershipHref, type CustomerListContext } from "@/lib/csa-customers-query";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { MembershipStatusBadge } from "@/components/membership-status-badge";
import { formatAdminDate, membershipLastReceiptDate } from "@/lib/admin-date";
import type { AdminDictionary } from "@/lib/admin-i18n";
import type { AdminMembership } from "@/lib/types";
import styles from "./customer-membership-card.module.css";

export function CustomerMembershipCard({
  item,
  t,
  context,
}: {
  item: AdminMembership;
  t: AdminDictionary;
  context: CustomerListContext;
}) {
  const originalLastReceipt = membershipLastReceiptDate(item.end_date);
  const dates = [
    [t.memberships.startDate, item.start_date],
    [t.memberships.lastReceiptDate, originalLastReceipt],
    ...(item.extension_end_date && item.extension_end_date !== originalLastReceipt
      ? [[t.memberships.extensionEndDate, item.extension_end_date]]
      : []),
  ];

  return (
    <Paper
      component={AdminNavigationLink}
      href={csaMembershipHref(context, item.id)}
      className={`mantine-focus-auto ${styles.link}`}
      display="block"
      withBorder
      p="sm"
      miw={0}
    >
      <Stack gap="xs">
        <Group justify="space-between" align="flex-start">
          <Title order={3} size="md" fw={600} style={{ overflowWrap: "anywhere" }}>
            {item.package_name}
          </Title>
          <MembershipStatusBadge status={item.status} />
        </Group>
        <Group component="dl" m={0} gap="md">
          {dates.map(([label, date]) => (
            <Box key={label}>
              <Text component="dt" size="sm" c="dimmed">
                {label}
              </Text>
              <Text component="dd" size="md" m={0}>
                {formatAdminDate(date)}
              </Text>
            </Box>
          ))}
        </Group>
      </Stack>
    </Paper>
  );
}
