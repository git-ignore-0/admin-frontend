"use client";

import { Alert, Anchor, Group, Image, Stack, Text } from "@mantine/core";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FormSelect } from "@/components/nfv-controls";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { formatStoreMoney } from "@/lib/store-orders";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import type { StoreOrder, StoreReturnDisposition, StoreReturnPreview } from "@/lib/types";

/** What the buyer asked for, and why it was declined. */
export function StoreOrderReturnPanel({ order }: { order: StoreOrder }) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const request = order.return_request;
  if (!request) return null;
  const titles = {
    pending: c.returnPending,
    approved: c.returnTitle,
    rejected: c.returnRejected,
  };
  return (
    <Alert
      color={request.status === "pending" ? "warning" : "neutral"}
      role="note"
      title={titles[request.status]}
    >
      <Stack gap="xs" style={{ overflowWrap: "anywhere" }}>
        <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
          {request.reason}
        </Text>
        {request.rejection_reason && (
          <Text size="sm">
            {c.rejectReason}: {request.rejection_reason}
          </Text>
        )}
        {request.status === "approved" && (
          <Text size="sm">
            {c.returnRefund}: {formatStoreMoney(request.refund_vnd, locale)}
          </Text>
        )}
        <Group gap="xs">
          {request.images.map((image, index) => (
            <Anchor key={image.url} href={image.url} target="_blank" rel="noreferrer">
              <Image
                src={image.url}
                alt={c.returnPhoto.replace("{number}", String(index + 1))}
                w={96}
                h={96}
                radius="sm"
              />
            </Anchor>
          ))}
        </Group>
      </Stack>
    </Alert>
  );
}

/** What approving gives back, and where the goods of each batch go. */
export function StoreOrderReturnFields({
  order,
  preview,
  dispositions,
  disabled,
  onChange,
}: {
  order: StoreOrder;
  preview: StoreReturnPreview;
  dispositions: Record<string, StoreReturnDisposition>;
  disabled: boolean;
  onChange: (allocationId: string, disposition: StoreReturnDisposition) => void;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  return (
    <Stack gap="sm">
      <RecordDetailFields>
        <RecordDetailField label={c.returnRefund}>
          {formatStoreMoney(preview.refund_vnd, locale)}
        </RecordDetailField>
        {Number(preview.quota_units) > 0 && (
          <RecordDetailField label={c.returnQuota}>{Number(preview.quota_units)}</RecordDetailField>
        )}
        {preview.referral_points > 0 && (
          <RecordDetailField label={c.returnReferral}>{preview.referral_points}</RecordDetailField>
        )}
      </RecordDetailFields>
      {preview.allocations.map((item) => {
        const allocation = order.allocations?.find((row) => row.id === item.allocation_id);
        const line = order.lines.find((row) => row.id === allocation?.line_id);
        return (
          <FormSelect
            key={item.allocation_id}
            label={
              allocation && line
                ? `${line.name} · ${formatCommerceQuantity(allocation.quantity, line.sale_mode, locale)} · ${allocation.farm_name} (${allocation.start_date} – ${allocation.end_date})`
                : c.returnDisposition
            }
            description={
              item.can_restock
                ? undefined
                : item.blocked_reason === "cancelled"
                  ? c.returnBlockedCancelled
                  : c.returnBlockedExpired
            }
            disabled={disabled}
            value={item.can_restock ? (dispositions[item.allocation_id] ?? null) : "discard"}
            onChange={(value) => {
              if (value === "restock" || value === "discard") onChange(item.allocation_id, value);
            }}
            data={[
              { value: "restock", label: c.returnRestock, disabled: !item.can_restock },
              { value: "discard", label: c.returnDiscard },
            ]}
          />
        );
      })}
    </Stack>
  );
}
