"use client";

import { Alert, Box, Skeleton, Stack } from "@mantine/core";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import {
  FarmSupplyPeriodFields,
  FarmSupplyQuantityInput,
  farmSupplyFieldCopy,
  useFarmSupplyQuantities,
} from "@/components/farm-supply-fields";
import { useFarmSupplySubmission } from "@/components/farm-supply-submission";
import { FormField } from "@/components/nfv-controls";
import { ProductFarmPicker, useProductFarms } from "@/components/product-farm-picker";
import { RecoveryAlert } from "@/components/recovery-alert";
import { farmName } from "@/components/stock-farm-select";
import { adminTodayIso } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import type { CommerceSaleMode } from "@/lib/commerce-quantity";
import {
  emptyFarmBulkSupplyDraft,
  farmBulkSupplyProduct,
  type FarmBulkSupplyDraft,
} from "@/lib/farm-bulk-draft";
import { farmSupplyKey, retryFarmAccess, useFarmAccess } from "@/lib/farm-query";
import { getFarmProduct } from "@/lib/farms-api";
import { farmsCopy } from "@/lib/farms-copy";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import {
  stockReceiptCovers,
  stockReceiptQuantityText,
  stockReceiptShortfall,
} from "@/lib/stock-receipt-shortfall";

// The rest of the words are the stock screens' and the supply fields' own.
const copy = {
  vi: {
    loadingSource: "Đang tải nguồn cung",
    farmRemoved: "Trang trại đã chọn không còn cung cấp sản phẩm này nên không nhập hàng được.",
  },
  en: {
    loadingSource: "Loading supply source",
    farmRemoved: "The chosen Farm no longer supplies this product, so stock cannot be received.",
  },
} satisfies Record<AdminLocale, Record<string, string>>;

type Typed = Omit<FarmBulkSupplyDraft["items"][string], "product">;

export type StockReceiptDialogProps = {
  product: { id: string; name: string; saleMode: CommerceSaleMode };
  /** What the order line asks for, in its base unit, while valid. */
  requested?: number;
  /** Stock each Farm can sell today, as the order line reads it; by Farm id. */
  available?: ReadonlyMap<string, number>;
  /** The Farm the line already uses, chosen first when it supplies the product. */
  initialFarmId?: string;
  /** After Core received the stock; `covers` tells whether that Farm now fills the line. */
  onSaved: (result: { farmId: string; covers: boolean }) => void;
  onClose: () => void;
};

/**
 * Receive stock of one product at a Farm supplying it, without leaving the order: the
 * fields, save and recovery of the stock receipt screen.
 */
