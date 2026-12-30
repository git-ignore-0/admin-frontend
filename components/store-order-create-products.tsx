"use client";

import { formatXu, weightDraftText } from "@/lib/commerce-quantity";
import { commerceWeightCopy } from "@/lib/commerce-weight-copy";
import {
  ActionIcon,
  Box,
  Button,
  Checkbox,
  Divider,
  Group,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useId, type ReactNode } from "react";

import { AdminMoneyInput } from "@/components/admin-money-input";
import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DataListPaper } from "@/components/data-list-paper";
import { StockReceiptAction } from "@/components/stock-receipt-action";
import { StoreOrderFarmSelect } from "@/components/store-order-farm-select";
import { PaymentRow, StoreOrderPaymentStatus } from "@/components/store-order-summary";
import { StoreOrderStatusBadge } from "@/components/store-order-status";
import {
  MAX_ORDER_LINES,
  type StoreOrderInitialStatus,
  type StoreOrderFarmOptions,
  type StoreOrderLinePoints,
  type StoreOrderQuote,
} from "@/lib/admin-store-order-api";
import { storeOrderFarmAvailability } from "@/lib/store-order-farm-choice";
import { formatDecimalInput } from "@/lib/numeric-input";
import type { FieldError, LineFieldErrors } from "@/lib/store-order-field-errors";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import {
  parseStoreOrderAmount,
  parseStoreOrderQuantity,
  storeOrderProductName,
  type StoreOrderDraft,
  type validateStoreOrderDraft,
} from "@/lib/store-order-draft";
import { COUPON_CODE_MAX_LENGTH, couponOffer } from "@/lib/csa-coupons";
import { formatStoreMoney } from "@/lib/store-orders";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import type { StoreProduct } from "@/lib/types";
import classes from "./store-order-create-products.module.css";
import lineControls from "./store-order-line-controls.module.css";

type Lines = StoreOrderDraft<StoreProduct>["lines"];
type Preview = ReturnType<typeof validateStoreOrderDraft>;
type Amount = bigint | string | null;

function money(value: Amount | undefined, locale: "vi" | "en") {
  return value == null ? "—" : formatStoreMoney(String(value), locale);
}

/** Spend all the coins, up to the total. */
function storeOrderCoins(balance: number, total: bigint | string) {
  const [has, needs] = [BigInt(balance), BigInt(total)];
  return has < needs ? has : needs;
}

/** What is left to pay in money; null while either part is unknown. */
function amountDue(total: Amount, coins: Amount = 0n) {
  return total === null || coins === null ? null : BigInt(total) - BigInt(coins);
}

function isOrderAmount(value: string) {
  return parseStoreOrderAmount(value) !== null;
}

function isOrderUnitQuantity(value: string) {
  return parseStoreOrderQuantity(value) !== undefined;
}

/** Fills the "{quantity}" and "{units}" of a points sentence. */
export function storeOrderPointsText(
  { quota_quantity, quota_units }: StoreOrderLinePoints,
  template: string,
) {
  return template
    .replace("{quantity}", String(quota_quantity))
    .replace("{units}", String(quota_units));
}

