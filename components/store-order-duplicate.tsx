"use client";

import { Alert, Button, List, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { PageHeading } from "@/components/page-heading";
import { RecoveryAlert } from "@/components/recovery-alert";
import { StoreOrderCreate } from "@/components/store-order-create";
import { invalidApiResponse, requestErrorMessage } from "@/lib/client-error";
import { listStoreProducts } from "@/lib/commerce-api";
import { formatVietnamPhone } from "@/lib/phone-number";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import {
  blankStoreOrderDraft,
  MAX_ORDER_LINES,
  newStoreOrderProductLine,
} from "@/lib/store-order-draft";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import { getStoreOrder } from "@/lib/store-orders";
import type { StoreProduct } from "@/lib/types";

export function StoreOrderDuplicate({ sourceOrderId }: { sourceOrderId: string }) {
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const source = useQuery({
    queryKey: ["store-order-create", "duplicate", sourceOrderId],
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const order = await getStoreOrder(sourceOrderId, signal, { prefill: true });
      if (order.buyer_user_id === undefined) throw invalidApiResponse();
      const productIds = order.lines.map((line) => line.product_id);
      const batches = [];
      for (let offset = 0; offset < productIds.length; offset += MAX_ORDER_LINES) {
        batches.push(
          listStoreProducts(
            { order_kind: "new", product_ids: productIds.slice(offset, offset + MAX_ORDER_LINES) },
            signal,
          ),
        );
      }
      const products = (await Promise.all(batches)).flatMap(({ data }) => data);
      const orderable = new Map(
        products
          .filter((product) => (product.max_order_quantity ?? 0) > 0)
          .map((product) => [product.id.toLowerCase(), product]),
      );
      return { order, orderable };
    },
  });
  if (!source.data || source.error) {
    return (
      <Stack gap="md" align="flex-start">
        <PageHeading title={c.createOrder} />
        {source.error || source.isPaused ? (
          <RecoveryAlert
            message={source.error ? requestErrorMessage(source.error, t) : t.users.offline}
            retryLabel={t.common.retry}
            loading={source.isFetching}
            onRetry={() => void source.refetch()}
          />
        ) : (
          <Text role="status">{copy.duplicateLoading}</Text>
        )}
        <Button component={AdminNavigationLink} variant="default" href="/store-orders/new">
          {c.createOrder}
        </Button>
      </Stack>
    );
  }

  const { order, orderable } = source.data;
  const draft = blankStoreOrderDraft<StoreProduct>();
  const skipped: { id: string; name: string; reason: string }[] = [];
  for (const line of order.lines) {
    const product = orderable.get(line.product_id.toLowerCase());
    if (!product) skipped.push({ id: line.id, name: line.name, reason: copy.duplicateUnavailable });
    else if (draft.lines.length === MAX_ORDER_LINES)
      skipped.push({ id: line.id, name: line.name, reason: copy.duplicateProductLimit });
    else draft.lines.push(newStoreOrderProductLine(product, draft.status, locale));
  }
  if (order.buyer_user_id) draft.userId = order.buyer_user_id;
  else {
    const guest = order.shipping_address;
    draft.buyerType = "guest";
    draft.guest = {
      ...guest,
      phone_number: formatVietnamPhone(guest.phone_number) ?? guest.phone_number,
    };
  }
  return (
    <StoreOrderCreate
      initialDraft={draft}
      prefillNotice={
        skipped.length > 0 && (
          <Alert color="neutral" title={copy.duplicateSkipped} role="note">
            <List size="sm">
              {skipped.map(({ id, name, reason }) => (
                <List.Item key={id}>
                  {name} ({reason})
                </List.Item>
              ))}
            </List>
          </Alert>
        )
      }
    />
  );
}
