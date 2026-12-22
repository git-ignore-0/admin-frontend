"use client";
import {
  Alert,
  Anchor,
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
  useMantineTheme,
} from "@mantine/core";
import {
  IconChevronRight,
  IconShoppingBag,
  IconReceipt,
  IconUsers,
  IconLeaf,
  type Icon,
} from "@tabler/icons-react";
import { useEffect, useState, type ReactNode } from "react";
import { roundRecordHref, csaRoundListPath } from "@/app/(admin)/csa-rounds/round-navigation";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { Section, Status } from "@/components/nfv-controls";
import { RefreshButton } from "@/components/refresh-button";
import { PageHeading } from "@/components/page-heading";
import { RecoveryAlert } from "@/components/recovery-alert";
import { useVietnamDay } from "@/components/use-vietnam-day";
import {
  DASHBOARD_ROUND_LIMIT,
  DASHBOARD_PRODUCT_LIMIT,
  type AdminDashboard as Snapshot,
} from "@/lib/admin-dashboard";
import { useAdminDashboard } from "@/lib/admin-dashboard-query";
import { dashboardCopy } from "@/lib/admin-dashboard-copy";
import { formatAdminDate, formatAdminDateTime } from "@/lib/admin-date";
import { formatCommerceMoney } from "@/lib/commerce-quantity";
import { storeOrderStatusLabel } from "@/lib/store-orders-copy";
import { csaRoundsCopy } from "@/lib/csa-rounds-copy";
import { requestErrorMessage } from "@/lib/client-error";
import { csaCustomerHref } from "@/lib/csa-customers-query";
import { csaPurchaseHref } from "@/lib/csa-purchase-navigation";
import { supplyRequestHref } from "@/lib/farm-supply-request-navigation";
import { stockListHref, stockProductHref } from "@/lib/stock-ledger-navigation";
import { storeOrderListHref } from "@/lib/store-orders";
import classes from "./admin-dashboard.module.css";

