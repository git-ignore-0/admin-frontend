"use client";

import { commerceWeightCopy } from "@/lib/commerce-weight-copy";

import { formatCommercePrice, formatCommerceQuantity } from "@/lib/commerce-quantity";
import { Alert, Box, Divider, Group, Stack, Text } from "@mantine/core";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import {
  StoreOrderAmounts,
  StoreOrderProspectiveStatus,
  storeOrderPointsText,
} from "@/components/store-order-create-products";
import { formatAdminDate, formatAdminDateTime } from "@/lib/admin-date";
import type { StoreOrderInitialStatus, StoreOrderQuote } from "@/lib/admin-store-order-api";
import { formatDecimalInput } from "@/lib/numeric-input";
import { formatVietnamPhone } from "@/lib/phone-number";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import { formatStoreMoney } from "@/lib/store-orders";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";

export function storeOrderStatusLabel(
  status: StoreOrderInitialStatus,
  copy: ReturnType<typeof storeOrderCreateCopy>,
) {
  return status === "preparing" ? copy.statusPreparing : copy.statusDelivered;
}

export function OrderReviewFields({
  review,
}: {
  review: {
    quote: StoreOrderQuote;
    addressChanged: boolean;
    input: { admin_note?: string; customer_note?: string };
  };
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const {
    quote,
    addressChanged,
    input: { admin_note: note, customer_note: customerNote },
  } = review;
  const status = quote.initial_status;
  const delivered = status === "delivered";
  const address = quote.shipping_address;
  const { provinceName, wardName } = useAdministrativeUnitNames(
    address.province_code,
    address.ward_code,
    locale,
  );
  return (
    <Stack gap="md">
      <Text size="sm">
        {copy.reviewIntro.replace("{status}", storeOrderStatusLabel(status, copy))}
      </Text>
      {addressChanged && (
        <Alert color="warning" role="alert">
          {copy.addressChanged}
        </Alert>
      )}
      <RecordDetailFields>
        <RecordDetailField label={copy.startingStatus}>
          {storeOrderStatusLabel(status, copy)}
        </RecordDetailField>
        <RecordDetailField label={copy.placedAt}>
          {formatAdminDateTime(quote.placed_at)}
        </RecordDetailField>
        {delivered ? (
          <RecordDetailField label={copy.deliveredAt}>
            {formatAdminDateTime(quote.delivered_at)}
          </RecordDetailField>
        ) : (
          <RecordDetailField label={c.deliveryDate}>
            {formatAdminDate(quote.delivery_date)}
          </RecordDetailField>
        )}
        {customerNote && (
          <RecordDetailField label={c.customerNote}>
            <Text style={{ whiteSpace: "pre-wrap" }}>{customerNote}</Text>
          </RecordDetailField>
        )}
        {note && <RecordDetailField label={copy.adminNote}>{note}</RecordDetailField>}
        <RecordDetailField label={c.recipientName}>{address.recipient_name}</RecordDetailField>
        <RecordDetailField label={c.phone}>
          {formatVietnamPhone(address.phone_number)}
        </RecordDetailField>
        <RecordDetailField label={c.address}>
          {[
            address.address,
            wardName ?? address.ward_code,
            provinceName ?? address.province_code,
          ].join(", ")}
        </RecordDetailField>
      </RecordDetailFields>
      <Stack gap="xs" component="ul" role="list" m={0} p={0} style={{ listStyle: "none" }}>
        {quote.lines.map((line, index) => {
          const farm = line.farms.find((candidate) => candidate.farm_id === line.farm_id);
          const different =
            line.suggested_unit_price_vnd !== null &&
            line.unit_price_vnd !== line.suggested_unit_price_vnd;
          return (
            <Box component="li" key={line.product_id} miw={0}>
              {index > 0 && <Divider mb="xs" />}
              <Group justify="space-between" align="flex-start" gap="xs">
                <Stack gap={2} miw={0} style={{ overflowWrap: "anywhere" }}>
                  <Text fw={600}>{line.name}</Text>
                  <Text size="sm" c="dimmed">
                    {line.sku} ·{" "}
                    {line.sale_mode === "weight"
                      ? commerceWeightCopy(locale).weight
                      : `${formatDecimalInput(line.unit_size)} ${line.unit_label}`}
                  </Text>
                  {farm && (
                    <Text size="sm" c="dimmed">
                      {copy.farm}: {farm.farm_name}
                    </Text>
                  )}
                  {Boolean(line.quota_quantity) && (
                    <Text size="sm" c="dimmed">
                      {storeOrderPointsText(line, copy.pointsPaid)}
                    </Text>
                  )}
                  {different && (
                    <Text size="sm" c="dimmed">
                      {copy.differsFromSuggestion}
                    </Text>
                  )}
                </Stack>
                <Stack
                  gap={2}
                  ms="auto"
                  ta="end"
                  miw={0}
                  maw="100%"
                  style={{ overflowWrap: "anywhere", fontVariantNumeric: "tabular-nums" }}
                >
                  <Text fw={600}>{formatStoreMoney(line.subtotal_vnd ?? "0", locale)}</Text>
                  <Text size="sm" c="dimmed">
                    {formatCommerceQuantity(
                      line.quantity - (line.quota_quantity ?? 0),
                      line.sale_mode,
                      locale,
                    )}{" "}
                    × {formatCommercePrice(line.unit_price_vnd ?? "0", locale, line.sale_mode)}
                  </Text>
                </Stack>
              </Group>
            </Box>
          );
        })}
      </Stack>
      <Stack gap="sm">
        <StoreOrderAmounts
          status={status}
          subtotal={quote.subtotal_vnd}
          coupon={quote.coupon}
          discount={quote.discount_amount_vnd}
          shipping={quote.shipping_fee_vnd}
          total={quote.total_vnd}
          coins={quote.coins_used}
        />
        <StoreOrderProspectiveStatus
          status={status}
          total={quote.total_vnd}
          coins={quote.coins_used}
        />
      </Stack>
    </Stack>
  );
}
