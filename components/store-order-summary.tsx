import { Anchor, Box, Divider, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { useId, type ReactNode } from "react";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { Status } from "@/components/nfv-controls";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { couponOffer } from "@/lib/csa-coupons";
import { formatXu } from "@/lib/commerce-quantity";
import { formatVietnamPhone } from "@/lib/phone-number";
import {
  formatStoreDeliveryDate,
  formatStoreMoney,
  formatStoreShippingBenefitDate,
  storeCoinOrderDue,
  isRefundedInCoins,
} from "@/lib/store-orders";
import {
  storeOrdersCopy,
  storePaymentMethodLabel,
  storeShippingDiscountReason,
} from "@/lib/store-orders-copy";
import type { StoreOrder, StorePaymentStatus } from "@/lib/types";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";

const paymentStatusColors = {
  not_required: "neutral",
  unconfirmed: "pending",
  received: "success",
  refunded: "neutral",
} satisfies Record<StorePaymentStatus, string>;

export function PaymentRow({
  label,
  children,
  emphasis = false,
  caption,
}: {
  label: ReactNode;
  children: ReactNode;
  emphasis?: boolean;
  caption?: string;
}) {
  const weight = emphasis ? 600 : undefined;
  return (
    <Group
      justify="space-between"
      align="center"
      gap="xs"
      style={caption ? { rowGap: 4 } : undefined}
    >
      <Text component="dt" size="sm" c={emphasis ? undefined : "dimmed"} fw={weight}>
        {label}
      </Text>
      <Box
        component="dd"
        m={0}
        ms="auto"
        miw={0}
        ta="end"
        fw={weight}
        style={{ overflowWrap: "anywhere" }}
      >
        {children}
      </Box>
      {caption && (
        <Text
          component="dd"
          m={0}
          w="100%"
          size="sm"
          c="dimmed"
          style={{ overflowWrap: "anywhere" }}
        >
          {caption}
        </Text>
      )}
    </Group>
  );
}

export function StoreOrderPaymentStatus({
  status,
  inCoins = false,
}: {
  status: StorePaymentStatus;
  /** A refund that gave only coins back. */
  inCoins?: boolean;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  return (
    <Status
      status={status}
      color={paymentStatusColors[status]}
      label={inCoins ? c.refundedInCoins : c.paymentStatuses[status]}
    />
  );
}

function StoreOrderTotals({ order }: { order: StoreOrder }) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  // Core's cash subtotal already includes per-line weight rounding.
  const covered = order.lines.reduce(
    (total, line) => total + BigInt(line.unit_price_vnd) * BigInt(line.quota_quantity),
    0n,
  );
  const goods = BigInt(order.subtotal_vnd) + covered;
  const amountDue = storeCoinOrderDue(order);
  const shippingBenefit =
    order.shipping_discount_reason === "csa_companion_delivery" && order.shipping_benefit;

  return (
    <>
      <Stack component="dl" m={0} gap="xs">
        <PaymentRow label={c.detailPaymentStatus}>
          <StoreOrderPaymentStatus
            status={order.payment_status}
            inCoins={isRefundedInCoins(order)}
          />
        </PaymentRow>
        <PaymentRow label={c.listedSubtotal}>
          {formatStoreMoney(goods.toString(), locale)}
        </PaymentRow>
        {covered > 0n && (
          <PaymentRow label={c.quotaCovered}>
            −{formatStoreMoney(covered.toString(), locale)}
          </PaymentRow>
        )}
        {order.coupon && (
          <PaymentRow
            label={`${c.discount} (${couponOffer(order.coupon, locale)})`}
            caption={`${c.discountCode}: ${order.coupon.code}`}
          >
            {BigInt(order.discount_amount_vnd) > 0n && "−"}
            {formatStoreMoney(order.discount_amount_vnd, locale)}
          </PaymentRow>
        )}
        <PaymentRow label={c.shippingFee}>
          {formatStoreMoney(order.shipping_fee_vnd, locale)}
        </PaymentRow>
      </Stack>
      {order.shipping_discount_reason && (
        <Box component="dl" m={0}>
          <RecordDetailField label={c.shippingDiscount}>
            <Stack gap="xs">
              <Text>{storeShippingDiscountReason(order.shipping_discount_reason, locale)}</Text>
              {shippingBenefit && (
                <Group gap="sm">
                  <Anchor
                    component={AdminNavigationLink}
                    href={`/csa-rounds/${shippingBenefit.round_id}`}
                    size="sm"
                    title={formatStoreShippingBenefitDate(order)}
                  >
                    {c.sourceRound}
                  </Anchor>
                  <Anchor
                    component={AdminNavigationLink}
                    href={`/store-orders/${shippingBenefit.csa_order_id}`}
                    size="sm"
                  >
                    {c.sourceOrder}
                  </Anchor>
                </Group>
              )}
            </Stack>
          </RecordDetailField>
        </Box>
      )}
      <Divider />
      <Box component="dl" m={0}>
        <PaymentRow label={c.total} emphasis>
          {order.ordered_total_vnd !== order.total_vnd &&
            `${formatStoreMoney(order.ordered_total_vnd, locale)} → `}
          {formatStoreMoney(order.total_vnd, locale)}
        </PaymentRow>
      </Box>
      {order.coins_used !== "0" && (
        <Stack component="dl" m={0} gap="xs">
          {order.status === "cancelled" ? (
            <PaymentRow label={c.coinsReturned}>{formatXu(order.coins_used, locale)}</PaymentRow>
          ) : (
            <PaymentRow label={c.coinsUsed}>−{formatXu(order.coins_used, locale)}</PaymentRow>
          )}
          {amountDue !== null && (
            <PaymentRow label={c.amountDue} emphasis>
              {formatStoreMoney(amountDue, locale)}
            </PaymentRow>
          )}
        </Stack>
      )}
    </>
  );
}

function StoreRecipientSummary({ order }: { order: StoreOrder }) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const address = order.shipping_address;
  const { provinceName, wardName } = useAdministrativeUnitNames(
    address.province_code,
    address.ward_code,
    locale,
  );
  return (
    <RecordDetailFields>
      <RecordDetailField label={c.recipientName}>{address.recipient_name}</RecordDetailField>
      <RecordDetailField label={c.phone}>
        {address.phone_number && (
          <Anchor href={`tel:${address.phone_number}`}>
            {formatVietnamPhone(address.phone_number)}
          </Anchor>
        )}
      </RecordDetailField>
      <RecordDetailField label={c.address}>{address.address}</RecordDetailField>
      <RecordDetailField label={c.ward}>{wardName || address.ward_code}</RecordDetailField>
      <RecordDetailField label={c.province}>
        {provinceName || address.province_code}
      </RecordDetailField>
      {!order.csa && (
        <RecordDetailField label={c.deliveryDate}>
          {order.delivery_date ? (
            <time dateTime={order.delivery_date}>{formatStoreDeliveryDate(order)}</time>
          ) : (
            formatStoreDeliveryDate(order)
          )}
        </RecordDetailField>
      )}
      {order.payment_method && (
        <RecordDetailField label={c.paymentMethod}>
          {storePaymentMethodLabel(order.payment_method, locale)}
        </RecordDetailField>
      )}
    </RecordDetailFields>
  );
}

