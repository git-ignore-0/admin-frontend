import { captureDashboardChange } from "@/lib/admin-dashboard-cache";
import { commerceCommandVersion, COMMERCE_CONTRACT_HEADER } from "@/lib/commerce-contract";
import { isCommerceSaleMode, type CommerceSaleMode } from "@/lib/commerce-quantity";
import { isoDateToAdminInput } from "@/lib/admin-date";
import { requirePaginatedList, requireResponseEntity } from "@/lib/api-response";
import { requireCreationReceipt } from "@/lib/creation-receipt";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { invalidApiResponse, isApiObject } from "@/lib/client-error";
import { MAX_POSITIVE_INTEGER, parsePositiveDecimal } from "@/lib/numeric-input";
import { api, apiEnvelope, type ApiEnvelope } from "@/lib/client-api";
import { farmSupplyStatuses, stockBatchStatuses, stockWriteOffKinds } from "@/lib/types";
import type {
  Farm,
  AvailableFarmProduct,
  FarmBatchScope,
  FarmDeleteCapability,
  FarmDeleteReason,
  FarmProduct,
  FarmProductDetail,
  FarmProductListItem,
  FarmSourceBlocker,
  FarmStockBatch,
  FarmSupplyFilter,
  LinkableFarmProduct,
  MediaAsset,
  PaginationMeta,
  ProductStatus,
  StockBatchInput,
  StockWriteOff,
  StockWriteOffInput,
  TrackerFarm,
} from "@/lib/types";

export type FarmInput = Pick<
  Farm,
  | "name_en"
  | "name_vi"
  | "location_en"
  | "location_vi"
  | "description_en"
  | "description_vi"
  | "is_active"
  | "contact_phone"
> & { photo_ids: string[]; version?: number };

const farmIdentityFields = ["name_vi", "name_en", "location_vi", "location_en"] as const;

export function listFarms(
  query: { search?: string; is_active?: boolean; page?: number } = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ page: String(query.page ?? 1) });
  if (query.search) params.set("search", query.search);
  if (query.is_active !== undefined) params.set("is_active", String(query.is_active));
  return apiEnvelope<Farm[], PaginationMeta>(`admin/farms?${params}`, { signal }).then((payload) =>
    requirePaginatedList(payload, (row) => requireFarm(row), query.page ?? 1),
  );
}

export function getFarm(id: string, signal?: AbortSignal) {
  return api<Farm>(`admin/farms/${id}`, { signal }).then((data) => requireFarm(data, id));
}

export function saveFarm(id: string | undefined, payload: Partial<FarmInput>) {
  return api<Farm>(id ? `admin/farms/${id}` : "admin/farms", {
    method: id ? "PATCH" : "POST",
    body: JSON.stringify(payload),
  }).then((data) => {
    const farm = requireFarm(data, id);
    const incompleteIdentity = farmIdentityFields.some(
      (field) => (id === undefined || payload[field] !== undefined) && !nonempty(farm[field]),
    );
    if (
      incompleteIdentity ||
      (id && (payload.version === undefined || farm.version <= payload.version))
    ) {
      throw invalidApiResponse();
    }
    return farm;
  });
}

/**
 * Deletes what the confirmation showed: Core refuses once the Farm's supply changed.
 * An older Core sends no revision and reads no body.
 */
export function deleteFarm(id: string, revision: string | undefined) {
  const body =
    revision === undefined ? {} : { body: JSON.stringify({ expected_revision: revision }) };
  return api(`admin/farms/${id}`, { method: "DELETE", ...body }, { response: "no-content" });
}

export function uploadFarmImage(file: File) {
  const body = new FormData();
  body.append("image", file);
  return api<MediaAsset>("admin/farms/media", { method: "POST", body });
}

export function deleteFarmImage(id: string, options?: { keepalive?: boolean }) {
  return api(
    `admin/farms/media/${id}`,
    { method: "DELETE", keepalive: options?.keepalive },
    { response: "no-content" },
  );
}

function uuid(value: unknown, expected?: string): value is string {
  return (
    typeof value === "string" &&
    UUID_PATH_SEGMENT.test(value) &&
    (expected === undefined || value.toLowerCase() === expected.toLowerCase())
  );
}