export function StoreOrderCreateProducts({
  status,
  lines,
  preview,
  suggestion,
  suggestionPending,
  suggestionFeedback,
  points,
  showErrors,
  disabled,
  productsError,
  lineErrors,
  onPicker,
  onEdit,
  onRemove,
  onStockReceived,
}: {
  status: StoreOrderInitialStatus;
  lines: Lines;
  preview: Preview;
  /** The Backend's proposal for these lines: Farms and their stock today. */
  suggestion?: StoreOrderFarmOptions;
  suggestionPending?: boolean;
  suggestionFeedback?: ReactNode;
  /** CSA points per Product; empty when the order cannot use them. */
  points?: ReadonlyMap<string, StoreOrderLinePoints>;
  showErrors: boolean;
  disabled: boolean;
  /** `true` only colours the picker; the words are told above the form. */
  productsError?: FieldError;
  lineErrors?: Record<string, LineFieldErrors>;
  onPicker: () => void;
  onEdit: (id: string, values: Partial<Omit<Lines[number], "product">>) => void;
  onRemove: (id: string) => void;
  /** Stock came in from a line's "+": read the Farms again; `false` when that read failed. */
  onStockReceived: () => Promise<boolean>;
}) {
  const heading = useId();
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const delivered = status === "delivered";
  const suggestedLines = new Map(suggestion?.lines.map((line) => [line.product_id, line]));
  const requestedQuantities = new Map(
    preview.farmOptionsInput?.lines.map((line) => [line.product_id, line.quantity]),
  );
  const listError =
    productsError ?? (showErrors && preview.errors.products ? copy.productsRequired : undefined);
  const listErrorId = `${heading}-error`;
  return (
    <DataListPaper component="section" aria-labelledby={heading} p="md">
      <Stack gap="md">
        <Group justify="space-between" gap="xs">
          <Title id={heading} order={2} size="md" fw={600}>
            {c.productsTitle}
          </Title>
          <Button
            type="button"
            size="sm"
            variant="default"
            leftSection={<IconPlus size={16} aria-hidden />}
            disabled={disabled || lines.length >= MAX_ORDER_LINES}
            aria-invalid={listError ? true : undefined}
            aria-describedby={typeof listError === "string" ? listErrorId : undefined}
            onClick={onPicker}
          >
            {copy.addProduct}
          </Button>
        </Group>
        {!lines.length && (
          <Text size="sm" c="dimmed">
            {copy.noProducts}
          </Text>
        )}
        {typeof listError === "string" && (
          <Text
            id={listErrorId}
            size="sm"
            c="danger"
            role="alert"
            tabIndex={-1}
            data-order-field-error
          >
            {listError}
          </Text>
        )}
        {suggestionFeedback}
        {lines.length > 0 && (
          <Stack component="ul" role="list" gap={0} m={0} p={0} className={classes.productList}>
            {lines.map((line, index) => {
              const {
                product,
                quantity,
                quantityLocale,
                quantityRejected,
                unitPrice,
                unitPriceRejected,
              } = line;
              const name = storeOrderProductName(product, locale);
              const productLabel = `${heading}-${product.id}`;
              const errors = preview.errors.lines[product.id];
              const serverErrors = lineErrors?.[product.id];
              const suggested = suggestedLines.get(product.id);
              const requested = requestedQuantities.get(product.id);
              const byWeight = product.sale_mode === "weight";
              const weightCopy = commerceWeightCopy(locale);
              const quantityLabel = byWeight ? weightCopy.quantity : c.quantity;
              const quantityError = byWeight ? weightCopy.quantityError : copy.quantityError;
              const unitPriceLabel = byWeight ? weightCopy.price : copy.unitPriceVnd;
              const removeLabel = copy.removeProduct.replace("{product}", name);
              const linePoints = points?.get(product.id);
              let pointsText: string | undefined;
              if (
                line.useQuota &&
                linePoints?.quota_quantity !== undefined &&
                requested !== undefined
              ) {
                const left = requested - linePoints.quota_quantity;
                const price = unitPriceRejected ? null : parseStoreOrderAmount(unitPrice);
                // Points never pay for a weighed Product, so cash is price times quantity.
                pointsText = [
                  linePoints.quota_quantity
                    ? storeOrderPointsText(linePoints, copy.pointsPaid)
                    : linePoints.quota_eligible === false
                      ? copy.pointsUnavailable
                      : copy.quotaInsufficient,
                  !left
                    ? copy.pointsNothingLeft
                    : price !== null &&
                      copy.pointsCashLeft
                        .replace("{quantity}", String(left))
                        .replace("{price}", money(price, locale))
                        .replace("{amount}", money(price * BigInt(left), locale)),
                ]
                  .filter(Boolean)
                  .join(" · ");
              }
              return (
                <Box component="li" key={product.id} miw={0} aria-labelledby={productLabel}>
                  {index > 0 && <Divider my="sm" aria-hidden />}
                  <Stack gap="xs">
                    <Group justify="space-between" align="flex-start" gap="xs" wrap="nowrap">
                      <Stack gap={4} miw={0}>
                        <Text id={productLabel} size="md" fw={600}>
                          {name}
                        </Text>
                        <Text size="sm" c="dimmed">
                          {product.sku} · {formatDecimalInput(product.unit_size)}{" "}
                          {locale === "vi" ? product.unit_label_vi : product.unit_label_en}
                        </Text>
                      </Stack>
                      <Group gap="xs" wrap="nowrap" align="flex-start" ms="auto">
                        <Tooltip label={removeLabel}>
                          <ActionIcon
                            aria-label={removeLabel}
                            type="button"
                            variant="subtle"
                            color="danger"
                            disabled={disabled}
                            onClick={() => onRemove(product.id)}
                          >
                            <IconTrash size={17} aria-hidden />
                          </ActionIcon>
                        </Tooltip>
                      </Group>
                    </Group>
                    {(serverErrors?.product ??
                      (errors?.product ? copy.productUnavailable : undefined)) && (
                      <Text size="sm" c="danger" role="alert" tabIndex={-1} data-order-field-error>
                        {serverErrors?.product ?? copy.productUnavailable}
                      </Text>
                    )}
                    <Box className={lineControls.controls}>
                      <AdminQuantityInput
                        className={`${lineControls.field} ${classes.quantityField}`}
                        label={quantityLabel}
                        aria-label={`${quantityLabel} · ${name}`}
                        inputWrapperOrder={["label", "input", "description", "error"]}
                        decimalSeparator={byWeight ? (locale === "vi" ? "," : ".") : undefined}
                        isValidValue={byWeight ? undefined : isOrderUnitQuantity}
                        required
                        disabled={disabled}
                        reportRejectedKeys
                        rejected={quantityRejected}
                        onRejectedEdit={() => onEdit(product.id, { quantityRejected: true })}
                        value={
                          byWeight ? weightDraftText(quantity, quantityLocale, locale) : quantity
                        }
                        error={
                          quantityRejected
                            ? t.common.numericInput.editRejected
                            : (serverErrors?.quantity ??
                              (showErrors && errors?.quantity ? quantityError : undefined))
                        }
                        onValueChange={(value) =>
                          onEdit(product.id, {
                            quantity: value,
                            quantityLocale: byWeight ? locale : undefined,
                            quantityRejected: false,
                          })
                        }
                      />
                      <AdminMoneyInput
                        className={`${lineControls.field} ${classes.priceField}`}
                        label={unitPriceLabel}
                        aria-label={`${unitPriceLabel} · ${name}`}
                        perKilogram={byWeight}
                        required
                        value={unitPrice}
                        isValidValue={isOrderAmount}
                        disabled={disabled}
                        rejected={unitPriceRejected}
                        onRejectedEdit={() => onEdit(product.id, { unitPriceRejected: true })}
                        error={
                          unitPriceRejected
                            ? t.common.numericInput.editRejected
                            : (serverErrors?.unitPrice ??
                              (showErrors && errors?.unitPrice ? copy.moneyError : undefined))
                        }
                        onValueChange={(unitPrice) =>
                          onEdit(product.id, { unitPrice, unitPriceRejected: false })
                        }
                      />
                      {!delivered && (
                        <StoreOrderFarmSelect
                          name={name}
                          saleMode={product.sale_mode ?? "unit"}
                          choice={line}
                          options={suggested}
                          requested={requested}
                          pending={Boolean(suggestionPending)}
                          disabled={disabled}
                          error={serverErrors?.farm}
                          missing={Boolean(showErrors && errors?.farm)}
                          action={
                            <StockReceiptAction
                              product={{
                                id: product.id,
                                name,
                                saleMode: product.sale_mode ?? "unit",
                              }}
                              requested={requested}
                              available={storeOrderFarmAvailability(suggested)}
                              initialFarmId={line.farmId || line.rejectedFarmId}
                              // Until the Farms are read, the line's need has nothing to meet.
                              disabled={disabled || Boolean(suggestionPending)}
                              onSaved={async ({ farmId, covers }) => {
                                // Chosen once the Farms show the new stock, not over the old.
                                const read = await onStockReceived();
                                if (read && covers)
                                  onEdit(product.id, { farmId, rejectedFarmId: undefined });
                              }}
                            />
                          }
                          onChange={(farmId) =>
                            onEdit(product.id, { farmId, rejectedFarmId: undefined })
                          }
                        />
                      )}
                    </Box>
                    {linePoints && (linePoints.quota_eligible || line.useQuota) && (
                      <Group gap="sm">
                        <Checkbox
                          label={copy.useQuota}
                          aria-label={`${copy.useQuota} · ${name}`}
                          checked={Boolean(line.useQuota)}
                          disabled={disabled}
                          onChange={(event) =>
                            onEdit(product.id, { useQuota: event.currentTarget.checked })
                          }
                        />
                        {pointsText && (
                          <Text size="sm" fw={500}>
                            {pointsText}
                          </Text>
                        )}
                      </Group>
                    )}
                  </Stack>
                </Box>
              );
            })}
          </Stack>
        )}
      </Stack>
    </DataListPaper>
  );
}

