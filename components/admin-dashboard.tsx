"use client";
import {
  ActionIcon,
  Anchor,
  Badge,
  Box,
  Group,
  Paper,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Title,
  Tooltip,
  UnstyledButton,
  VisuallyHidden,
} from "@mantine/core";
import {
  IconChevronRight,
  IconRefresh,
  IconShoppingBag,
  IconReceipt,
  IconUsers,
  IconLeaf,
  type Icon,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { roundRecordHref, csaRoundListPath } from "@/app/(admin)/csa-rounds/round-navigation";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { PageHeading } from "@/components/page-heading";
import { RecoveryAlert } from "@/components/recovery-alert";
import { useVietnamDay } from "@/components/use-vietnam-day";
import { fetchAdminDashboard, type AdminDashboard as Snapshot } from "@/lib/admin-dashboard";
import { dashboardCopy } from "@/lib/admin-dashboard-copy";
import { formatAdminDate, formatAdminDateTime } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { isProtectedDataError, requestErrorMessage } from "@/lib/client-error";
import { csaCustomerHref } from "@/lib/csa-customers-query";
import { csaPurchaseHref } from "@/lib/csa-purchase-navigation";
import { supplyRequestHref } from "@/lib/farm-supply-request-navigation";
import { STOCK_LIST_PATH, stockProductHref } from "@/lib/stock-ledger-navigation";
import { storeOrderListHref } from "@/lib/store-orders";
import classes from "./admin-dashboard.module.css";

const firstPage = { page: 1, search: "" };
const activeHref = csaCustomerHref({ ...firstPage, status: "active" });
const orderLinks = {
  pending_review: storeOrderListHref({ status: "pending_review" }),
  preparing: storeOrderListHref({ status: "preparing" }),
  pending_delivery: storeOrderListHref({ status: "pending_delivery" }),
  shipping: storeOrderListHref({ status: "shipping" }),
  delivered_unconfirmed: storeOrderListHref({ status: "delivered", paymentStatus: "unconfirmed" }),
  overdue: storeOrderListHref({ overdue: true }),
};
const kpiColumns = { base: 2, "54rem": 4 };
function money(amount: string, locale: AdminLocale) {
  return new Intl.NumberFormat(locale === "vi" ? "vi-VN" : "en-US", {
    style: "currency",
    currency: "VND",
    currencyDisplay: "narrowSymbol",
  }).format(BigInt(amount));
}

export function DashboardLoading() {
  const { t } = useAdminI18n();
  return (
    <Stack gap="md" className={classes.dashboard}>
      <VisuallyHidden role="status">{t.common.routeLoading}</VisuallyHidden>
      <Skeleton h={44} w="40%" />
      <SimpleGrid type="container" cols={kpiColumns}>
        {[1, 2, 3, 4].map((key) => (
          <Skeleton key={key} h={102} />
        ))}
      </SimpleGrid>
      <Box className={classes.columns}>
        {[1, 2, 3, 4].map((key) => (
          <Skeleton key={key} h={310} />
        ))}
      </Box>
    </Stack>
  );
}

function Kpi({
  label,
  value,
  icon: KpiIcon,
  href,
}: {
  label: string;
  value: string;
  icon: Icon;
  href?: string;
}) {
  const content = (
    <Stack gap="xs">
      <Group gap="xs" wrap="nowrap" c="dimmed">
        <KpiIcon className={classes.kpiIcon} size={18} color="var(--primary)" aria-hidden />
        <Text size="sm" fw={500} flex={1}>
          {label}
        </Text>
        {href && <IconChevronRight size={16} aria-hidden />}
      </Group>
      <Text className={classes.kpiValue} fw={700} lh={1.25}>
        {value}
      </Text>
    </Stack>
  );
  return href ? (
    <Paper component={AdminNavigationLink} href={href} withBorder className={classes.kpi}>
      {content}
    </Paper>
  ) : (
    <Paper withBorder className={classes.kpi}>
      {content}
    </Paper>
  );
}

function Section({
  title,
  link,
  href,
  children,
}: {
  title: string;
  link?: string;
  href?: string;
  children: ReactNode;
}) {
  return (
    <Paper component="section" p="md" withBorder>
      <Group justify="space-between" mb="xs" gap="xs">
        <Title order={2} size="h4">
          {title}
        </Title>
        {href && (
          <Anchor component={AdminNavigationLink} href={href} size="sm" fw={600}>
            {link}
          </Anchor>
        )}
      </Group>
      {children}
    </Paper>
  );
}
function Row({
  href,
  children,
  value,
  danger = false,
}: {
  href: string;
  children: ReactNode;
  value?: ReactNode;
  danger?: boolean;
}) {
  return (
    <Anchor
      component={AdminNavigationLink}
      href={href}
      className={classes.row}
      underline="never"
      c={danger ? "var(--danger)" : undefined}
    >
      <Box flex={1} miw={0}>
        {children}
      </Box>
      {value !== undefined && <strong>{value}</strong>}
      <IconChevronRight size={16} aria-hidden />
    </Anchor>
  );
}

function Receipts({ receipts }: { receipts: Snapshot["receipts"] }) {
  const { locale, t } = useAdminI18n();
  const c = dashboardCopy[locale];
  const [selected, setSelected] = useState<string | null>(null);
  if (!receipts)
    return (
      <Section title={c.week}>
        <Text size="sm" c="dimmed">
          {c.unavailable}
        </Text>
      </Section>
    );
  const max = receipts.days
    .flatMap((day) => [BigInt(day.store_vnd), BigInt(day.csa_vnd)])
    .reduce((a, b) => (a > b ? a : b), 1n);
  function bar(value: string, color: string) {
    const height = Number((BigInt(value) * 10000n) / max) / 100;
    return <Box className={classes.bar} bg={color} h={height + "%"} mih={value === "0" ? 0 : 2} />;
  }
  const store = "var(--primary)",
    csa = "var(--info)";
  return (
    <Section title={c.week}>
      <Stack gap="md">
        <Group gap="md">
          {[
            [t.common.storeCatalog, store],
            [t.common.csa, csa],
          ].map(([label, color]) => (
            <Group key={label} gap={6}>
              <Box w={10} h={10} bg={color} bdrs="xs" />
              <Text size="sm">{label}</Text>
            </Group>
          ))}
        </Group>
        <Group gap={0} wrap="nowrap">
          {receipts.days.map((day) => {
            const date = formatAdminDate(day.date);
            const label = `${date} · ${t.common.storeCatalog} ${money(day.store_vnd, locale)} · ${t.common.csa} ${money(day.csa_vnd, locale)}`;
            return (
              <Tooltip
                key={day.date}
                label={label}
                opened={selected === day.date}
                multiline
                maw="min(18rem, 90vw)"
                style={{ overflowWrap: "anywhere" }}
              >
                <UnstyledButton
                  aria-label={label}
                  className={classes.day}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setSelected(day.date);
                  }}
                  onPointerLeave={(event) => {
                    if (event.pointerType === "mouse") setSelected(null);
                  }}
                  onFocus={() => setSelected(day.date)}
                  onBlur={() => setSelected(null)}
                  onClick={(event) => {
                    event.currentTarget.focus();
                    setSelected(day.date);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setSelected(null);
                  }}
                >
                  <Box className={classes.plot}>
                    {bar(day.store_vnd, store)}
                    {bar(day.csa_vnd, csa)}
                  </Box>
                  <Text size="xs" c="dimmed" mt="xs">
                    {date.slice(0, 5)}
                  </Text>
                </UnstyledButton>
              </Tooltip>
            );
          })}
        </Group>
        <Text size="xs" c="dimmed">
          {c.beforeRefund}
        </Text>
      </Stack>
    </Section>
  );
}