function integer(value: unknown, minimum = 0): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim());
}

function isFarmDeleteReason(value: unknown): value is FarmDeleteReason {
  if (isApiObject(value) && value.code === "stock_reserved") return true;
  if (!isApiObject(value) || !uuid(value.id) || !nonempty(value.label)) return false;
  if (value.code === "store_order" || value.code === "farm_supply_request")
    return value.deleted === undefined || typeof value.deleted === "boolean";
  return (
    (value.code === "supplying_product" ||
      value.code === "legacy_supply" ||
      value.code === "stock_history") &&
    typeof value.name_vi === "string" &&
    typeof value.name_en === "string"
  );
}

export function parseFarmDeleteReasons(value: unknown): FarmDeleteReason[] | undefined {
  if (!Array.isArray(value) || value.length > 3) return;
  const reasons: FarmDeleteReason[] = [];
  for (const reason of value) {
    if (!isFarmDeleteReason(reason) || reasons.some(({ code }) => code === reason.code)) return;
    reasons.push(reason);
  }
  return reasons;
}

export function farmDeleteCapability(capabilities: unknown): FarmDeleteCapability | undefined {
  if (!isApiObject(capabilities) || !isApiObject(capabilities.delete)) return;
  const { allowed, revision } = capabilities.delete;
  const reasons = parseFarmDeleteReasons(capabilities.delete.reasons);
  if (typeof allowed !== "boolean" || !reasons || allowed !== (reasons.length === 0)) return;
  if (revision === undefined) return { allowed, reasons };
  if (typeof revision !== "string" || !/^[0-9a-f]{64}$/u.test(revision)) return;
  return { allowed, reasons, revision };
}

function isImageSource(value: unknown): boolean {
  return (
    isApiObject(value) && nonempty(value.url) && integer(value.width, 1) && integer(value.height, 1)
  );
}

function isMediaAsset(value: unknown): boolean {
  return (
    isApiObject(value) &&
    uuid(value.id) &&
    isImageSource(value) &&
    Array.isArray(value.variants) &&
    value.variants.every(isImageSource)
  );
}

function requireFarm(data: Farm, id?: string): Farm {
  requireResponseEntity(data);
  if (
    !uuid(data.id, id) ||
    !integer(data.version, 1) ||
    typeof data.is_active !== "boolean" ||
    typeof data.contact_phone !== "string" ||
    (data.contact_phone !== "" && !/^0[1-9][0-9]{8,9}$/.test(data.contact_phone)) ||
    !farmIdentityFields.every((field) => typeof data[field] === "string") ||
    ![data.description_vi, data.description_en].every((value) => typeof value === "string") ||
    ![data.in_stock_product_count, data.out_of_stock_product_count].every((value) =>
      integer(value),
    ) ||
    ![data.created_at, data.updated_at].every(
      (value) => typeof value === "string" && Number.isFinite(Date.parse(value)),
    ) ||
    !(data.image === null || isMediaAsset(data.image)) ||
    !Array.isArray(data.photos) ||
    data.photos.length > 12 ||
    !data.photos.every(isMediaAsset) ||
    new Set(data.photos.map((photo) => photo.id.toLowerCase())).size !== data.photos.length
  ) {
    throw invalidApiResponse();
  }
  const { capabilities, ...farm } = data;
  const deletion = farmDeleteCapability(capabilities);
  const supply = isApiObject(capabilities) ? capabilities.can_add_supply : undefined;
  return deletion || typeof supply === "boolean"
    ? {
        ...farm,
        capabilities: {
          ...(deletion && { delete: deletion }),
          ...(typeof supply === "boolean" && { can_add_supply: supply }),
        },
      }
    : farm;
}

function day(value: unknown): boolean {
  return typeof value === "string" && Boolean(isoDateToAdminInput(value));
}

function timestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) &&
    day(value.slice(0, 10)) &&
    Number.isFinite(Date.parse(value))
  );
}