export function StoreOrderCreatePricing({
  status,
  rawShipping,
  shippingRejected,
  disabled,
  showErrors,
  preview,
  quote,
  shippingError,
  onShippingChange,
  couponCode,
  couponInvalid,
  onCouponChange,
  coinBalance,
  useCoins = false,
  onUseCoinsChange,
}: {
  status: StoreOrderInitialStatus;
  rawShipping: string;
  shippingRejected?: boolean;
  disabled: boolean;
  showErrors: boolean;
  preview: Preview;
  quote?: StoreOrderQuote;
  /** `true` only colours the field; the words are told above the form. */
  shippingError?: FieldError;
  onShippingChange: (value: string, rejected?: boolean) => void;
  /** Present only while the order may take a code; a quote shows the code's terms instead. */
  couponCode?: string;
  couponInvalid?: boolean;
  onCouponChange?: (code: string) => void;
  /** The buyer's coins; absent for a guest and until they are read. */
  coinBalance?: number;
  useCoins?: boolean;
  onUseCoinsChange?: (use: boolean) => void;
}) {
  const heading = useId();
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const total = quote?.total_vnd ?? (preview.errors.total ? null : preview.total);
  // Core counts the coins in a quote; until then the form shows what the known balance gives.
  const coins = quote
    ? quote.coins_used
    : !useCoins
      ? undefined
      : coinBalance === undefined || total === null
        ? null
        : storeOrderCoins(coinBalance, total);

  return (
    <Paper component="section" aria-labelledby={heading} p="md">
      <Stack gap="sm">
        <Title id={heading} order={2} size="md" fw={600}>
          {c.paymentSummary}
        </Title>
        <StoreOrderAmounts
          status={status}
          subtotal={quote?.subtotal_vnd ?? preview.subtotal}
          coupon={quote?.coupon}
          discount={quote?.discount_amount_vnd}
          couponEditor={
            quote || !onCouponChange ? undefined : (
              <TextInput
                aria-label={copy.couponField}
                maxLength={COUPON_CODE_MAX_LENGTH}
                autoCapitalize="characters"
                miw={0}
                w="11rem"
                maw="100%"
                disabled={disabled}
                value={couponCode ?? ""}
                onChange={(event) => onCouponChange(event.currentTarget.value.toUpperCase())}
                error={couponInvalid}
              />
            )
          }
          shipping={quote?.shipping_fee_vnd ?? preview.fee}
          total={total}
          coins={coins}
          coinsEditor={
            quote || coinBalance === undefined || (coinBalance === 0 && !useCoins) ? undefined : (
              <Checkbox
                label={copy.useCoinsBalance.replace("{xu}", formatXu(String(coinBalance), locale))}
                checked={useCoins}
                disabled={disabled}
                onChange={(event) => onUseCoinsChange?.(event.currentTarget.checked)}
              />
            )
          }
          shippingEditor={
            quote ? undefined : (
              <AdminMoneyInput
                aria-label={copy.shippingFeeVnd}
                isValidValue={isOrderAmount}
                required
                miw={0}
                w="11rem"
                maw="100%"
                value={rawShipping}
                disabled={disabled}
                rejected={shippingRejected}
                onRejectedEdit={() => onShippingChange(rawShipping, true)}
                onValueChange={(value) => onShippingChange(value)}
                error={
                  shippingRejected
                    ? t.common.numericInput.editRejected
                    : (shippingError ??
                      (showErrors && preview.errors.shippingFee ? copy.moneyError : undefined))
                }
              />
            )
          }
        />
        <StoreOrderProspectiveStatus status={status} total={total} coins={coins} />
        {preview.errors.total && (
          <Text size="sm" c="danger" role="alert" tabIndex={-1} data-order-field-error>
            {copy.totalError}
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

export function StoreOrderAmounts({
  status,
  subtotal,
  coupon,
  discount,
  couponEditor,
  shipping,
  total,
  coins,
  coinsEditor,
  shippingEditor,
}: {
  status: StoreOrderInitialStatus;
  subtotal: Amount;
  /** Only a quote knows the code's discount. */
  coupon?: StoreOrderQuote["coupon"];
  discount?: Amount;
  /** The code field while the Admin is still editing; a quote shows the discount instead. */
  couponEditor?: ReactNode;
  shipping: Amount;
  total: Amount;
  /** Absent when the order uses none; null while the count is unknown. */
  coins?: Amount;
  /** The tick that uses them, while the Admin is still editing. */
  coinsEditor?: ReactNode;
  shippingEditor?: ReactNode;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);

  return (
    <Stack gap="xs">
      <Stack component="dl" m={0} gap="xs">
        <PaymentRow label={c.listedSubtotal}>{money(subtotal, locale)}</PaymentRow>
        {couponEditor && <PaymentRow label={copy.couponField}>{couponEditor}</PaymentRow>}
        {coupon && (
          <PaymentRow
            label={`${c.discount} (${couponOffer(coupon, locale)})`}
            caption={`${c.discountCode}: ${coupon.code}`}
          >
            −{money(discount, locale)}
          </PaymentRow>
        )}
        <PaymentRow label={shippingEditor ? copy.shippingFeeVnd : c.shippingFee}>
          {shippingEditor ?? money(shipping, locale)}
        </PaymentRow>
      </Stack>
      <Divider />
      <Box component="dl" m={0}>
        <PaymentRow label={status === "delivered" ? copy.recordedTotal : c.total} emphasis>
          <Text component="span" size={total !== null ? "lg" : "sm"} fw={700}>
            {money(total, locale)}
          </Text>
        </PaymentRow>
      </Box>
      {(coinsEditor || coins !== undefined) && (
        <Stack component="dl" m={0} gap="xs">
          <PaymentRow label={coinsEditor ?? copy.useCoins}>
            {coins !== undefined && (coins === null ? "—" : `−${formatXu(String(coins), locale)}`)}
          </PaymentRow>
          {coins !== undefined && (
            <PaymentRow label={c.amountDue} emphasis>
              {money(amountDue(total, coins), locale)}
            </PaymentRow>
          )}
        </Stack>
      )}
    </Stack>
  );
}

export function StoreOrderProspectiveStatus({
  status,
  total,
  coins,
}: {
  status: StoreOrderInitialStatus;
  total: Amount;
  coins?: Amount;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const delivered = status === "delivered";
  // Coins covering a waiting order count as payment once its quantities are prepared.
  const paymentStatus =
    total === null
      ? null
      : BigInt(total) === 0n
        ? "not_required"
        : delivered && amountDue(total, coins) === 0n
          ? "received"
          : "unconfirmed";

  return (
    <Stack component="dl" m={0} gap="xs">
      <PaymentRow label={copy.expectedStatus}>
        <StoreOrderStatusBadge
          order={{
            status:
              delivered && paymentStatus && paymentStatus !== "unconfirmed" ? "completed" : status,
            payment_status: paymentStatus ?? "unconfirmed",
          }}
        />
      </PaymentRow>
      <PaymentRow label={c.detailPaymentStatus}>
        {paymentStatus ? <StoreOrderPaymentStatus status={paymentStatus} /> : "—"}
      </PaymentRow>
    </Stack>
  );
}