export function StoreOrderSummary({ order }: { order: StoreOrder }) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const headingId = useId();

  return (
    <Paper component="aside" aria-labelledby={headingId} p="md" miw={0}>
      <Stack gap="md">
        <Stack gap="sm">
          <Title id={headingId} order={2} size="md" fw={600}>
            {c.paymentSummary}
          </Title>
          <StoreOrderTotals order={order} />
        </Stack>
        <Divider />
        <Stack gap="sm">
          <Title order={2} size="md" fw={600}>
            {c.recipientTitle}
          </Title>
          <StoreRecipientSummary order={order} />
        </Stack>
        {order.customer_note && (
          <Paper withBorder p="sm">
            <Text size="sm" fw={600} mb={4}>
              {c.customerNote}
            </Text>
            <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {order.customer_note}
            </Text>
          </Paper>
        )}
        {(order.admin_note || order.allowed_actions.includes("edit_note")) && (
          <Paper withBorder p="sm">
            <Text size="sm" fw={600} mb={4}>
              {c.adminNote}
            </Text>
            <Text
              size="sm"
              c={order.admin_note ? undefined : "dimmed"}
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
              {order.admin_note || c.emptyAdminNote}
            </Text>
          </Paper>
        )}
      </Stack>
    </Paper>
  );
}