export function StockReceiptDialog({
  product,
  requested,
  available,
  initialFarmId,
  onSaved,
  onClose,
}: StockReceiptDialogProps) {
  const { locale, t } = useAdminI18n();
  const c = copy[locale];
  const s = stockLedgerCopy(locale);
  const f = farmsCopy(locale);
  const fields = farmSupplyFieldCopy[locale];
  const id = useId();
  const formId = `${id}-form`;
  const productId = product.id.toLowerCase();
  const client = useQueryClient();
  // Core refused this session's Farm access during a save or a link: every write waits on it.
  const access = useFarmAccess();
  const productFarms = useProductFarms(productId);
  const { farms } = productFarms;

  // The Farm chosen; until then the line's Farm, or the first one supplying the product.
  const [picked, setPicked] = useState<string>();
  const initial = initialFarmId?.toLowerCase();
  const defaultFarm = (
    farms.find((farm) => farm.id.toLowerCase() === initial)?.id ?? farms[0]?.id
  )?.toLowerCase();
  // Kept once shown: the list read again, with a Farm added or gone, does not switch it.
  useEffect(() => {
    if (!picked && defaultFarm) setPicked(defaultFarm);
  }, [picked, defaultFarm]);
  const farmId = (picked ?? defaultFarm ?? "").toLowerCase();
  const freeToday = (farm: string) => available?.get(farm.toLowerCase()) ?? 0;

  const source = useQuery({
    // The stock receipt screen reads the same source, and a received batch refreshes it.
    queryKey: [...farmSupplyKey(farmId), "source", productId],
    queryFn: farmId ? ({ signal }) => getFarmProduct(farmId, productId, signal) : skipToken,
  });
  // The link went after the list was read: as the receipt screen, say it no longer supplies.
  const sourceGone = (source.error as ClientApiError | null)?.status === 404;
  const eligible = source.data?.capabilities.can_create_batch ? source.data : undefined;
  const supplyProduct = eligible && farmBulkSupplyProduct(eligible);

  // The receipt screen's period, as it starts there.
  const [dates, setDates] = useState(() => {
    const { start_date, end_date } = emptyFarmBulkSupplyDraft();
    return { start_date, end_date };
  });
  // The quantity the Admin typed; until then the Farm's shortfall is filled in.
  const [typed, setTyped] = useState<Typed>();
  // Only an order line's own stock reading gives a shortfall; without it nothing is guessed.
  const prefill = stockReceiptQuantityText(
    available && farmId ? stockReceiptShortfall(requested, freeToday(farmId)) : 0,
    product.saleMode,
    locale,
  );
  const entry = typed ?? (prefill ? { quantity: prefill, quantityLocale: locale } : undefined);
  const draft: FarmBulkSupplyDraft = {
    ...dates,
    items:
      supplyProduct && entry && (entry.quantity || entry.rejectedEdit)
        ? { [supplyProduct.product_id]: { ...entry, product: supplyProduct } }
        : {},
  };

  // Before a Farm is chosen the hook watches no write: nothing can be submitted then.
  const submission = useFarmSupplySubmission({
    farmId,
    draft,
    // Applying a reviewed source goes through the same guard as typing.
    setDraft: writeDraft,
    onSaved: (intent) => {
      const received = intent.items[0]?.quantity_units ?? 0;
      onSaved({
        farmId,
        covers: stockReceiptCovers({
          requested,
          available: freeToday(farmId),
          received,
          startDate: intent.start_date,
          today: adminTodayIso(),
        }),
      });
      onClose();
    },
  });
  const { write } = submission;
  // A save under way, unsettled or under review belongs to this Farm until it is resolved.
  const farmLocked = submission.locked || write.failure?.kind === "conflict";

  const quantities = useFarmSupplyQuantities({
    locale,
    draft,
    onDraftChange: writeDraft,
    locked: submission.locked,
    errors: submission.errors,
  });
  // Converted only while the quantity reads well; a mistake is told under the field.
  const total =
    supplyProduct &&
    !quantities.quantityError(supplyProduct.product_id) &&
    quantities.entries.get(supplyProduct.product_id)?.total;

  function writeDraft(next: FarmBulkSupplyDraft) {
    if (submission.locked || write.confirmedIntent) return;
    setDates({ start_date: next.start_date, end_date: next.end_date });
    const item = supplyProduct && next.items[supplyProduct.product_id];
    // Only a change to the quantity is the Admin's own: a date edit carries the prefilled
    // shortfall along, which must still follow the Farm chosen next.
    const same = item
      ? item.quantity === entry?.quantity &&
        item.quantityLocale === entry?.quantityLocale &&
        item.rejectedEdit === entry?.rejectedEdit
      : !entry;
    if (!same)
      setTyped(
        item
          ? {
              quantity: item.quantity,
              quantityLocale: item.quantityLocale,
              rejectedEdit: item.rejectedEdit,
            }
          : { quantity: "" },
      );
    if (write.failure?.kind === "rejected") write.resetFailure();
  }

  const listed = farms.find((farm) => farm.id.toLowerCase() === farmId);
  const entryFields = !farmId ? null : source.isPending ? (
    <Skeleton height={160} aria-label={c.loadingSource} />
  ) : source.isError && !sourceGone ? (
    <RecoveryAlert
      message={requestErrorMessage(source.error, t)}
      retryLabel={t.common.retry}
      onRetry={() => void source.refetch()}
      loading={source.isFetching}
    />
  ) : !supplyProduct ? (
    // Only when the Farm stopped supplying it after the list was read.
    <Alert color="warning" role="status">
      {/* The Farm may have left the list already, and its name with it. */}
      {listed ? s.receiveRemoved.replace("{name}", farmName(listed, locale)) : c.farmRemoved}
    </Alert>
  ) : (
    <Box
      component="form"
      id={formId}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        // The dialog sits inside the order's own form in React's tree, and React carries the
        // submit up through the portal: saving supply must not submit the order.
        event.stopPropagation();
        if (quantities.summary.input) submission.submit(quantities.summary.input);
      }}
    >
      <Stack gap="md">
        <FarmSupplyPeriodFields
          id={`${id}-period`}
          formId={formId}
          locale={locale}
          draft={draft}
          onDraftChange={writeDraft}
          dateErrors={quantities.summary.dateErrors}
          errors={submission.errors}
          disabled={submission.locked}
          title={fields.period}
        />
        <FormField
          label={fields.quantity}
          hint={total ? `${fields.converted}: ${total}` : undefined}
        >
          <FarmSupplyQuantityInput
            id={`${id}-quantity`}
            formId={formId}
            locale={locale}
            row={supplyProduct}
            draft={draft}
            quantities={quantities}
            label={fields.quantity}
            disabled={submission.locked}
          />
        </FormField>
      </Stack>
    </Box>
  );

  const busy = write.pending || write.checking;
  return (
    <ConfirmationDialog
      title={`${s.receiptTitle} · ${product.name}`}
      cancelLabel={f.cancel}
      closeButtonLabel={t.common.close}
      confirmLabel={s.receiptSave}
      busyLabel={f.saving}
      busy={busy}
      formId={formId}
      confirmDisabled={
        !supplyProduct ||
        !quantities.summary.input ||
        quantities.hasErrors ||
        // Reading the source again, after a review: its old copy must not be saved against.
        source.isFetching ||
        submission.locked ||
        submission.submitBlocked
      }
      // Closing waits on a save under way, as the dialog's dismissal does.
      onCancel={onClose}
    >
      <Stack gap="md">
        {access.error && (
          <RecoveryAlert
            message={requestErrorMessage(access.error, t)}
            retryLabel={t.common.retry}
            onRetry={() => retryFarmAccess(client)}
          />
        )}
        <ProductFarmPicker
          productId={productId}
          productFarms={productFarms}
          value={farmId}
          available={available}
          disabled={farmLocked}
          onChange={(next) => {
            // A refusal that ended belongs to the Farm left; an unknown outcome stays to be
            // reconciled there, and locks the choice until then.
            write.resetFailure();
            setPicked(next);
          }}
        />
        {entryFields}
        {/* Whatever the source reads now, a save's outcome is settled here first. */}
        {submission.recovery}
      </Stack>
    </ConfirmationDialog>
  );
}
