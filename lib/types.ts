import type { AdminCoupon } from "@/lib/csa-coupons";
import type { CommerceSaleMode } from "@/lib/commerce-quantity";
export type Locale = "vi" | "en";

export type PaginationMeta = { page: number; page_size: number; total: number };

export type StoreTranslation = { locale: "vi" | "en"; name: string; description: string };

export type StoreCategory = {
  id: string;
  parent_id: string | null;
  slug: string;
  sort_order: number;
  is_active: boolean;
  depth: number;
  has_children: boolean;
  product_count: number;
  translations: StoreTranslation[];
  created_at: string;
  updated_at: string;
};

export type ProductStatus = "draft" | "active" | "discontinued";

export type ProductLockReason = {
  code:
    | "stock_batch"
    | "legacy_supply"
    | "store_order"
    | "csa_hold"
    | "farm_link"
    | "csa_history"
    | "csa_quota"
    | "pending_supply_request"
    | "store_reservation";
  id?: string;
  farm_id?: string;
  farm_name_vi?: string;
  farm_name_en?: string;
  label?: string;
  /** For an order reason: a deleted order still blocks but cannot be opened. */
  deleted?: boolean;
};

type ProductCapability = { allowed: boolean; reasons: ProductLockReason[] };

export type ProductCapabilities = {
  edit_sale_mode?: ProductCapability;
  edit_identity: ProductCapability;
  edit_csa: ProductCapability;
  delete: ProductCapability;
};

export type StoreProduct = {
  price_basis_quantity?: number;
  min_order_quantity?: number;
  max_order_quantity?: number;
  available_quantity?: number;
  sale_mode?: CommerceSaleMode;
  id: string;
  category_id: string;
  category_slug: string;
  sku: string;
  slug: string;
  unit_size: string;
  unit_label_vi: string;
  unit_label_en: string;
  retail_price_vnd: string;
  csa_quota_group_id: string | null;
  csa_quota_group: Pick<MembershipProduct, "id" | "name" | "translations"> | null;
  csa_quota_cost: number;
  primary_image_id: string | null;
  primary_image: MediaAsset | null;
  status: ProductStatus;
  capabilities?: ProductCapabilities;
  translations: Array<
    StoreTranslation & {
      subtitle?: string;
      short_description: string;
      description_document?: TiptapDocument | null;
    }
  >;
  created_at: string;
  updated_at: string;
};

export type StoreProductDetail = StoreProduct & {
  capabilities: ProductCapabilities;
  version: number;
};

export const membershipStatuses = ["active", "frozen", "scheduled", "ended", "revoked"] as const;
export type MembershipStatus = (typeof membershipStatuses)[number];
export type MembershipQuotaPolicy = "expire" | "rollover";

export type WebsiteAccount = {
  id: string;
  name: string;
  email: string | null;
};

export type MembershipAuditActor = WebsiteAccount;

export type CSAContractSummary = {
  id: string;
  reference_code: string;
  status: "active" | "revoked";
};

export type CSAContractVersion = {
  id: string;
  version_number: number;
  version_reason: "issued" | "payment_confirmed" | "membership_revoked";
  contract_status: "active" | "revoked";
  created_at: string;
  available_locales: Array<"vi" | "en">;
  paid_amount?: string;
  remaining_amount?: string;
  paid_cycles?: number;
  total_cycles?: number;
};

export type AdminCSAContract = CSAContractSummary & {
  membership_id: string;
  user_id: string;
  available_locales: Array<"vi" | "en">;
  issued_at: string;
  revoked_at: string | null;
  revocation_reason: string | null;
  current_version?: CSAContractVersion | null;
  versions?: CSAContractVersion[];
};

