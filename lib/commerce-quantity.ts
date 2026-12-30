import type { AdminLocale } from "@/lib/admin-i18n";
import {
  MAX_POSITIVE_INTEGER,
  parsePositiveInteger,
  type NumericInputResult,
} from "@/lib/numeric-input";

export type CommerceSaleMode = "unit" | "weight";
export const MAX_ORDER_QUANTITY = 999;

export function isCommerceSaleMode(value: unknown): value is CommerceSaleMode {
  return value === "unit" || value === "weight";
}

export function commerceOrderLimit(mode: CommerceSaleMode = "unit") {
  return mode === "weight" ? MAX_POSITIVE_INTEGER : MAX_ORDER_QUANTITY;
}

export function commerceAvailableOrderMaximum(
  available: number,
  minimum: number,
  mode: CommerceSaleMode = "unit",
) {
  return available < minimum ? 0 : Math.min(available, commerceOrderLimit(mode));
}

export function commercePriceBasis(mode: CommerceSaleMode = "unit") {
  return mode === "weight" ? 1000 : 1;
}

export function formatCommerceMoney(value: string, locale: AdminLocale) {
  const amount = /^\d+$/u.test(value) ? BigInt(value) : 0n;
  return new Intl.NumberFormat(locale === "vi" ? "vi-VN" : "en-US", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(amount);
}

/** Coins, worth one đồng each. */
export function formatXu(value: string, locale: AdminLocale) {
  return `${new Intl.NumberFormat(locale).format(/^\d+$/u.test(value) ? BigInt(value) : 0n)} xu`;
}

export function formatCommercePrice(value: string, locale: AdminLocale, mode?: CommerceSaleMode) {
  const amount = formatCommerceMoney(value, locale);
  return mode === "weight" ? `${amount}/kg` : amount;
}

export function parseCommerceQuantity(
  raw: string,
  {
    saleMode = "unit",
    locale,
    min = 1,
    max = MAX_POSITIVE_INTEGER,
  }: {
    saleMode?: CommerceSaleMode;
    locale: AdminLocale;
    min?: number;
    max?: number;
  },
): NumericInputResult {
  if (saleMode === "unit") return parsePositiveInteger(raw, { max });
  if (!raw) return { error: "required" };
  const match = (locale === "vi" ? /^(\d+)(?:,(\d{1,3}))?$/u : /^(\d+)(?:\.(\d{1,3}))?$/u).exec(
    raw,
  );
  if (!match) return { error: "decimal_format" };
  const digits = match[1] + (match[2] ?? "").padEnd(3, "0");
  if (min === 0 && /^0+$/u.test(digits)) return { value: 0 };
  const grams = parsePositiveInteger(digits, { max });
  if (grams.value !== undefined && grams.value < min) return { error: "integer_range" };
  return grams;
}

export function formatWeightKg(grams: number, locale: AdminLocale, grouped = true) {
  // A ledger opening or closing can be below zero; format the size, then the sign.
  const sign = grams < 0 ? "-" : "";
  const value = BigInt(Math.abs(grams));
  const kg = value / 1000n;
  const whole = grouped ? new Intl.NumberFormat(locale).format(kg) : String(kg);
  const fraction = String(value % 1000n)
    .padStart(3, "0")
    .replace(/0+$/u, "");
  return sign + (fraction ? whole + (locale === "vi" ? "," : ".") + fraction : whole);
}

export function weightDraftText(
  raw: string,
  inputLocale: AdminLocale | undefined,
  locale: AdminLocale,
) {
  if (!inputLocale || inputLocale === locale) return raw;
  const { value } = parseCommerceQuantity(raw, { saleMode: "weight", locale: inputLocale });
  return value === undefined ? raw : formatWeightKg(value, locale, false);
}

export function formatCommerceQuantity(
  quantity: number,
  mode: CommerceSaleMode | undefined,
  locale: AdminLocale,
) {
  return mode === "weight"
    ? `${formatWeightKg(quantity, locale)} kg`
    : new Intl.NumberFormat(locale).format(quantity);
}

export function commerceLineSubtotalVnd(
  mode: CommerceSaleMode | undefined,
  quantity: number,
  price: bigint,
) {
  const basis = BigInt(commercePriceBasis(mode));
  return (BigInt(quantity) * price + basis / 2n) / basis;
}
