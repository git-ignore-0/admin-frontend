"use client";

import type { AdminLocale } from "@/lib/admin-i18n";
import {
  formatCommercePrice,
  formatCommerceQuantity,
  weightDraftText,
} from "@/lib/commerce-quantity";
import { commerceWeightCopy } from "@/lib/commerce-weight-copy";
import {
  ActionIcon,
  Box,
  Button,
  Divider,
  Group,
  Input,
  Paper,
  Stack,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useId, type ReactNode } from "react";

import { AdminMoneyInput } from "@/components/admin-money-input";
import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DataListPaper } from "@/components/data-list-paper";
import { PaymentRow, StoreOrderPaymentStatus } from "@/components/store-order-summary";
import { StoreOrderStatusBadge } from "@/components/store-order-status";
import {
  MAX_ORDER_LINES,
  type StoreOrderKind,
  type StoreOrderQuote,
} from "@/lib/admin-store-order-api";
import { formatDecimalInput } from "@/lib/numeric-input";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import {
  parseStoreOrderAmount,
  parseStoreOrderQuantity,
  storeOrderProductName,
  type StoreOrderDraft,
  type validateStoreOrderDraft,
} from "@/lib/store-order-draft";
import { formatStoreMoney } from "@/lib/store-orders";
import { storeOrdersCopy, storeShippingDiscountReason } from "@/lib/store-orders-copy";
import type { StoreProduct } from "@/lib/types";
import classes from "./store-order-create-products.module.css";

type Lines = StoreOrderDraft<StoreProduct>["lines"];
type Preview = ReturnType<typeof validateStoreOrderDraft>;
type Amount = bigint | string | null;
type LineError = Partial<Record<"product" | "quantity" | "unitPrice", string>>;

function money(value: Amount | undefined, locale: "vi" | "en") {
  return value == null ? "—" : formatStoreMoney(String(value), locale);
}

function isOrderAmount(value: string) {
  return parseStoreOrderAmount(value) !== null;
}

function isOrderUnitQuantity(value: string) {
  return parseStoreOrderQuantity(value) !== undefined;
}

function purchaseRange(product: StoreProduct, locale: AdminLocale) {
  const {
    min_order_quantity: minimum,
    max_order_quantity: maximum,
    available_quantity: available,
  } = product;
  if (minimum === undefined || maximum === undefined || available === undefined) return;
  const copy = commerceWeightCopy(locale);
  const kg = (quantity: number) => formatCommerceQuantity(quantity, "weight", locale);
  return maximum === 0
    ? copy.belowMinimum.replace("{available}", kg(available)).replace("{min}", kg(minimum))
    : copy.range.replace("{min}", kg(minimum)).replace("{max}", kg(maximum));
}

export function StoreOrderCreateProducts({
  kind,
  lines,
  preview,
  quote,
  showErrors,
  disabled,
  productsError,
  lineErrors,
  onPicker,
  onEdit,
  onRemove,
}: {
  kind: StoreOrderKind;
  lines: Lines;
  preview: Preview;
  quote?: StoreOrderQuote;
  showErrors: boolean;
  disabled: boolean;
  productsError?: string;
  lineErrors?: Record<string, LineError>;
  onPicker: () => void;
  onEdit: (id: string, values: Partial<Omit<Lines[number], "product">>) => void;
  onRemove: (id: string) => void;
}) {
  const heading = useId();
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const historical = kind === "historical";
  const estimated = !historical && !quote;
  const quotedLines = new Map(quote?.lines.map((line) => [line.product_id, line]));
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
            aria-describedby={listError ? listErrorId : undefined}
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
        {listError && (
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
              const quoted = quotedLines.get(product.id);
              const maximum = preview.exceededAvailability.get(product.id);
              let availabilityDescription =
                !historical && product.sale_mode === "weight"
                  ? purchaseRange(product, locale)
                  : undefined;
              if (maximum !== undefined) {
                const stock =
                  availabilityDescription ??
                  copy.availableQuantity.replace(
                    "{count}",
                    formatCommerceQuantity(maximum, product.sale_mode, locale),
                  );
                availabilityDescription = `${stock} · ${copy.aboveAvailability}`;
              }
              const byWeight = product.sale_mode === "weight";
              const weightCopy = commerceWeightCopy(locale);
              const quantityLabel = byWeight ? weightCopy.quantity : c.quantity;
              const quantityError = byWeight ? weightCopy.quantityError : copy.quantityError;
              const unitPriceLabel = byWeight ? weightCopy.price : copy.unitPriceVnd;
              const removeLabel = copy.removeProduct.replace("{product}", name);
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
                      <Stack gap={4} miw={0} maw="45%" ms="auto" ta="end">
                        <Text size="md" fw={600} className={classes.numeric}>
                          {money(quoted?.subtotal_vnd ?? preview.perLine.get(product.id), locale)}
                        </Text>
                        <Text size="sm" c="dimmed">
                          {estimated ? copy.estimatedAmount : copy.amount}
                        </Text>
                      </Stack>
                    </Group>
                    {serverErrors?.product && (
                      <Text size="sm" c="danger" role="alert" tabIndex={-1} data-order-field-error>
                        {serverErrors.product}
                      </Text>
                    )}
                    <Box className={classes.productControls}>
                      <AdminQuantityInput
                        className={classes.productField}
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
                        description={availabilityDescription}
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
                      {historical ? (
                        <AdminMoneyInput
                          className={classes.productField}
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
                      ) : (
                        <Input.Wrapper
                          className={classes.productField}
                          label={quoted ? copy.unitPrice : copy.referenceUnitPrice}
                          labelElement="div"
                        >
                          <Text size="sm" fw={500} className={classes.referencePrice}>
                            {formatCommercePrice(
                              quoted?.unit_price_vnd ?? product.retail_price_vnd,
                              locale,
                              product.sale_mode,
                            )}
                          </Text>
                        </Input.Wrapper>
                      )}
                      <Tooltip label={removeLabel}>
                        <ActionIcon
                          className={classes.removeProduct}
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
                    </Box>
                  </Stack>
                </Box>
              );
            })}
          </Stack>
        )}
        {lines.length > 0 && (
          <>
            <Divider />
            <Box component="dl" m={0}>
              <PaymentRow label={estimated ? copy.estimatedSubtotal : c.listedSubtotal} emphasis>
                {money(quote?.subtotal_vnd ?? preview.subtotal, locale)}
              </PaymentRow>
            </Box>
          </>
        )}
      </Stack>
    </DataListPaper>
  );
}