export type MembershipProduct = {
  id: string;
  name: string;
  short_description: string;
  translations: Array<{
    locale: "vi" | "en";
    name: string;
    short_description: string;
  }>;
  unit_size: string;
  unit_label_vi: string;
  unit_label_en: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type MembershipPackageItem = {
  product_id: string;
  product_name: string;
  product_is_active?: boolean;
  short_description: string;
  product_translations?: MembershipProduct["translations"];
  unit_size: string;
  unit_label_vi: string;
  unit_label_en: string;
  quota_units: number;
  requested_locale?: "vi" | "en";
  content_locale?: "vi" | "en";
  is_fallback?: boolean;
  snapshot_complete?: boolean;
};

export type MembershipPackage = {
  id: string;
  name: string;
  description: string;
  translations: Array<{
    locale: "vi" | "en";
    name: string;
    description: string;
  }>;
  price_options: MembershipPackagePriceOption[];
  items: MembershipPackageItem[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type MembershipPackagePriceOption = {
  id: string;
  duration_months: number;
  monthly_price_vnd: string;
  total_price_vnd: string;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
  payment_plans?: AdminMembershipPaymentPlan[];
};

export type AdminMembershipPaymentPlan = {
  id: string;
  price_option_id: string;
  name: string;
  payment_type: "full" | "installment";
  total_amount: string;
  installment_count: number;
  initial_payment_amount: string | null;
  sort_order: number;
  is_active: boolean;
  in_use: boolean;
  installments: Array<{ sequence: number; amount: string; cycle_count: number }>;
};

export type MembershipQuota = {
  product_id: string;
  product_name: string;
  unit_size: string;
  unit_label_vi: string;
  unit_label_en: string;
  quota_units_per_cycle: number;
  remaining_units: number;
  requested_locale?: "vi" | "en";
  content_locale?: "vi" | "en";
  is_fallback?: boolean;
  snapshot_complete?: boolean;
};

export type MembershipCycle = {
  sequence: number;
  start_date: string;
  end_date: string;
  granted_at: string;
  quotas: Array<{
    product_id: string;
    product_name: string;
    granted_units: number;
    remaining_units: number;
    expired_units: number;
    snapshot_complete?: boolean;
  }>;
};

export type AdminMembership = {
  id: string;
  user_id: string;
  package_id: string;
  price_option_id: string;
  user: WebsiteAccount & { phone: string | null };
  status: MembershipStatus;
  package_name: string;
  package_description: string;
  requested_locale?: "vi" | "en";
  content_locale?: "vi" | "en";
  is_fallback?: boolean;
  snapshot_complete?: boolean;
  price_option: Pick<
    MembershipPackagePriceOption,
    "duration_months" | "monthly_price_vnd" | "total_price_vnd"
  >;
  duration_months: number;
  monthly_price_vnd: string;
  total_price_vnd: string;
  farmbrite_order_reference: string;
  quota_policy: MembershipQuotaPolicy;
  start_date: string;
  end_date: string;
  extension_end_date?: string;
  activated_at: string;
  current_slot?: boolean | null;
  revoked_at?: string | null;
  revoked_by?: MembershipAuditActor | null;
  revoke_reason?: string;
  quota?: MembershipQuota[];
  cycles?: MembershipCycle[];
  contract?: CSAContractSummary | null;
};

export type CSAPurchaseRequestStatus =
  "pending" | "payment_confirmed" | "approved" | "rejected" | "expired";

export type CSAPurchaseRefundStatus = "not_applicable" | "pending" | "completed";

export type CSAPurchasePayment = {
  id: string;
  installment_sequence: number;
  amount_due: string;
  amount_paid: string | null;
  cycle_count: number;
  status: "pending" | "reported" | "confirmed" | "rejected" | "overdue";
  due_at: string | null;
  confirmed_at: string | null;
  confirmed_by: { id: string; name: string } | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  note: string | null;
};

export type CSAPurchasePaymentSummary = {
  total_amount: string;
  paid_amount: string;
  remaining_amount: string;
  confirmed_installments: number;
  installment_count: number;
  paid_cycles: number;
  total_cycles: number;
};

export type CSAPurchaseRequest = {
  id: string;
  request_code: string;
  status: CSAPurchaseRequestStatus;
  payment_plan?: {
    id: string;
    name: string;
    payment_type: "full" | "installment";
    total_amount: string;
    installment_count: number;
    initial_payment_amount: string | null;
    installments: Array<{ sequence: number; amount: string; cycle_count: number }>;
  } | null;
  payments?: CSAPurchasePayment[];
  payment_summary?: CSAPurchasePaymentSummary | null;
  contract?: CSAContractSummary | null;
  user: WebsiteAccount | null;
  membership_id: string | null;
  name: string;
  phone: string;
  province_code: string;
  ward_code: string;
  address: string;
  package_snapshot: { id: string; name: string };
  price_option_snapshot: { id: string; name: string; duration_months: number };
  amount: string;
  initial_payment_amount?: string | null;
  currency: string;
  transfer_content: string;
  bank_bin: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  payment_config_version: number;
  expires_at: string | null;
  expired_at: string | null;
  expired_reason: string | null;
  payment_confirmed_at: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  approved_by: { id: string; name: string } | null;
  rejected_by: { id: string; name: string } | null;
  rejection_reason: string;
  refund_status: CSAPurchaseRefundStatus;
  refund_marked_at: string | null;
  refund_marked_by: { id: string; name: string } | null;
  refund_note: string | null;
  created_at: string;
  updated_at: string;
};

export type MembershipBank = {
  bin: string;
  name: string;
  short_name: string;
  code: string;
};

export type MembershipPaymentSettings = {
  key: "default";
  direct_transfer_enabled: boolean;
  bank_bin: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  version: number;
  updated_at: string | null;
};

export type MembershipUsage = {
  id: string;
  order_id?: string | null;
  membership_id: string;
  status: "applied" | "reversed";
  note: string;
  created_at: string;
  reversed_at: string | null;
  reversal?: { reason: string; created_at: string };
  lines: Array<{
    product_id: string;
    product_name: string;
    requested_locale?: "vi" | "en";
    content_locale?: "vi" | "en";
    is_fallback?: boolean;
    snapshot_complete?: boolean;
    units: number;
    allocations?: Array<{ cycle: number; units: number }>;
  }>;
};

export const adminUserStatuses = [
  "active",
  "suspended",
  "deletion_requested",
  "anonymized",
] as const;
export type AdminUserStatus = (typeof adminUserStatuses)[number];

export type AdminUserListItem = {
  id: string;
  name: string;
  email: string | null;
  email_verified: boolean;
  login_phone_number: string | null;
  phone: string;
  province_code: string;
  ward_code: string;
  address: string;
  has_csa_membership: boolean;
  csa_summary?: AdminUserCsaSummary | null;
  status: AdminUserStatus;
  date_joined: string;
  points_balance: number;
};

export type AdminAccountSummary = Pick<
  AdminUserListItem,
  "id" | "name" | "email" | "email_verified" | "login_phone_number" | "status" | "date_joined"
> & { locale: Locale };

export type AdministrativeUnit = {
  code: string;
  name: string;
};

export type SupportedShippingWard = AdministrativeUnit & {
  shipping_fee_vnd: string;
};

export type SupportedShippingProvince = AdministrativeUnit & {
  wards: SupportedShippingWard[];
};

export type ShippingArea = {
  id: string;
  province_code: string;
  province_name_vi: string;
  province_name_en: string;
  ward_code: string;
  ward_name_vi: string;
  ward_name_en: string;
  shipping_fee_vnd: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ShippingSettings = {
  province_code: string;
  province_name_vi: string;
  province_name_en: string;
  default_shipping_fee_vnd: string;
  is_active: boolean;
  overrides: ShippingArea[];
};

export type InvitedAdminUser = {
  id: string;
  name: string;
  email: string | null;
  status: AdminUserStatus;
  referred_at: string;
};

/** One change of a user's coins. `kind` may be newer than this CMS. */
export type CoinTransaction = {
  id: string;
  kind: string;
  /** Positive when coins were added, negative when they were spent. */
  amount: number;
  /** `id` is null once the order was deleted. */
  order: { id: string | null; reference_code: string };
  by_shop: boolean;
  actor: { id: string; name: string } | null;
  created_at: string;
};

export type CoinHistoryMeta = PaginationMeta & { balance: number };

export type AdminUserAccountAction = "suspend" | "reactivate" | "reset-password";

export type UserShippingAddress = {
  id: string;
  recipient_name: string;
  phone_number: string;
  province_code: string;
  ward_code: string;
  address: string;
  is_supported: boolean;
  shipping_fee_vnd: string | null;
  created_at: string;
  updated_at: string;
};

export type AdminUserCsaSummary = {
  membership_id: string;
  package_name: string;
  duration_months: number;
  status: MembershipStatus;
  start_date: string;
  end_date: string;
  last_receipt_date: string;
};

export type UserInternalTexts = {
  note: string;
  sales_rep: string;
  customer_support: string;
};

export type AdminUserDetail = AdminUserListItem &
  UserInternalTexts & {
    account_actions?: AdminUserAccountAction[];
    can_edit_shipping_address?: boolean;
    shipping_address?: UserShippingAddress | null;
    can_edit_internal_texts?: boolean;
    referral_code: string;
    source: "organic" | "referred";
    referrer: { id: string; name: string } | null;
    invited_count: number;
    store_order_count: number;
    csa_summary: AdminUserCsaSummary | null;
  };

export type PointDirection = "credit" | "debit";

export type PointTransaction = {
  id: string;
  direction: PointDirection;
  amount: number;
  message: string;
  actor: { id: string; name: string } | null;
  created_at: string;
};

export type RewardTranslation = {
  locale: Locale;
  name: string;
  short_description: string;
};

export type Reward = {
  id: string;
  point_cost: number;
  image: MediaAsset;
  position: number;
  is_active: boolean;
  translations: RewardTranslation[];
  created_at: string;
  updated_at: string;
};

export type TestimonialType = "customer" | "farmer";
export type TestimonialStatus = "draft" | "published" | "hidden";

export type TestimonialTranslation = {
  locale: Locale;
  role: string;
  location: string;
  quote: string;
  full_story: string;
  is_complete: boolean;
};

export type Testimonial = {
  id: string;
  version: number;
  type: TestimonialType;
  status: TestimonialStatus;
  display_name: string;
  image: MediaAsset | null;
  featured: boolean;
  sort_order: number;
  published_at: string | null;
  consent_confirmed: boolean;
  translations: TestimonialTranslation[];
  created_by: { id: string; name: string; email: string } | null;
  updated_by: { id: string; name: string; email: string } | null;
  created_at: string;
  updated_at: string;
};

export type RedemptionStatus = "pending" | "contacted" | "completed" | "rejected";

export type RedemptionTransaction = {
  id: string;
  direction: PointDirection;
  amount: number;
  template: string;
  message: string;
  created_at: string;
};

export type RedemptionListItem = {
  id: string;
  reward_id: string;
  reward_name_vi_snapshot: string;
  reward_name_en_snapshot: string;
  point_cost_snapshot: number;
  status: RedemptionStatus;
  rejection_message: string;
  user: { id: string; name: string; email: string; phone: string };
  created_at: string;
  contacted_at: string | null;
  completed_at: string | null;
  rejected_at: string | null;
  updated_at: string;
};

export type RedemptionDetail = RedemptionListItem & {
  points_balance: number;
  debit_transaction: RedemptionTransaction | null;
  refund_transaction: RedemptionTransaction | null;
  contacted_by: { id: string; name: string } | null;
  processed_by: { id: string; name: string } | null;
  internal_note: string;
};

export type PointHistoryMeta = PaginationMeta & { balance: number; can_adjust_points: boolean };

export type ExternalLink = {
  id?: number;
  kind: "facebook" | "youtube" | "store" | "forum" | "farms" | "other";
  label: string;
  url: string;
  position: number;
  is_enabled: boolean;
};

export type SiteSettings = {
  version: number;
  email: string;
  is_email_enabled: boolean;
  phone_display: string;
  is_phone_enabled: boolean;
  links: ExternalLink[];
  updated_at: string;
};

export type TrackerFarm = {
  id: string;
  name_en: string;
  name_vi: string;
  location_en: string;
  location_vi: string;
  description_en: string;
  description_vi: string;
  image: MediaAsset | null;
  photos?: MediaAsset[];
  signup_count: number;
  one_month_signup_count?: number;
  is_visible: boolean;
  sort_order: number;
  version: number;
  created_at: string;
  updated_at: string;
};

export type FarmDeleteReason =
  | {
      code: "supplying_product" | "legacy_supply" | "stock_history";
      id: string;
      label: string;
      name_vi: string;
      name_en: string;
    }
  | {
      code: "store_order" | "farm_supply_request";
      id: string;
      label: string;
      /** A deleted order still blocks, as stock history, but cannot be opened. */
      deleted?: boolean;
    }
  /** Deleting would take stock that orders or CSA selections still hold. */
  | { code: "stock_reserved" };

export type FarmDeleteCapability = {
  allowed: boolean;
  reasons: FarmDeleteReason[];
  /** The Farm's supply as Core read it; the deletion is refused once it changed. */
  revision?: string;
};

export type Farm = {
  id: string;
  name_en: string;
  name_vi: string;
  location_en: string;
  location_vi: string;
  contact_phone: string;
  description_en: string;
  description_vi: string;
  image: MediaAsset | null;
  photos: MediaAsset[];
  is_active: boolean;
  in_stock_product_count: number;
  out_of_stock_product_count: number;
  capabilities?: { delete?: FarmDeleteCapability; can_add_supply?: boolean };
  version: number;
  created_at: string;
  updated_at: string;
};

export const farmSupplyStatuses = ["supplying", "removed"] as const;
export type FarmSupplyStatus = (typeof farmSupplyStatuses)[number];
export const farmSupplyFilters = [...farmSupplyStatuses, "all"] as const;
export type FarmSupplyFilter = (typeof farmSupplyFilters)[number];

export type FarmProduct = {
  sale_mode?: CommerceSaleMode;
  id: string;
  farm_id: string;
  product_id: string;
  sku: string;
  name_vi: string;
  name_en: string;
  unit_size: string;
  unit_label_vi: string;
  unit_label_en: string;
  is_active: boolean;
  product_status: ProductStatus;
  supply_status: FarmSupplyStatus;
  removed_at: string | null;
  version: number;
  supply_generation: number;
  initial_quantity: number;
  net_sold_quantity: number;
  /** Absent until Core ships stock write-offs. */
  written_off_quantity?: number;
  available_quantity: number;
  batch_count: number;
  active_batch_count: number;
  has_supply_history: boolean;
  next_expiry_date: string | null;
};

export type FarmProductListItem = FarmProduct & {
  primary_image: MediaAsset | null;
  /** Free stock after order and CSA holds, as the stock ledger shows it; absent from an older Core. */
  sellable_quantity?: number;
};

export type AvailableFarmProduct = Pick<
  FarmProduct,
  | "id"
  | "sku"
  | "name_vi"
  | "name_en"
  | "unit_size"
  | "unit_label_vi"
  | "unit_label_en"
  | "sale_mode"
>;

export type LinkableFarmProduct = AvailableFarmProduct & {
  primary_image: MediaAsset | null;
} & (
    | { link_state: "unlinked"; removed_source: null }
    | {
        link_state: "removed";
        removed_source: Pick<FarmProduct, "id" | "version" | "supply_generation">;
      }
  );

export type FarmSupplyShortfall = {
  required_units: number;
  remaining_units: number;
  shortfall_units: number;
  sale_mode?: CommerceSaleMode;
};

export type FarmSourceBlocker = {
  code: string;
  context?:
    | { orders: Array<{ id: string; reference_code: string }>; has_more: boolean }
    | FarmSupplyShortfall
    | { source_id: string; version: number }
    | { reasons: FarmDeleteReason[] };
};

export type FarmSourceCapabilities = {
  can_remove: boolean;
  can_readd: boolean;
  can_create_batch: boolean;
  /** Absent from an older Core; the delete action stays hidden then. */
  can_delete?: boolean;
  blockers: Partial<Record<"remove" | "readd" | "create_batch" | "delete", FarmSourceBlocker>>;
};

export type FarmProductDetail = FarmProduct & { capabilities: FarmSourceCapabilities };
export const farmBatchScopes = ["current", "history", "all"] as const;
export type FarmBatchScope = (typeof farmBatchScopes)[number];
export const stockBatchStatuses = ["upcoming", "active", "expired", "cancelled"] as const;
export type StockBatchStatus = (typeof stockBatchStatuses)[number];

export type FarmStockBatch = {
  sale_mode: CommerceSaleMode;
  unit_size: string;
  unit_label_vi: string;
  unit_label_en: string;
  id: string;
  farm_product_id: string;
  start_date: string;
  end_date: string;
  quantity_units: number;
  net_sold_quantity: number;
  /** Absent until Core ships stock write-offs; the write-off action stays hidden then. */
  written_off_quantity?: number;
  remaining_quantity: number;
  available_quantity: number;
  status: StockBatchStatus;
  version: number;
  source_version: number;
  supply_generation: number;
  is_historical: boolean;
  /** True while nothing has happened to the batch, so a mistaken entry can be deleted. */
  deletable?: boolean;
  created_at: string;
  updated_at: string;
};

export const manualStockWriteOffKinds = ["damaged", "lost"] as const;
export type ManualStockWriteOffKind = (typeof manualStockWriteOffKinds)[number];
export const stockWriteOffKinds = ["expired", "cancelled", ...manualStockWriteOffKinds] as const;
export type StockWriteOffKind = (typeof stockWriteOffKinds)[number];

export type StockWriteOffInput = {
  kind: ManualStockWriteOffKind;
  quantity: number;
  reason: string;
  idempotency_key: string;
};

export type StockWriteOff = {
  id: string;
  batch_id: string;
  kind: StockWriteOffKind;
  quantity: number;
  effective_date: string;
  reason: string;
  actor_id: string | null;
  created_at: string;
};

export type StockBatchInput = Pick<FarmStockBatch, "start_date" | "end_date" | "quantity_units"> & {
  sale_mode?: CommerceSaleMode;
};

export type StoreOrderStatus =
  | "pending_review"
  | "preparing"
  | "pending_delivery"
  | "shipping"
  | "delivered"
  | "completed"
  | "cancelled"
  | "returned";

/** Where an order came from; set when it is created and never changed. */
export type StoreOrderSource = "customer" | "admin" | "csa_round";

export type StorePaymentStatus = "not_required" | "unconfirmed" | "received" | "refunded";

/** Core records "coins" itself when they cover the whole order. */
export type StorePaymentMethod = "cash" | "bank_transfer" | "coins";

export type SortDirection = "asc" | "desc";
export type ListSort<C extends string = string> = `${C}_${SortDirection}`;
// The orders Core accepts per list. The BFF and each list's URL reader share these.
export const storeOrderSorts = [
  "recipient_asc",
  "recipient_desc",
  "created_desc",
  "created_asc",
  "delivery_date_desc",
  "delivery_date_asc",
  "total_desc",
  "total_asc",
] as const satisfies readonly ListSort[];
export const storeProductSorts = [
  "name_asc",
  "name_desc",
  "price_asc",
  "price_desc",
  "updated_asc",
  "updated_desc",
] as const satisfies readonly ListSort[];
export const adminUserSorts = [
  "name_asc",
  "name_desc",
  "created_asc",
  "created_desc",
] as const satisfies readonly ListSort[];
export type StoreOrderSort = (typeof storeOrderSorts)[number];
export type StoreProductSort = (typeof storeProductSorts)[number];
export type AdminUserSort = (typeof adminUserSorts)[number];

export type StoreOrderLine = {
  names?: Partial<Record<Locale, string>>;
  unit_labels?: Partial<Record<Locale, string>>;
  price_basis_quantity?: number;
  sale_mode?: CommerceSaleMode;
  id: string;
  product_id: string;
  sku: string;
  name: string;
  unit_size: string;
  unit_label: string;
  unit_price_vnd: string;
  quantity: number;
  quota_group_id: string | null;
  quota_cost: number | null;
  quota_quantity: number;
  quota_units: number;
  cash_quantity: number;
  cash_subtotal_vnd: string;
  /** As ordered; equal to the current figures until the order is prepared. */
  ordered_quantity: number;
  ordered_quota_quantity: number;
  ordered_cash_quantity: number;
  ordered_cash_subtotal_vnd: string;
};

export type StoreSourceCandidate = {
  line_id: string;
  product_id: string;
  farm_id: string;
  farm_name: string;
  batch_id: string;
  start_date: string;
  end_date: string;
  available_quantity: number;
};

/** One line of the prepare request: the quantity actually prepared and the Farm it comes from. */
export type StorePrepareLine = { line_id: string; quantity: number; farm_id: string };

/** One line of an `edit_lines` request: a line already on the order, or a Product added. */
export type StoreEditLine =
  | { line_id: string; quantity: number }
  | {
      product_id: string;
      quantity: number;
      use_quota: boolean;
      expected_unit_price_vnd: number;
      sale_mode: CommerceSaleMode;
      /** The Farm the Admin chose for a Product added; a line brought back keeps its own. */
      farm_id?: string;
    };

export type StoreSourceFarm = {
  farm_id: string;
  farm_name: string;
  available_quantity: number;
  eligible: boolean;
};

export type StoreSourceLine = {
  sale_mode?: CommerceSaleMode;
  line_id: string;
  product_id: string;
  required_quantity: number;
  assigned_farm_id: string | null;
  suggested_farm_id: string | null;
  farms: StoreSourceFarm[];
};

export type StoreOrderAllocationDraft = {
  line_id: string;
  batch_id: string;
  quantity: number;
};

export type StoreOrderAllocation = StoreOrderAllocationDraft & {
  sale_mode?: CommerceSaleMode;
  id: string;
  product_id: string;
  farm_id: string;
  farm_name: string;
  start_date: string;
  end_date: string;
};

export type StoreOrderPaymentQr = {
  bank_bin: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  amount_vnd: number;
  transfer_content: string;
  qr_payload: {
    acqId: string;
    accountNo: string;
    accountName: string;
    amount: number;
    addInfo: string;
  };
};

export type StoreOrderCoupon = Pick<
  AdminCoupon,
  "code" | "discount_type" | "discount_value" | "maximum_discount_amount"
>;

export type StoreReturnDisposition = "restock" | "discard";

/** Units, or grams for a weighed product, of one order line. */
export type StoreReturnLine = { line_id: string; quantity: number };

/** `disposition` is left out for goods that never came from a Farm's stock. */
export type StoreReturnLineChoice = StoreReturnLine & { disposition?: StoreReturnDisposition };

/** An order's one return request, sent by the buyer or recorded by the Admin. */
export type StoreReturnRequest = {
  status: "pending" | "approved" | "rejected";
  reason: string;
  rejection_reason: string | null;
  created_at: string;
  decided_at: string | null;
  refund_vnd: string;
  /** The part of `refund_vnd` given as xu; the rest was paid by hand. */
  refund_coins: string;
  /** The amount is null until decided, and on returns made before products were chosen. */
  lines: Array<{
    line_id: string;
    requested_quantity: number;
    approved_quantity: number | null;
    refund_vnd: string | null;
  }>;
  images: Array<{ url: string }>;
};

/** What approving these lines would do, computed by Core and never saved. */
export type StoreReturnPreview = {
  refund_vnd: string;
  refund_method: "coins" | "manual";
  referral_points: number;
  lines: Array<
    StoreReturnLine & {
      refund_vnd: string;
      takes_stock: boolean;
      can_restock: boolean;
      blocked_reason: "expired" | "cancelled" | null;
    }
  >;
};

export type StoreOrder = {
  return_request?: StoreReturnRequest | null;
  /** Some products came back; the order itself stays completed. */
  partially_returned?: boolean;
  buyer_user_id?: string | null;
  /** Present on Admin-created orders only. */
  creation?: { actor_id: string | null };
  source: StoreOrderSource;
  /** Core's verdict: not delivered although the delivery date has passed. */
  is_overdue: boolean;
  /** What Core lets the Admin do next; the CMS never infers it from the status. */
  allowed_actions: string[];
  placed_at: string;
  /** Chosen when the Admin confirms the payment; kept after a refund. */
  payment_method: StorePaymentMethod | null;
  /** Where to pay while money is due; Core omits it once paid or without an account. */
  payment_qr?: StoreOrderPaymentQr | null;
  admin_note?: string;
  /** The buyer's own note. Absent from lists and from Core before the field existed. */
  customer_note?: string;
  csa?: {
    round: import("@/lib/csa-rounds").CSARound;
    selection: import("@/lib/csa-rounds").CSASelection;
  };
  id: string;
  reference_code: string;
  status: StoreOrderStatus;
  payment_status: StorePaymentStatus;
  locale: "vi" | "en";
  lines: StoreOrderLine[];
  shipping_address: {
    recipient_name: string;
    phone_number: string;
    province_code: string;
    ward_code: string;
    address: string;
  };
  subtotal_vnd: string;
  ordered_subtotal_vnd: string;
  /** The discount code's terms when the order was placed; null without a code. */
  coupon: StoreOrderCoupon | null;
  discount_amount_vnd: string;
  ordered_discount_amount_vnd: string;
  shipping_fee_vnd: string;
  delivery_date?: string | null;
  shipping_benefit?: {
    reason: "csa_companion_delivery";
    round_id: string;
    selection_id: string;
    csa_order_id: string;
    delivery_date?: string;
    delivery_at?: string;
    decided_at: string;
  } | null;
  shipping_discount_reason: string | null;
  total_vnd: string;
  ordered_total_vnd: string;
  /** Coins paying part of the total. A cancelled order keeps the count it gave back. */
  coins_used: string;
  /** The total less the coins: what the buyer pays in money, whether or not they have. */
  amount_due_vnd: string;
  server_time: string;
  confirmed_at: string | null;
  confirmed_by: string | null;
  prepared_at: string | null;
  prepared_by: string | null;
  shipping_at: string | null;
  shipping_by: string | null;
  payment_received_at: string | null;
  payment_received_by: string | null;
  delivered_at: string | null;
  delivered_by: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  reconciliation_note: string;
  created_at: string;
  updated_at: string;
  allocation_suggestion?: StoreOrderAllocationDraft[];
  source_inventory?: {
    refresh_required_before_prepare: boolean;
    lines: StoreSourceLine[];
    product_reservations: Array<{
      product_id: string;
      reserved_quantity: number;
      this_order_quantity: number;
      other_orders_quantity: number;
    }>;
    candidates: StoreSourceCandidate[];
  };
  allocations?: StoreOrderAllocation[];
};

/** The Admin actions of an order, named as in `allowed_actions`. */
export type StoreOrderAction =
  | "confirm"
  | "prepare"
  | "start_delivery"
  | "deliver"
  | "record_payment"
  | "cancel"
  | "edit_note"
  | "change_delivery_date"
  | "approve_return"
  | "reject_return"
  | "edit_lines";

export type MediaAsset = {
  id: string;
  url: string;
  width: number;
  height: number;
  variants: Array<{ url: string; width: number; height: number }>;
};

export type TiptapDocument = Record<string, unknown>;

export type WorkshopStatus = "upcoming" | "ongoing" | "completed";

export type WorkshopTranslation = {
  locale: Locale;
  title: string;
  summary: string;
  body: TiptapDocument;
  is_ready: boolean;
};

export type Workshop = {
  id: string;
  revision_id: string;
  revision_number: number;
  version: number;
  default_locale: Locale;
  start_at: string;
  end_at: string;
  event_timezone: string;
  effective_status: WorkshopStatus;
  registration_url: string;
  has_published_revision: boolean;
  translations: WorkshopTranslation[];
  updated_at: string;
};

export const emptyDocument: TiptapDocument = {
  type: "doc",
  content: [{ type: "paragraph" }],
};

export function emptyTranslation(locale: Locale): WorkshopTranslation {
  return {
    locale,
    title: "",
    summary: "",
    body: emptyDocument,
    is_ready: false,
  };
}