function requireAvailableFarmProduct(data: AvailableFarmProduct) {
  requireResponseEntity(data);
  if (
    !isCommerceSaleMode(data.sale_mode) ||
    !uuid(data.id) ||
    ![data.sku, data.name_vi, data.name_en, data.unit_label_vi, data.unit_label_en].every(
      nonempty,
    ) ||
    typeof data.unit_size !== "string" ||
    parsePositiveDecimal(data.unit_size).error
  ) {
    throw invalidApiResponse();
  }
}

function requireProductImage(data: { primary_image: MediaAsset | null }) {
  if (data.primary_image !== null && !isMediaAsset(data.primary_image)) {
    throw invalidApiResponse();
  }
}

function requireLinkableFarmProduct(data: LinkableFarmProduct) {
  requireAvailableFarmProduct(data);
  requireProductImage(data);
  const source = data.removed_source;
  if (data.link_state === "unlinked" && source === null) return;
  if (
    data.link_state !== "removed" ||
    !isApiObject(source) ||
    !uuid(source.id) ||
    !integer(source.version, 1) ||
    !integer(source.supply_generation, 1)
  ) {
    throw invalidApiResponse();
  }
}

function requireFarmProduct<T extends FarmProduct>(data: T, farmId: string, productId?: string) {
  requireAvailableFarmProduct(data);
  if (
    !uuid(data.farm_id, farmId) ||
    !uuid(data.product_id, productId) ||
    !["draft", "active", "discontinued"].includes(data.product_status) ||
    !farmSupplyStatuses.includes(data.supply_status) ||
    data.is_active !== (data.supply_status === "supplying") ||
    (data.supply_status === "removed" ? !timestamp(data.removed_at) : data.removed_at !== null) ||
    !integer(data.version, 1) ||
    !integer(data.supply_generation, 1) ||
    typeof data.has_supply_history !== "boolean" ||
    ![
      data.initial_quantity,
      data.net_sold_quantity,
      data.written_off_quantity ?? 0,
      data.available_quantity,
      data.batch_count,
      data.active_batch_count,
    ].every((value) => integer(value)) ||
    data.active_batch_count > data.batch_count ||
    !(data.next_expiry_date === null || day(data.next_expiry_date))
  ) {
    throw invalidApiResponse();
  }
  return data;
}

function isBlockerOrder(value: unknown): value is { id: string; reference_code: string } {
  return isApiObject(value) && uuid(value.id) && nonempty(value.reference_code);
}

export function parseFarmSourceBlocker(value: unknown): FarmSourceBlocker | undefined {
  if (!isApiObject(value) || !nonempty(value.code)) return undefined;
  const { code, context } = value;
  if (code === "farm_product_has_open_allocations") {
    if (
      !isApiObject(context) ||
      !Array.isArray(context.orders) ||
      context.orders.length === 0 ||
      context.orders.length > 3 ||
      !context.orders.every(isBlockerOrder) ||
      typeof context.has_more !== "boolean"
    )
      return undefined;
    const orders = context.orders.map(({ id, reference_code }) => ({ id, reference_code }));
    return { code, context: { orders, has_more: context.has_more } };
  }
  if (code === "farm_product_supply_shortfall") {
    if (!isApiObject(context)) return undefined;
    const { required_units, remaining_units, shortfall_units, sale_mode } = context;
    if (
      !integer(required_units, 1) ||
      !integer(remaining_units) ||
      !integer(shortfall_units, 1) ||
      (sale_mode !== undefined && !isCommerceSaleMode(sale_mode))
    )
      return undefined;
    return {
      code,
      context: {
        required_units,
        remaining_units,
        shortfall_units,
        ...(sale_mode === undefined ? {} : { sale_mode }),
      },
    };
  }
  if (context === undefined) return { code };
  if (code === "farm_product_in_use" && isApiObject(context)) {
    const reasons = parseFarmDeleteReasons(context.reasons);
    return reasons ? { code, context: { reasons } } : undefined;
  }
  if (
    (code === "farm_product_removed" || code === "product_already_linked") &&
    isApiObject(context) &&
    uuid(context.source_id) &&
    integer(context.version, 1)
  ) {
    return { code, context: { source_id: context.source_id, version: context.version } };
  }
  return undefined;
}

