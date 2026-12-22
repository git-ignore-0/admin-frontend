import type { AdminDictionary, AdminLocale } from "@/lib/admin-i18n";
import { adminDateInputToIso } from "@/lib/admin-date";
import { formatZonedDateTimeInput } from "@/lib/zoned-date-time";
import { requireResponseEntity } from "@/lib/api-response";
import { invalidApiResponse, isApiObject, requestErrorMessage } from "@/lib/client-error";
import { formatMembershipMoney } from "@/lib/membership-format";

export type CouponStatus = "active" | "inactive" | "scheduled" | "expired" | "exhausted";
export type CouponDiscountType = "percent" | "fixed";
export type CouponPaymentType = "full" | "installment";
export const applicationScopes = ["csa", "store", "both"] as const;
export type CouponApplicationScope = (typeof applicationScopes)[number];

export type AdminCoupon = {
  id: string;
  application_scope?: CouponApplicationScope;
  code: string;
  discount_type: CouponDiscountType;
  discount_value: string;
  maximum_discount_amount: string | null;
  usage_limit: number;
  used_count: number;
  starts_at: string;
  expires_at: string;
  is_active: boolean;
  status: CouponStatus;
  package_ids: string[];
  price_option_ids: string[];
  payment_types: CouponPaymentType[];
  installment_counts: number[];
  minimum_amount: string | null;
  scope: {
    packages: Array<{ id: string; name: string }>;
    price_options: Array<{ id: string; package_id: string; duration_months: number }>;
    payment_types: CouponPaymentType[];
    installment_counts: number[];
  };
  created_at: string;
  updated_at: string;
};

export function requireAdminCoupon(row: AdminCoupon, id?: string) {
  requireResponseEntity(row, id);
  const money = (value: unknown) => typeof value === "string" && /^\d+(?:\.\d+)?$/u.test(value);
  if (
    typeof row.code !== "string" ||
    !["percent", "fixed"].includes(row.discount_type) ||
    !["active", "inactive", "scheduled", "expired", "exhausted"].includes(row.status) ||
    (row.application_scope !== undefined && !applicationScopes.includes(row.application_scope)) ||
    typeof row.is_active !== "boolean" ||
    !money(row.discount_value) ||
    (row.maximum_discount_amount !== null && !money(row.maximum_discount_amount)) ||
    (row.minimum_amount !== null && !money(row.minimum_amount)) ||
    !Number.isSafeInteger(row.usage_limit) ||
    row.usage_limit < 1 ||
    !Number.isSafeInteger(row.used_count) ||
    row.used_count < 0 ||
    ![row.starts_at, row.expires_at].every(
      (date) => typeof date === "string" && Number.isFinite(Date.parse(date)),
    ) ||
    !isApiObject(row.scope) ||
    !Array.isArray(row.scope.packages) ||
    !Array.isArray(row.scope.price_options) ||
    !Array.isArray(row.scope.payment_types) ||
    !Array.isArray(row.scope.installment_counts)
  )
    throw invalidApiResponse();
  return row;
}

/** Core refuses a longer code. */
export const COUPON_CODE_MAX_LENGTH = 64;

export function couponOffer(
  coupon: Pick<AdminCoupon, "discount_type" | "discount_value">,
  locale: AdminLocale,
) {
  if (coupon.discount_type === "fixed")
    return formatMembershipMoney(coupon.discount_value.split(".")[0], locale);
  return `${coupon.discount_value.replace(/\.0+$/u, "")}%`;
}

export function couponScopeSummary(coupon: AdminCoupon, t: AdminDictionary) {
  const application = t.csaCoupons.applicationScopes[coupon.application_scope ?? "csa"];
  if (coupon.application_scope === "store") return application;
  const durationLabels = coupon.scope.price_options.map((item) =>
    t.csaCoupons.months.replace("{count}", String(item.duration_months)),
  );
  const paymentLabels = coupon.payment_types.map((type) => t.csaCoupons[type]);
  const countLabels = coupon.installment_counts.map((count) =>
    t.csaCoupons.count.replace("{count}", String(count)),
  );
  return [
    application,
    ...coupon.scope.packages.map((item) => item.name),
    ...durationLabels,
    ...paymentLabels,
    ...countLabels,
  ].join(" · ");
}

export function couponErrorMessage(error: unknown, t: AdminDictionary): string {
  if (!(error instanceof Error)) return t.common.requestFailed;
  if (Object.prototype.hasOwnProperty.call(t.csaCoupons.errors, error.message)) {
    return t.csaCoupons.errors[error.message as keyof typeof t.csaCoupons.errors];
  }
  return requestErrorMessage(error, t);
}

export function couponDateTimeInput(value: string) {
  return Number.isFinite(Date.parse(value))
    ? formatZonedDateTimeInput(value, "Asia/Ho_Chi_Minh")
    : "";
}

export function couponDateTimeToApi(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/u.exec(value);
  if (!match) return null;
  const [, date, hour, minute] = match;
  if (!adminDateInputToIso(`${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`))
    return null;
  if (Number(hour) > 23 || Number(minute) > 59) return null;
  return `${date}T${hour}:${minute}:00+07:00`;
}
