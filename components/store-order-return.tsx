"use client";

import { Alert, Anchor, Box, Checkbox, Divider, Group, Image, Stack, Text } from "@mantine/core";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { FormSelect } from "@/components/nfv-controls";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { PaymentRow } from "@/components/store-order-summary";
import { formatAdminDateTime } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { formatCommerceQuantity, formatXu } from "@/lib/commerce-quantity";
import { formatStoreMoney } from "@/lib/store-orders";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import {
  storeReturnableLines,
  storeReturnQuantityText,
  type StoreReturnDraft,
  type StoreReturnDraftEntry,
} from "@/lib/store-return-draft";
import type { StoreOrder, StoreReturnPreview } from "@/lib/types";
import styles from "./store-order-detail.module.css";
import lineControls from "./store-order-line-controls.module.css";

export type StoreReturnRefund = { vnd: string; coins: boolean };
type ReturnRow = { id: string; name: string; value?: string; caption?: string };
type OrdersCopy = ReturnType<typeof storeOrdersCopy>;

/** Nothing to give back is said in money, whoever the buyer is. */
const inCoins = ({ vnd, coins }: StoreReturnRefund) => coins && vnd !== "0";

function refundLabel(refund: StoreReturnRefund, c: OrdersCopy) {
  if (refund.vnd === "0") return c.returnRefund;
  return refund.coins ? c.returnCoins : c.returnManual;
}

/** The whole refund or one product's part of it, always in the unit of the whole. */
function refundAmount(refund: StoreReturnRefund, locale: AdminLocale, amount = refund.vnd) {
  return inCoins(refund) ? formatXu(amount, locale) : formatStoreMoney(amount, locale);
}

/** What the Admin ticks before approving. */
export function storeReturnConfirmation(
  refund: StoreReturnRefund,
  name: string,
  locale: AdminLocale,
) {
  const c = storeOrdersCopy(locale);
  if (refund.vnd === "0") return c.returnFreeConfirm;
  // Coins go to the account, whose owner may not be the recipient named on the order.
  return (refund.coins ? c.returnCoinsConfirm : c.returnManualConfirm)
    .replace("{amount}", () => refundAmount(refund, locale))
    .replace("{name}", () => name);
}

function ReturnText({ children }: { children: string }) {
  return (
    <Text size="sm" ta="start" style={{ whiteSpace: "pre-wrap" }}>
      {children}
    </Text>
  );
}

