"use client";

import { formatCommerceQuantity, weightDraftText } from "@/lib/commerce-quantity";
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
import { FormSelect } from "@/components/nfv-controls";
import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DataListPaper } from "@/components/data-list-paper";
import { PaymentRow, StoreOrderPaymentStatus } from "@/components/store-order-summary";
import { StoreOrderStatusBadge } from "@/components/store-order-status";
import {
  MAX_ORDER_LINES,
  type StoreOrderInitialStatus,
  type StoreOrderFarmOptions,
  type StoreOrderLinePoints,
  type StoreOrderQuote,
} from "@/lib/admin-store-order-api";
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

type Lines = StoreOrderDraft<StoreProduct>["lines"];
type Preview = ReturnType<typeof validateStoreOrderDraft>;
type Amount = bigint | string | null;

function money(value: Amount | undefined, locale: "vi" | "en") {
  return value == null ? "—" : formatStoreMoney(String(value), locale);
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
              const formatQuantity = (value: number) =>
                formatCommerceQuantity(value, product.sale_mode, locale);
              const hasEnoughStock = suggested?.farms.some(
                (farm) => requested !== undefined && farm.available_quantity >= requested,
              );
              const rejectedFarm = suggested?.farms.find(
                (farm) => farm.farm_id === line.rejectedFarmId,
              );
              let farmError: string | undefined;
              if (
                rejectedFarm &&
                requested !== undefined &&
                rejectedFarm.available_quantity < requested
              ) {
                farmError = copy.farmInsufficient
                  .replace("{name}", rejectedFarm.farm_name)
                  .replace("{available}", formatQuantity(rejectedFarm.available_quantity))
                  .replace("{quantity}", formatQuantity(requested));
              } else if (line.rejectedFarmId && suggested && !rejectedFarm) {
                farmError = copy.farmInvalid;
              }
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
                    <Box className={classes.productControls}>
                      <AdminQuantityInput
                        className={`${classes.productField} ${classes.quantityField}`}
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
                        className={`${classes.productField} ${classes.priceField}`}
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
                        <FormSelect
                          className={classes.farmField}
                          label={copy.farm}
                          // Notes go under the field, so it stays level with quantity and price.
                          inputWrapperOrder={["label", "input", "description", "error"]}
                          aria-label={`${copy.farm} · ${name}`}
                          required
                          // Notes sit inside the empty field, so they never move the rows below.
                          placeholder={
                            suggested && !hasEnoughStock
                              ? suggested.farms.some((farm) => farm.available_quantity > 0)
                                ? copy.noFarmForQuantity
                                : copy.noFarm
                              : suggestionPending
                                ? copy.farmWaiting
                                : copy.farmPlaceholder
                          }
                          disabled={disabled || !suggested}
                          value={line.farmId || null}
                          error={
                            serverErrors?.farm ??
                            farmError ??
                            (showErrors && errors?.farm ? copy.farmRequired : undefined)
                          }
                          data={(suggested?.farms ?? []).map((farm) => ({
                            value: farm.farm_id,
                            disabled:
                              requested === undefined || farm.available_quantity < requested,
                            label: copy.farmOption
                              .replace("{name}", farm.farm_name)
                              .replace("{count}", formatQuantity(farm.available_quantity)),
                          }))}
                          onChange={(farmId) =>
                            onEdit(product.id, { farmId: farmId ?? "", rejectedFarmId: undefined })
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
}) {
  const heading = useId();
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const total = quote?.total_vnd ?? (preview.errors.total ? null : preview.total);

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
        <StoreOrderProspectiveStatus status={status} total={total} />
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
    </Stack>
  );
}

export function StoreOrderProspectiveStatus({
  status,
  total,
}: {
  status: StoreOrderInitialStatus;
  total: Amount;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const paymentStatus =
    total === null ? null : BigInt(total) === 0n ? "not_required" : "unconfirmed";

  return (
    <Stack component="dl" m={0} gap="xs">
      <PaymentRow label={copy.expectedStatus}>
        <StoreOrderStatusBadge
          order={{
            status:
              status === "delivered" && paymentStatus === "not_required" ? "completed" : status,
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