const capabilityActions = [
  ["can_remove", "remove"],
  ["can_readd", "readd"],
  ["can_create_batch", "create_batch"],
] as const;

function requireSourceCapabilities({ capabilities }: FarmProductDetail) {
  if (!isApiObject(capabilities) || !isApiObject(capabilities.blockers)) {
    throw invalidApiResponse();
  }
  const actions =
    capabilities.can_delete === undefined
      ? capabilityActions
      : [...capabilityActions, ["can_delete", "delete"] as const];
  for (const [capability, action] of actions) {
    const allowed = capabilities[capability];
    const blocker = capabilities.blockers[action];
    if (
      typeof allowed !== "boolean" ||
      (allowed ? blocker !== undefined : !parseFarmSourceBlocker(blocker))
    )
      throw invalidApiResponse();
  }
}

function requireStockBatch(data: FarmStockBatch, linkId?: string, batchId?: string) {
  requireResponseEntity(data);
  const size =
    typeof data.unit_size === "string" ? parsePositiveDecimal(data.unit_size).value : undefined;
  if (
    !isCommerceSaleMode(data.sale_mode) ||
    size === undefined ||
    ![data.unit_label_vi, data.unit_label_en].every(
      (label) => nonempty(label) && Array.from(label).length <= 40,
    ) ||
    (data.sale_mode === "weight" &&
      (size !== 1 || data.unit_label_vi !== "kg" || data.unit_label_en !== "kg")) ||
    !uuid(data.id, batchId) ||
    !uuid(data.farm_product_id, linkId) ||
    !day(data.start_date) ||
    !day(data.end_date) ||
    data.start_date > data.end_date ||
    !integer(data.quantity_units, 1) ||
    data.quantity_units > MAX_POSITIVE_INTEGER ||
    !integer(data.version, 1) ||
    !integer(data.source_version, 1) ||
    !integer(data.supply_generation, 1) ||
    typeof data.is_historical !== "boolean" ||
    !(data.deletable === undefined || typeof data.deletable === "boolean") ||
    (data.deletable && (data.is_historical || !["active", "upcoming"].includes(data.status))) ||
    ![
      data.net_sold_quantity,
      data.written_off_quantity ?? 0,
      data.remaining_quantity,
      data.available_quantity,
    ].every((value) => integer(value)) ||
    !stockBatchStatuses.includes(data.status) ||
    ((data.is_historical || data.status !== "active") && data.available_quantity !== 0) ||
    ![data.created_at, data.updated_at].every(timestamp)
  )
    throw invalidApiResponse();
  return data;
}

function requireFarmPage<T>(
  payload: ApiEnvelope<T[], PaginationMeta>,
  page: number,
  pageSize: number,
  validate: (record: T) => void,
) {
  const verified = requirePaginatedList(payload, validate);
  if (
    verified.meta.page !== page ||
    verified.meta.page_size !== pageSize ||
    verified.data.length > pageSize
  ) {
    throw invalidApiResponse();
  }
  return verified;
}

function supplyPath(farmId: string) {
  return `admin/farms/${farmId}/products`;
}

function sourcePath(farmId: string, productId: string) {
  return `${supplyPath(farmId)}/${productId}`;
}

type FarmPageQuery = { page?: number; search?: string };

export function listFarmProducts(
  farmId: string,
  {
    page = 1,
    search,
    supplyStatus = "supplying",
    productStatus,
    category_id,
  }: FarmPageQuery & {
    supplyStatus?: FarmSupplyFilter;
    productStatus?: ProductStatus;
    category_id?: string;
  } = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ page: String(page), supply_status: supplyStatus });
  if (search) params.set("search", search);
  if (productStatus) params.set("product_status", productStatus);
  if (category_id) params.set("category_id", category_id);
  return apiEnvelope<FarmProductListItem[], PaginationMeta>(`${supplyPath(farmId)}?${params}`, {
    signal,
  }).then((payload) => {
    const result = requireFarmPage(payload, page, 20, (data) => {
      requireFarmProduct(data, farmId);
      requireProductImage(data);
      if (
        data.sellable_quantity !== undefined &&
        (!integer(data.sellable_quantity) || data.sellable_quantity > data.available_quantity)
      )
        throw invalidApiResponse();
      if (supplyStatus !== "all" && data.supply_status !== supplyStatus) throw invalidApiResponse();
      if (productStatus && data.product_status !== productStatus) throw invalidApiResponse();
    });
    if (productStatus) {
      const { data, meta } = result;
      const expectedLength = Math.min(
        meta.page_size,
        Math.max(0, meta.total - (page - 1) * meta.page_size),
      );
      if (
        data.length !== expectedLength ||
        new Set(data.map((row) => row.product_id.toLowerCase())).size !== data.length
      ) {
        throw invalidApiResponse();
      }
    }
    return result;
  });
}