/** What the buyer asked for, what came of it, and why it was declined. */
export function StoreOrderReturnPanel({ order }: { order: StoreOrder }) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const request = order.return_request;
  if (!request) return null;
  const approved = request.status === "approved";
  // The Admin can also take goods back without a request.
  const asked = !approved || request.lines.some((row) => row.requested_quantity > 0);
  const titles = {
    pending: c.returnPending,
    approved: asked ? c.returnTitle : c.returnDirect,
    rejected: c.returnRejected,
  };
  const refund = { vnd: request.refund_vnd, coins: request.refund_coins !== "0" };
  const lines = request.lines.flatMap((row): ReturnRow[] => {
    const line = order.lines.find((item) => item.id === row.line_id);
    if (!line) return [];
    const format = (quantity: number) => formatCommerceQuantity(quantity, line.sale_mode, locale);
    const requested = row.requested_quantity
      ? c.returnAsked
          .replace("{requested}", format(row.requested_quantity))
          .replace("{bought}", format(line.quantity))
      : undefined;
    const { approved_quantity: taken, refund_vnd: amount } = row;
    const { id, name } = line;
    if (!approved || taken === null) return [{ id, name, value: requested }];
    if (!taken) return [{ id, name, value: c.returnRefused, caption: requested }];
    const goods = `${c.returnTaken} ${format(taken)}`;
    // A return from before products could be chosen has only a total.
    const value = amount === null ? goods : `${goods} · ${refundAmount(refund, locale, amount)}`;
    return [{ id, name, value, caption: requested }];
  });
  return (
    <Alert
      color={request.status === "pending" ? "warning" : "neutral"}
      role="note"
      title={titles[request.status]}
    >
      <Stack gap="xs">
        <Stack component="dl" m={0} gap="xs">
          {asked && (
            <PaymentRow label={c.returnSent}>
              <time dateTime={request.created_at}>{formatAdminDateTime(request.created_at)}</time>
            </PaymentRow>
          )}
          {request.reason && (
            <PaymentRow label={c.returnReason}>
              <ReturnText>{request.reason}</ReturnText>
            </PaymentRow>
          )}
          {request.rejection_reason && (
            <PaymentRow label={c.rejectReason}>
              <ReturnText>{request.rejection_reason}</ReturnText>
            </PaymentRow>
          )}
        </Stack>
        <Divider />
        <Stack component="dl" m={0} gap="xs">
          {lines.map(({ id, name, value, caption }) => (
            <PaymentRow key={id} label={name} caption={caption}>
              {value}
            </PaymentRow>
          ))}
          {approved && (
            <PaymentRow label={refundLabel(refund, c)} emphasis>
              {refundAmount(refund, locale)}
            </PaymentRow>
          )}
        </Stack>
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

/** Which products come back, where their goods go, and what the buyer gets for them. */
export function StoreOrderReturnFields({
  order,
  draft,
  errors,
  preview,
  latest,
  refund,
  disabled,
  onChange,
}: {
  order: StoreOrder;
  draft: StoreReturnDraft;
  errors: Record<string, true>;
  /** Core's answer for the current draft. */
  preview?: StoreReturnPreview;
  /** Core's last answer, kept while the next one loads. */
  latest?: StoreReturnPreview;
  /** The amount shown, or the one already sent. */
  refund: StoreReturnRefund | null;
  disabled: boolean;
  onChange: (lineId: string, change: Partial<StoreReturnDraftEntry>) => void;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const requested = new Map(
    order.return_request?.lines.map((row) => [row.line_id, row.requested_quantity]),
  );
  return (
    <Stack gap="sm">
      {storeReturnableLines(order).map((line) => {
        const entry = draft[line.id];
        if (!entry) return null;
        const weighted = line.sale_mode === "weight";
        const format = (quantity: number) =>
          formatCommerceQuantity(quantity, line.sale_mode, locale);
        const info = latest?.lines.find((row) => row.line_id === line.id);
        const amount = preview?.lines.find((row) => row.line_id === line.id)?.refund_vnd;
        // A sent approval has no preview any more; its choice says the goods took stock.
        const takesStock = info ? info.takes_stock : entry.disposition !== null;
        const blocked = Boolean(info && !info.can_restock);
        const asked = requested.get(line.id);
        return (
          <Stack key={line.id} gap="xs">
            <Group justify="space-between" gap="xs">
              <Checkbox
                label={line.name}
                checked={entry.selected}
                disabled={disabled}
                onChange={(event) => onChange(line.id, { selected: event.currentTarget.checked })}
              />
              <Text size="sm" c="dimmed">
                {(asked ? c.returnAsked : c.returnBought)
                  .replace("{requested}", format(asked ?? 0))
                  .replace("{bought}", format(line.quantity))}
              </Text>
            </Group>
            {entry.selected && (
              <Box className={lineControls.controls}>
                <AdminQuantityInput
                  className={`${lineControls.field} ${styles.prepareQuantity}`}
                  label={c.returnTaken}
                  aria-label={`${c.returnTaken} · ${line.name}`}
                  decimalSeparator={weighted ? (locale === "vi" ? "," : ".") : undefined}
                  rightSection={weighted ? "kg" : undefined}
                  disabled={disabled}
                  error={
                    errors[line.id]
                      ? c.returnQuantityRange.replace("{max}", format(line.quantity))
                      : undefined
                  }
                  value={storeReturnQuantityText(entry, line, locale)}
                  onValueChange={(quantity) => onChange(line.id, { quantity, locale })}
                />
                {takesStock && (
                  <FormSelect
                    className={lineControls.farmField}
                    label={c.returnDisposition}
                    aria-label={`${c.returnDisposition} · ${line.name}`}
                    description={
                      blocked
                        ? info?.blocked_reason === "cancelled"
                          ? c.returnBlockedCancelled
                          : c.returnBlockedExpired
                        : undefined
                    }
                    inputWrapperOrder={["label", "input", "description", "error"]}
                    disabled={disabled}
                    value={blocked ? "discard" : entry.disposition}
                    onChange={(value) => {
                      if (value === "restock" || value === "discard")
                        onChange(line.id, { disposition: value });
                    }}
                    data={[
                      { value: "restock", label: c.returnRestock, disabled: blocked },
                      { value: "discard", label: c.returnDiscard },
                    ]}
                  />
                )}
                {refund && amount !== undefined && (
                  <Text size="sm">{refundAmount(refund, locale, amount)}</Text>
                )}
              </Box>
            )}
          </Stack>
        );
      })}
      {refund && (
        <RecordDetailFields>
          <RecordDetailField label={refundLabel(refund, c)}>
            {refundAmount(refund, locale)}
          </RecordDetailField>
          {preview && preview.referral_points > 0 && (
            <RecordDetailField label={c.returnReferral}>
              {preview.referral_points}
            </RecordDetailField>
          )}
        </RecordDetailFields>
      )}
    </Stack>
  );
}