const firstPage = { page: 1, search: "" };
const activeHref = csaCustomerHref({ ...firstPage, status: "active" });
const orderStatuses = ["pending_review", "preparing", "pending_delivery", "shipping"] as const;
const kpiColumns = { base: 2, "54rem": 4 };
export function DashboardLoading() {
  const { t } = useAdminI18n();
  return (
    <Stack gap="md" className={classes.dashboard}>
      <VisuallyHidden role="status">{t.common.routeLoading}</VisuallyHidden>
      <Skeleton h={36} w="40%" />
      <SimpleGrid type="container" cols={kpiColumns}>
        {[1, 2, 3, 4].map((key) => (
          <Skeleton key={key} h={84} />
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
  caption,
  icon: KpiIcon,
  href,
}: {
  label: string;
  value: string;
  caption?: string;
  icon: Icon;
  href?: string;
}) {
  const { focusClassName } = useMantineTheme();
  const content = (
    <Stack gap="xs">
      <Group gap="xs" wrap="nowrap" c="dimmed">
        <KpiIcon className={classes.kpiIcon} size={18} aria-hidden />
        <Text size="sm" flex={1}>
          {label}
        </Text>
        {href && <IconChevronRight size={16} aria-hidden />}
      </Group>
      <Text className={classes.kpiValue} fw={600} lh={1.25}>
        {value}
      </Text>
      {caption && (
        <Text size="xs" c="dimmed">
          {caption}
        </Text>
      )}
    </Stack>
  );
  return href ? (
    <Paper
      component={AdminNavigationLink}
      href={href}
      withBorder
      className={`${classes.kpi} ${focusClassName}`}
    >
      {content}
    </Paper>
  ) : (
    <Paper withBorder className={classes.kpi}>
      {content}
    </Paper>
  );
}

function LinkedSection({
  title,
  link,
  href,
  children,
}: {
  title: string;
  link: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <Section
      compactTitle
      title={title}
      actions={
        <Anchor component={AdminNavigationLink} href={href} size="sm" fw={600}>
          {link}
        </Anchor>
      }
    >
      <Box>{children}</Box>
    </Section>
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
      size="md"
      c="var(--text)"
    >
      <Box flex={1} miw={0}>
        {children}
      </Box>
      {value !== undefined && (
        <Text
          component="span"
          size="md"
          className={classes.rowValue}
          fw={600}
          c={danger ? "var(--danger)" : undefined}
        >
          {value}
        </Text>
      )}
      <IconChevronRight size={16} color="var(--text-muted)" aria-hidden />
    </Anchor>
  );
}

function sumAmounts(amounts: string[]) {
  return amounts.reduce((total, amount) => total + BigInt(amount), 0n);
}

function Receipts({ receipts, asOf }: { receipts: Snapshot["receipts"]; asOf: string }) {
  const { locale, t } = useAdminI18n();
  const c = dashboardCopy[locale];
  const [selected, setSelected] = useState<{ asOf: string; date: string } | null>(null);
  const tooltipOpen = selected?.asOf === asOf;
  useEffect(() => {
    if (!tooltipOpen) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === "Escape") setSelected(null);
    }
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [tooltipOpen]);
  if (!receipts)
    return (
      <Section compactTitle title={c.week}>
        <Text size="sm" c="dimmed">
          {c.unavailable}
        </Text>
      </Section>
    );
  const max = receipts.days
    .flatMap((day) => [day.store_vnd, day.csa_vnd, day.store_refund_vnd].map(BigInt))
    .reduce((a, b) => (a > b ? a : b), 0n);
  if (max === 0n)
    return (
      <Section compactTitle title={c.week}>
        <Stack gap="xs">
          <Text fw={600}>{formatCommerceMoney("0", locale)}</Text>
          <Text size="sm">{c.zero}</Text>
          <Text size="xs" c="dimmed">
            {c.basis}
          </Text>
        </Stack>
      </Section>
    );
  function bar(value: string, color: string) {
    // Convert only the bounded ratio, keeping sub-pixel percentages for small receipts.
    const height = Number((BigInt(value) * 10n ** 15n) / max) / 1e13;
    return <Box className={classes.bar} bg={color} h={height + "%"} />;
  }
  const store = "var(--primary)",
    csa = "var(--info)",
    refund = "var(--danger)";
  const money = (amount: string | bigint) => formatCommerceMoney(String(amount), locale);
  const received = sumAmounts(receipts.days.flatMap((day) => [day.store_vnd, day.csa_vnd]));
  const refunded = sumAmounts(receipts.days.map((day) => day.store_refund_vnd));
  // Refunds can exceed receipts, and the money formatter takes unsigned amounts.
  const net = received - refunded;
  const totals = [
    `${c.received} ${money(received)}`,
    `${c.refunded} ${money(refunded)}`,
    `${c.net} ${net < 0n ? `−${money(-net)}` : money(net)}`,
  ].join(" · ");
  return (
    <Section compactTitle title={c.week}>
      <Stack gap="md">
        <Group gap="md">
          {[
            [t.common.storeCatalog, store],
            [t.common.csa, csa],
            [c.refunded, refund],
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
            const label = [
              date,
              `${t.common.storeCatalog} ${money(day.store_vnd)}`,
              `${t.common.csa} ${money(day.csa_vnd)}`,
              `${c.refunded} ${money(day.store_refund_vnd)}`,
            ].join(" · ");
            return (
              <Tooltip
                key={day.date}
                label={label}
                opened={tooltipOpen && selected.date === day.date}
                multiline
                maw="min(18rem, 90vw)"
                style={{ overflowWrap: "anywhere" }}
              >
                <UnstyledButton
                  aria-label={label}
                  className={classes.day}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setSelected({ asOf, date: day.date });
                  }}
                  onPointerLeave={(event) => {
                    if (event.pointerType === "mouse") setSelected(null);
                  }}
                  onFocus={() => setSelected({ asOf, date: day.date })}
                  onBlur={() => setSelected(null)}
                  onClick={(event) => {
                    event.currentTarget.focus();
                    setSelected({ asOf, date: day.date });
                  }}
                >
                  <Box className={classes.plot}>
                    {bar(day.store_vnd, store)}
                    {bar(day.csa_vnd, csa)}
                    {bar(day.store_refund_vnd, refund)}
                  </Box>
                  <Text size="xs" c="dimmed" mt="xs">
                    {date.slice(0, 5)}
                  </Text>
                </UnstyledButton>
              </Tooltip>
            );
          })}
        </Group>
        <Text size="sm" fw={600}>
          {totals}
        </Text>
        <Text size="xs" c="dimmed">
          {c.basis}
        </Text>
      </Stack>
    </Section>
  );
}