export function listAvailableFarmProducts(
  farmId: string,
  { page = 1, search, category_id }: FarmPageQuery & { category_id?: string } = {},
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ page: String(page) });
  if (search) params.set("search", search);
  if (category_id) params.set("category_id", category_id);
  return apiEnvelope<LinkableFarmProduct[], PaginationMeta>(
    `admin/farms/${farmId}/available-products?${params}`,
    { signal },
  ).then((payload) => requireFarmPage(payload, page, 30, requireLinkableFarmProduct));
}

export function getFarmProduct(farmId: string, productId: string, signal?: AbortSignal) {
  return api<FarmProductDetail>(sourcePath(farmId, productId), { signal }).then((data) => {
    requireFarmProduct(data, farmId, productId);
    requireSourceCapabilities(data);
    return data;
  });
}

type SourceRevision = Pick<FarmProduct, "id" | "version" | "supply_generation" | "sale_mode">;

function expectedSource(source: SourceRevision) {
  return { expected_link_id: source.id, expected_version: source.version };
}

/** Delete a product link created by mistake, with its unused batches. */
export function deleteFarmProduct(farmId: string, productId: string, source: SourceRevision) {
  return api(
    sourcePath(farmId, productId),
    { method: "DELETE", body: JSON.stringify(expectedSource(source)) },
    { response: "no-content" },
  );
}

type FarmProductLinkItem = Readonly<{
  product_id: string;
  expected_source: Readonly<Pick<FarmProduct, "id" | "version">> | null;
}>;

export type FarmProductLinkIntent = Readonly<{ idempotency_key: string }> &
  (
    | { readonly product_ids: readonly string[]; readonly items?: never }
    | { readonly items: readonly FarmProductLinkItem[]; readonly product_ids?: never }
  );

export function farmProductLinkIds(intent: FarmProductLinkIntent) {
  return intent.product_ids ?? intent.items.map(({ product_id }) => product_id);
}

export type FarmProductBulkRemoveIntent = Readonly<{
  idempotency_key: string;
  items: readonly Readonly<{
    product_id: string;
    expected_link_id: string;
    expected_version: number;
  }>[];
}>;

export const MAX_FARM_PRODUCT_LINKS = 50;
export const MAX_FARM_PRODUCT_REMOVALS = 50;

function creationReceiptPath(path: string, key: string) {
  return `${path}?${new URLSearchParams({ creation_key: key })}`;
}

function verifyFarmCreationReceipt(
  meta: unknown,
  key: string,
  action: Parameters<typeof requireCreationReceipt>[2],
  resourceId: string,
  recovery: boolean,
) {
  if (
    !uuid(requireCreationReceipt(meta, key, action), resourceId) ||
    !isApiObject(meta) ||
    typeof meta.idempotent_replay !== "boolean" ||
    (recovery && !meta.idempotent_replay)
  ) {
    throw invalidApiResponse();
  }
  return meta.idempotent_replay;
}

function requireLinkReceipt(
  { data, meta }: ApiEnvelope<unknown>,
  farmId: string,
  intent: FarmProductLinkIntent,
  recovery: boolean,
) {
  const replay = verifyFarmCreationReceipt(
    meta,
    intent.idempotency_key,
    "link_farm_products",
    farmId,
    recovery,
  );
  if (
    !isApiObject(data) ||
    !uuid(data.farm_id, farmId) ||
    !integer(data.created_count, 1) ||
    data.created_count !== (intent.product_ids ?? intent.items).length
  )
    throw invalidApiResponse();
  return { farm_id: data.farm_id, created_count: data.created_count, idempotent_replay: replay };
}