export function StoreOrderCreatePricing({
  kind,
  rawShipping,
  shippingRejected,
  disabled,
  showErrors,
  preview,
  quote,
  shippingError,
  onShippingChange,
}: {
  kind: StoreOrderKind;
  rawShipping: string;
  shippingRejected?: boolean;
  disabled: boolean;
  showErrors: boolean;
  preview: Preview;
  quote?: StoreOrderQuote;
  shippingError?: string;
  onShippingChange: (value: string, rejected?: boolean) => void;
}) {
  const heading = useId();
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const historical = kind === "historical";
  const total = quote?.total_vnd ?? (preview.errors.total ? null : preview.total);

  return (
    <Paper component="section" aria-labelledby={heading} p="md">
      <Stack gap="sm">
        <Title id={heading} order={2} size="md" fw={600}>
          {c.paymentSummary}
        </Title>
        <StoreOrderAmounts
          kind={kind}
          subtotal={quote?.subtotal_vnd ?? preview.subtotal}
          shipping={quote?.shipping_fee_vnd ?? preview.fee}
          total={total}
          authoritative={Boolean(quote) || historical}
          shippingDiscountReason={quote?.shipping_discount_reason}
          shippingEditor={
            historical && !quote ? (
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
            ) : undefined
          }
        />
        <StoreOrderProspectiveStatus kind={kind} total={total} />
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
  kind,
  subtotal,
  shipping,
  total,
  authoritative,
  shippingDiscountReason,
  shippingEditor,
}: {
  kind: StoreOrderKind;
  subtotal: Amount;
  shipping: Amount;
  total: Amount;
  authoritative: boolean;
  shippingDiscountReason?: StoreOrderQuote["shipping_discount_reason"];
  shippingEditor?: ReactNode;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);

  return (
    <Stack gap="xs">
      <Stack component="dl" m={0} gap="xs">
        <PaymentRow label={authoritative ? c.listedSubtotal : copy.estimatedSubtotal}>
          {money(subtotal, locale)}
        </PaymentRow>
        <PaymentRow label={shippingEditor ? copy.shippingFeeVnd : c.shippingFee}>
          {shippingEditor ?? money(authoritative ? shipping : null, locale)}
        </PaymentRow>
        {shippingDiscountReason && (
          <PaymentRow label={c.shippingDiscount}>
            {storeShippingDiscountReason(shippingDiscountReason, locale)}
          </PaymentRow>
        )}
      </Stack>
      <Divider />
      <Box component="dl" m={0}>
        <PaymentRow label={kind === "historical" ? copy.recordedTotal : c.total} emphasis>
          <Text component="span" size={authoritative && total !== null ? "lg" : "sm"} fw={700}>
            {money(authoritative ? total : null, locale)}
          </Text>
        </PaymentRow>
      </Box>
    </Stack>
  );
}

export function StoreOrderProspectiveStatus({
  kind,
  total,
}: {
  kind: StoreOrderKind;
  total: Amount;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const historical = kind === "historical";
  const paymentStatus =
    total === null
      ? historical
        ? null
        : "unconfirmed"
      : BigInt(total) === 0n
        ? "not_required"
        : historical
          ? "received"
          : "unconfirmed";

  return (
    <Stack component="dl" m={0} gap="xs">
      <PaymentRow label={copy.expectedStatus}>
        <StoreOrderStatusBadge
          order={{
            status: historical ? "delivered" : "pending_review",
            workflow_version: 2,
            refund_status: null,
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