function Overview({ data, today }: { data: Snapshot; today: string }) {
  const { locale, t } = useAdminI18n();
  const c = dashboardCopy[locale];
  const rounds = csaRoundsCopy(locale);
  const { orders, receipts, csa, stock } = data;
  const current = today === data.today;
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
          caption={
            receipts
              ? `${c.refunded}: ${formatCommerceMoney(receipts.days[6].store_refund_vnd, locale)}`
              : undefined
          }
          label={current ? c.todayReceipts : `${c.receipts} · ${date}`}
          value={receipts ? formatCommerceMoney(receipts.today_total_vnd, locale) : "—"}
        />
        <Kpi icon={IconLeaf} label={c.active} value={number(csa.active)} href={activeHref} />
        <Kpi icon={IconUsers} label={c.users} value={number(data.users.total)} href="/users" />
      </SimpleGrid>
      <Box className={classes.columns}>
        <LinkedSection title={t.common.storeOrders} href={storeOrderListHref({})} link={c.all}>
          {orderStatuses.map((status) => (
            <Row key={status} href={storeOrderListHref({ status })} value={number(orders[status])}>
              {storeOrderStatusLabel(status, locale)}
            </Row>
          ))}
          <Row
            href={storeOrderListHref({ status: "delivered", paymentStatus: "unconfirmed" })}
            value={number(orders.delivered_unconfirmed)}
          >
            {c.delivered_unconfirmed}
          </Row>
          <Row
            href={storeOrderListHref({ overdue: true })}
            value={number(orders.overdue)}
            danger={orders.overdue > 0}
          >
            {c.overdue}
          </Row>
        </LinkedSection>
        <Receipts receipts={receipts} asOf={data.as_of} />
        <LinkedSection title={t.common.csa} href={csaRoundListPath} link={c.allRounds}>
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
          <Title order={3} size="md" fw={600} my="sm">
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
                  <Text fw={600} size="md">
                    {round.name}
                  </Text>
                  <Status
                    domain="csa-round"
                    status={round.status}
                    label={rounds.statuses[round.status]}
                  />
                </Group>
                <Text size="sm" c="dimmed" mt={4}>
                  {rounds.delivery} {formatAdminDate(round.delivery_date)} ·{" "}
                  {open ? rounds.closes : rounds.opens}{" "}
                  {formatAdminDateTime(open ? round.closes_at : round.opens_at)}
                </Text>
              </Row>
            );
          })}
          {csa.rounds.length === DASHBOARD_ROUND_LIMIT && (
            <Text size="xs" c="dimmed" mt="xs">
              {c.roundLimit}
            </Text>
          )}
        </LinkedSection>
        {/* The section lists products that ran out, so the link shows every product. */}
        <LinkedSection
          title={c.stock}
          href={stockListHref({ stockStatus: "all" })}
          link={c.viewStock}
        >
          <Row
            href={supplyRequestHref({ ...firstPage, status: "pending" })}
            value={number(stock.pending_supply_requests)}
          >
            {c.supply}
          </Row>
          <Title order={3} size="md" fw={600} my="sm">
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
          {stock.out_of_stock_products.length === DASHBOARD_PRODUCT_LIMIT && (
            <Text size="xs" c="dimmed" mt="xs">
              {c.productLimit}
            </Text>
          )}
        </LinkedSection>
      </Box>
    </>
  );
}
export function AdminDashboard() {
  const { locale, t } = useAdminI18n();
  const c = dashboardCopy[locale];
  const today = useVietnamDay();
  const query = useAdminDashboard(locale, today);
  const paused = query.fetchStatus === "paused";
  if (!paused && (query.isPending || (query.data === null && query.isFetching)))
    return <DashboardLoading />;
  const data = query.data?.payload;
  async function refresh() {
    await query.refetch({ cancelRefetch: false });
  }
  const label = query.isFetching ? c.refreshing : c.refresh;
  return (
    <Stack gap="md" className={classes.dashboard}>
      {/* The heading action wraps below the date at 320px with its 240px flex basis. */}
      <Group wrap="nowrap" justify="space-between">
        <PageHeading
          visuallyHiddenTitle
          title={t.common.dashboard}
          bottomSpacing={0}
          description={
            data
              ? `${formatAdminDate(data.today)} · ${c.updated} ${formatAdminDateTime(data.as_of).slice(-5)}`
              : undefined
          }
        />
        {data && (
          <RefreshButton
            label={label}
            loading={query.isFetching}
            disabled={paused}
            onRefresh={refresh}
          />
        )}
      </Group>
      {paused ? (
        <Alert color="info" role="status">
          {t.users.offline}
        </Alert>
      ) : (
        (query.isError || query.data === null) && (
          <RecoveryAlert
            message={query.error ? requestErrorMessage(query.error, t) : t.common.forbidden}
            retryLabel={t.common.retry}
            onRetry={refresh}
            loading={query.isFetching}
          />
        )
      )}
      {data && <Overview data={data} today={today} />}
    </Stack>
  );
}