export function linkFarmProducts(farmId: string, intent: FarmProductLinkIntent) {
  return apiEnvelope<unknown>(`${supplyPath(farmId)}/bulk`, {
    method: "POST",
    body: JSON.stringify(intent),
  }).then((payload) => requireLinkReceipt(payload, farmId, intent, false));
}

export function recoverFarmProductLinking(farmId: string, intent: FarmProductLinkIntent) {
  return apiEnvelope<unknown>(
    creationReceiptPath(`${supplyPath(farmId)}/bulk`, intent.idempotency_key),
  ).then((payload) => requireLinkReceipt(payload, farmId, intent, true));
}

function bulkRemovePath(farmId: string) {
  return `${supplyPath(farmId)}/bulk-remove`;
}

function requireBulkRemoveReceipt(
  { data, meta }: ApiEnvelope<unknown>,
  farmId: string,
  intent: FarmProductBulkRemoveIntent,
  recovery: boolean,
) {
  const replay = verifyFarmCreationReceipt(
    meta,
    intent.idempotency_key,
    "remove_farm_products",
    farmId,
    recovery,
  );
  if (
    !isApiObject(data) ||
    !uuid(data.farm_id, farmId) ||
    !integer(data.removed_count, 1) ||
    data.removed_count > MAX_FARM_PRODUCT_REMOVALS ||
    data.removed_count !== intent.items.length
  )
    throw invalidApiResponse();
  return { farm_id: data.farm_id, removed_count: data.removed_count, idempotent_replay: replay };
}

export function removeFarmProductsBulk(farmId: string, intent: FarmProductBulkRemoveIntent) {
  const items = intent.items.map(({ product_id, expected_link_id, expected_version }) => ({
    product_id,
    expected_link_id,
    expected_version,
  }));
  return apiEnvelope<unknown>(bulkRemovePath(farmId), {
    method: "POST",
    body: JSON.stringify({ idempotency_key: intent.idempotency_key, items }),
  }).then((payload) => requireBulkRemoveReceipt(payload, farmId, intent, false));
}

export async function recoverFarmProductBulkRemove(
  farmId: string,
  intent: FarmProductBulkRemoveIntent,
) {
  const changed = captureDashboardChange();
  const response = await apiEnvelope<unknown>(
    creationReceiptPath(bulkRemovePath(farmId), intent.idempotency_key),
  );
  const receipt = requireBulkRemoveReceipt(response, farmId, intent, true);
  changed();
  return receipt;
}

type BatchSource = SourceRevision &
  Pick<FarmProduct, "unit_size" | "unit_label_vi" | "unit_label_en">;
type BatchListSource = BatchSource & Pick<FarmProduct, "supply_status">;

function matchesBatchSource(batch: FarmStockBatch, source: BatchSource) {
  return (
    batch.sale_mode === source.sale_mode &&
    Number(batch.unit_size) === Number(source.unit_size) &&
    batch.unit_label_vi === source.unit_label_vi &&
    batch.unit_label_en === source.unit_label_en
  );
}

export function listFarmStockBatches(
  farmId: string,
  productId: string,
  {
    page = 1,
    scope = "all",
    period,
  }: {
    page?: number;
    scope?: FarmBatchScope;
    /** Keeps batches whose selling days overlap these ISO dates. */
    period?: { start: string; end: string };
  },
  { signal, source }: { signal?: AbortSignal; source: BatchListSource },
) {
  const params = new URLSearchParams({ page: String(page), scope });
  if (period) {
    params.set("start", period.start);
    params.set("end", period.end);
  }
  return apiEnvelope<FarmStockBatch[], PaginationMeta>(
    `${sourcePath(farmId, productId)}/batches?${params}`,
    { signal },
  ).then((payload) =>
    requireFarmPage(payload, page, 20, (data) => {
      requireStockBatch(data, source.id);
      if (
        (period && (data.start_date > period.end || data.end_date < period.start)) ||
        (scope === "current" && data.is_historical) ||
        (scope === "history" && !data.is_historical)
      )
        throw invalidApiResponse();
      if (
        (!data.is_historical && !matchesBatchSource(data, source)) ||
        data.supply_generation > source.supply_generation ||
        data.is_historical !==
          (source.supply_status === "removed" ||
            data.supply_generation !== source.supply_generation) ||
        data.source_version < source.version
      )
        throw invalidApiResponse();
    }),
  );
}