function Overview({ data }: { data: Snapshot }) {
  const { locale, t } = useAdminI18n();
  const c = dashboardCopy[locale];
  const { orders, receipts, csa, stock } = data;
  const current = useVietnamDay() === data.today;
  const date = formatAdminDate(data.today);
  const number = new Intl.NumberFormat(locale === "vi" ? "vi-VN" : "en-US").format;
  return (
    <>
      <SimpleGrid type="container" cols={kpiColumns} spacing="md">
        <Kpi
          icon={IconShoppingBag}
          label={current ? c.todayOrders : `${t.common.storeOrders} · ${date}`}
          value={number(orders.today_count)}
        />
        <Kpi
          icon={IconReceipt}
          label={current ? c.todayReceipts : `${c.receipts} · ${date}`}
          value={receipts ? money(receipts.today_total_vnd, locale) : "—"}
        />
        <Kpi icon={IconLeaf} label={c.active} value={number(csa.active)} href={activeHref} />
        <Kpi icon={IconUsers} label={c.users} value={number(data.users.total)} href="/users" />
      </SimpleGrid>
      <Box className={classes.columns}>
        <Section title={t.common.storeOrders} href={storeOrderListHref({})} link={c.all}>
          {Object.entries(orderLinks).map(([key, href]) => {
            const field = key as keyof typeof orderLinks;
            return (
              <Row
                key={field}
                href={href}
                value={number(orders[field])}
                danger={field === "overdue" && orders.overdue > 0}
              >
                {c[field]}
              </Row>
            );
          })}
        </Section>
        <Receipts receipts={receipts} />
        <Section title={t.common.csa} href={csaRoundListPath} link={c.allRounds}>
          <Row
            href={csaPurchaseHref({ ...firstPage, status: "payment_confirmed" })}
            value={number(csa.purchase_pending_approval)}
          >
            {c.purchase}
          </Row>
          <Row href={activeHref} value={number(csa.active)}>
            {c.active}
          </Row>
          {(["scheduled", "frozen"] as const).map((status) => (
            <Row
              key={status}
              href={csaCustomerHref({ ...firstPage, status })}
              value={number(csa[status])}
            >
              {c[status]}
            </Row>
          ))}
          <Title order={3} size="sm" my="sm">
            {c.rounds}
          </Title>
          {!csa.rounds.length && (
            <Text c="dimmed" size="sm">
              {c.noRounds}
            </Text>
          )}
          {csa.rounds.map((round) => {
            const open = round.status === "open";
            return (
              <Row key={round.id} href={roundRecordHref(round.id, {})}>
                <Group gap="xs">
                  <Text fw={600} size="sm">
                    {round.name}
                  </Text>
                  <Badge variant="light" color={open ? "success" : "pending"}>
                    {open ? c.open : c.upcoming}
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed" mt={4}>
                  {c.delivery} {formatAdminDate(round.delivery_date)} · {open ? c.closes : c.opens}{" "}
                  {formatAdminDateTime(open ? round.closes_at : round.opens_at)}
                </Text>
              </Row>
            );
          })}
        </Section>
        <Section title={c.stock} href={STOCK_LIST_PATH} link={c.viewStock}>
          <Row
            href={supplyRequestHref({ ...firstPage, status: "pending" })}
            value={number(stock.pending_supply_requests)}
          >
            {c.supply}
          </Row>
          <Title order={3} size="sm" my="sm">
            {c.out}
          </Title>
          {!stock.out_of_stock_products.length && (
            <Text c="dimmed" size="sm">
              {c.noProducts}
            </Text>
          )}
          {stock.out_of_stock_products.map((product) => (
            <Row
              key={product.product_id}
              href={stockProductHref(product.product_id)}
              value={`${product.sellable} ${product.unit_label}`}
            >
              {product.name}
            </Row>
          ))}
        </Section>
      </Box>
    </>
  );
}
export function AdminDashboard() {
  const { locale, t } = useAdminI18n();
  const c = dashboardCopy[locale];
  const query = useQuery({
    queryKey: ["admin-dashboard", locale],
    queryFn: ({ signal }) => fetchAdminDashboard(locale, signal),
  });
  if (query.isPending) return <DashboardLoading />;
  const data = isProtectedDataError(query.error) ? undefined : query.data;
  const refresh = () => void query.refetch();
  const label = query.isFetching ? c.refreshing : c.refresh;
  return (
    <Stack gap="md" className={classes.dashboard}>
      <Group wrap="nowrap" justify="space-between">
        <PageHeading
          title={t.common.dashboard}
          bottomSpacing={0}
          description={
            data
              ? `${formatAdminDate(data.today)} · ${c.updated} ${formatAdminDateTime(data.as_of).slice(-5)}`
              : undefined
          }
        />
        {data && (
          <Tooltip label={label}>
            <ActionIcon
              size={44}
              variant="light"
              aria-label={label}
              loading={query.isFetching}
              onClick={refresh}
            >
              <IconRefresh size={20} />
            </ActionIcon>
          </Tooltip>
        )}
      </Group>
      {query.isError && (
        <RecoveryAlert
          message={requestErrorMessage(query.error, t)}
          retryLabel={t.common.retry}
          onRetry={refresh}
          loading={query.isFetching}
        />
      )}
      {data && <Overview data={data} />}
    </Stack>
  );
}