function validateBatchMutation(
  data: FarmStockBatch,
  source: BatchSource,
  version: number,
  values?: Partial<StockBatchInput>,
) {
  if (
    !matchesBatchSource(data, source) ||
    data.version !== version ||
    data.supply_generation !== source.supply_generation ||
    data.is_historical ||
    data.source_version < source.version ||
    stockInputFields.some((key) => values?.[key] !== undefined && data[key] !== values[key])
  )
    throw invalidApiResponse();
}

const stockInputFields = ["start_date", "end_date", "quantity_units", "sale_mode"] as const;

export function updateFarmStockBatch(
  farmId: string,
  productId: string,
  batchId: string,
  payload: Partial<StockBatchInput> & { version: number },
  source: BatchSource,
) {
  return api<FarmStockBatch>(`${sourcePath(farmId, productId)}/batches/${batchId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  }).then((data) => {
    requireStockBatch(data, source.id, batchId);
    validateBatchMutation(data, source, payload.version + 1, payload);
    if (data.status === "cancelled") throw invalidApiResponse();
    return data;
  });
}

export function cancelFarmStockBatch(
  farmId: string,
  productId: string,
  batchId: string,
  version: number,
  source: BatchSource,
) {
  return api<FarmStockBatch>(`${sourcePath(farmId, productId)}/batches/${batchId}/cancel`, {
    method: "POST",
    body: JSON.stringify({ version }),
  }).then((data) => {
    requireStockBatch(data, source.id, batchId);
    validateBatchMutation(data, source, version + 1);
    if (data.status !== "cancelled") throw invalidApiResponse();
    return data;
  });
}

/** Delete a batch entered by mistake; Core refuses once anything happened to it. */
/** One batch by id, wherever it falls in the list; Core answers 404 once it is deleted. */
export function getFarmStockBatch(
  farmId: string,
  productId: string,
  batchId: string,
  source: Pick<FarmProduct, "id">,
) {
  return api<FarmStockBatch>(`${sourcePath(farmId, productId)}/batches/${batchId}`).then((data) =>
    requireStockBatch(data, source.id, batchId),
  );
}

export function deleteFarmStockBatch(
  farmId: string,
  productId: string,
  batchId: string,
  version: number,
) {
  return api(
    `${sourcePath(farmId, productId)}/batches/${batchId}`,
    { method: "DELETE", body: JSON.stringify({ version }) },
    { response: "no-content" },
  );
}

function requireStockWriteOff(data: StockWriteOff, batchId: string, input: StockWriteOffInput) {
  requireResponseEntity(data);
  if (
    !uuid(data.id) ||
    !uuid(data.batch_id, batchId) ||
    !stockWriteOffKinds.includes(data.kind) ||
    data.kind !== input.kind ||
    data.quantity !== input.quantity ||
    data.reason !== input.reason ||
    !day(data.effective_date) ||
    !(data.actor_id === null || uuid(data.actor_id)) ||
    !timestamp(data.created_at)
  )
    throw invalidApiResponse();
  return data;
}

/**
 * Record damaged or lost stock for one batch. Core replays the same
 * `idempotency_key` with the original result, so an unconfirmed attempt can be
 * resent unchanged even after the batch version moved on.
 */
export function createFarmStockWriteOff(
  farmId: string,
  productId: string,
  batch: Pick<FarmStockBatch, "id" | "version" | "sale_mode">,
  input: StockWriteOffInput,
  source: BatchSource,
  /** Resending an unconfirmed attempt: the batch may have closed since it was written. */
  { replay = false }: { replay?: boolean } = {},
) {
  return api<{ write_off: StockWriteOff; batch: FarmStockBatch }>(
    `${sourcePath(farmId, productId)}/batches/${batch.id}/write-offs`,
    {
      method: "POST",
      body: JSON.stringify({ ...input, version: batch.version, sale_mode: batch.sale_mode }),
    },
  ).then((data) => {
    if (!isApiObject(data)) throw invalidApiResponse();
    const writeOff = requireStockWriteOff(data.write_off, batch.id, input);
    const updated = requireStockBatch(data.batch, source.id, batch.id);
    if (
      !matchesBatchSource(updated, source) ||
      updated.version <= batch.version ||
      (!replay && (updated.is_historical || updated.status === "cancelled")) ||
      updated.written_off_quantity === undefined
    )
      throw invalidApiResponse();
    return { writeOff, batch: updated };
  });
}

function requireFarmTracker(data: TrackerFarm, farmId: string) {
  requireResponseEntity(data, farmId);
  if (
    !uuid(data.id) ||
    !integer(data.version, 1) ||
    !integer(data.signup_count) ||
    (data.one_month_signup_count !== undefined && !integer(data.one_month_signup_count)) ||
    typeof data.is_visible !== "boolean"
  )
    throw invalidApiResponse();
  return data;
}

export function getFarmTracker(farmId: string, signal?: AbortSignal) {
  return api<TrackerFarm>(`admin/farms/${farmId}/growth-tracker`, { signal }).then((row) =>
    requireFarmTracker(row, farmId),
  );
}

export function enableFarmTracker(
  farmId: string,
  payload: { signup_count: number; one_month_signup_count: number; is_visible?: boolean },
) {
  return api<TrackerFarm>(`admin/farms/${farmId}/growth-tracker`, {
    method: "POST",
    body: JSON.stringify(payload),
  }).then((row) => requireFarmTracker(row, farmId));
}

export function updateFarmTracker(
  farmId: string,
  payload: {
    version: number;
    signup_count?: number;
    one_month_signup_count?: number;
    is_visible?: boolean;
  },
) {
  return api<TrackerFarm>(`admin/farms/${farmId}/growth-tracker`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  }).then((row) => requireFarmTracker(row, farmId));
}

export type FarmBulkIntent = Readonly<{
  idempotency_key: string;
  start_date: string;
  end_date: string;
  items: ReadonlyArray<
    Readonly<{
      product_id: string;
      expected_link_id: string;
      expected_version: number;
      quantity_units: number;
      sale_mode?: CommerceSaleMode;
    }>
  >;
}>;

function bulkSupplyPath(farmId: string) {
  return `admin/farms/${farmId}/stock-batches/bulk`;
}

function requireBulkReceipt(
  { data, meta }: ApiEnvelope<unknown>,
  farmId: string,
  intent: FarmBulkIntent,
  recovery: boolean,
) {
  const replay = verifyFarmCreationReceipt(
    meta,
    intent.idempotency_key,
    "create_farm_stock_batches",
    farmId,
    recovery,
  );
  if (
    !isApiObject(data) ||
    !uuid(data.farm_id, farmId) ||
    !integer(data.created_count, 1) ||
    data.created_count !== intent.items.length
  )
    throw invalidApiResponse();
  return {
    farm_id: data.farm_id,
    created_count: data.created_count,
    idempotent_replay: replay,
  };
}

export function postFarmBulkSupply(farmId: string, intent: FarmBulkIntent) {
  return apiEnvelope<unknown>(bulkSupplyPath(farmId), {
    method: "POST",
    headers: { [COMMERCE_CONTRACT_HEADER]: commerceCommandVersion(intent.items) },
    body: JSON.stringify(intent),
  }).then((payload) => requireBulkReceipt(payload, farmId, intent, false));
}

export async function recoverFarmBulkSupply(
  farmId: string,
  intent: FarmBulkIntent,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ creation_key: intent.idempotency_key });
  const changed = captureDashboardChange();
  const response = await apiEnvelope<unknown>(`${bulkSupplyPath(farmId)}?${query}`, { signal });
  const receipt = requireBulkReceipt(response, farmId, intent, true);
  changed();
  return receipt;
}
