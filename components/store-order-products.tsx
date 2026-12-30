"use client";

import { commerceWeightCopy } from "@/lib/commerce-weight-copy";

import {
  commerceOrderLimit,
  formatCommercePrice,
  formatCommerceQuantity,
  formatWeightKg,
  weightDraftText,
} from "@/lib/commerce-quantity";
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  CheckIcon,
  Divider,
  Group,
  Skeleton,
  Stack,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useId, type ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { DataListPaper } from "@/components/data-list-paper";
import { ListState } from "@/components/list-state";
import { inputWithAction, StockReceiptAction } from "@/components/stock-receipt-action";
import { StoreOrderFarmSelect } from "@/components/store-order-farm-select";
import { FormSelect } from "@/components/nfv-controls";
import { MAX_ORDER_LINES } from "@/lib/backend-target";
import { formatAdminDate } from "@/lib/admin-date";
import type { AdminLocale } from "@/lib/admin-i18n";
import { formatDecimalInput } from "@/lib/numeric-input";
import {
  storeLineEditMinimum,
  type StoreLineEditDraft,
  type StoreLineEditRow,
} from "@/lib/store-line-edit";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import { storeOrderProductName } from "@/lib/store-order-draft";
import {
  storeOrderFarmAvailability,
  type StoreOrderFarmOptionsRow,
} from "@/lib/store-order-farm-choice";
import {
  formatStoreMoney,
  parsePrepareQuantity,
  type inspectStorePrepareDraft,
  type StorePrepareDraft,
} from "@/lib/store-orders";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import type { StoreOrder, StoreOrderAllocation, StoreProduct } from "@/lib/types";
import styles from "./store-order-detail.module.css";
import lineControls from "./store-order-line-controls.module.css";

type FarmSelections = ReturnType<typeof inspectStorePrepareDraft>["selections"];
type FarmSelection = NonNullable<ReturnType<FarmSelections["get"]>>;

type OrderLine = StoreOrder["lines"][number];
type EditRow = StoreLineEditRow<StoreProduct>;

type StoreOrderProductsProps = {
  order?: StoreOrder;
  /** While the order takes `edit_lines`: the lines as the Admin edits them, before saving. */
  edit?: {
    rows: StoreLineEditDraft<StoreProduct>;
    errors: ReadonlyMap<string, "outOfRange" | "missing" | "farm">;
    /** The Farms that can fill each Product added, by Product; none while they load. */
    farmOptions?: ReadonlyMap<string, StoreOrderFarmOptionsRow>;
    farmPending?: boolean;
    /** Core's figures for the edited lines, once it has answered. */
    preview?: StoreOrder;
    /** Products a line added now could pay for with CSA points. */
    quotaEligible?: ReadonlySet<string>;
    /** A message about one Product, keyed by its id. */
    productErrors?: ReadonlyMap<string, string>;
    disabled: boolean;
    onAdd: () => void;
    onEdit: (
      key: string,
      values: Partial<
        Pick<EditRow, "quantity" | "locale" | "useQuota" | "farmId" | "rejectedFarmId">
      >,
    ) => void;
    onRemove: (key: string) => void;
    /** Stock came in from a line's "+": read the order, the Farms and the preview again;
     * `false` when the Farms of the Products added could not be read. */
    onStockReceived: () => Promise<boolean>;
    /** The save button, beside "Add product". */
    save?: ReactNode;
    /** What to do before going on, above the lines. */
    saveNote?: string;
    /** A problem no line shows, near the save button. */
    error?: string;
    /** The edited order's totals, under the lines. */
    footer?: ReactNode;
  };
  /** While the order is being prepared: the actual quantity and Farm of each line. */
  prepare?: {
    selections: FarmSelections;
    draft: StorePrepareDraft;
    onChange: (
      lineId: string,
      change: { farmId?: string; quantity?: string; locale?: AdminLocale },
    ) => void;
    disabled: boolean;
  };
};

function SourceSnapshot({
  allocations,
  quantityLabel,
}: {
  allocations: StoreOrderAllocation[];
  quantityLabel: string;
}) {
  const { locale } = useAdminI18n();
  const byFarm = new Map<string, StoreOrderAllocation[]>();
  for (const row of allocations) {
    const farmId = row.farm_id.toLowerCase();
    const group = byFarm.get(farmId);
    if (group) group.push(row);
    else byFarm.set(farmId, [row]);
  }

  return (
    <Stack gap="xs">
      {Array.from(byFarm, ([farmId, rows]) => (
        <Stack key={farmId} gap={4}>
          <Text size="md" fw={500}>
            {rows[0].farm_name}
          </Text>
          {rows.map((row) => (
            <Group key={row.id} justify="space-between" gap="xs" align="baseline">
              <Text size="sm" c="dimmed" miw={0}>
                {formatAdminDate(row.start_date)} – {formatAdminDate(row.end_date)}
              </Text>
              {allocations.length > 1 && (
                <Text size="sm" c="dimmed" className={styles.numeric}>
                  {quantityLabel.replace(
                    "{count}",
                    formatCommerceQuantity(row.quantity, row.sale_mode, locale),
                  )}
                </Text>
              )}
            </Group>
          ))}
        </Stack>
      ))}
    </Stack>
  );
}

function SupplyingFarmSelect({
  selection,
  labelId,
  labelledBy,
  disabled,
  action,
  onChange,
}: {
  selection: FarmSelection;
  /** The visible label's id, also the start of `labelledBy`. */
  labelId: string;
  labelledBy: string;
  disabled: boolean;
  /** Beside the field, level with its input, such as receiving more stock. */
  action?: ReactNode;
  onChange: (farmId: string) => void;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const options = new Map(
    selection.line.farms.map((farm) => {
      const value = farm.farm_id.toLowerCase();
      const stock = c.farmStock.replace(
        "{count}",
        formatCommerceQuantity(farm.available_quantity, selection.line.sale_mode, locale),
      );
      return [
        value,
        {
          name: farm.farm_name,
          stock,
          data: { value, label: `${farm.farm_name} · ${stock}`, disabled: !farm.eligible },
        },
      ];
    }),
  );
  const selected = selection.value ? options.get(selection.value) : undefined;

  return (
    <FormSelect
      className={lineControls.farmField}
      label={c.supplyingFarm}
      labelProps={{ id: labelId }}
      inputWrapperOrder={["label", "input", "description", "error"]}
      inputContainer={inputWithAction(action)}
      aria-labelledby={labelledBy}
      placeholder={
        selection.error === "farmUnavailable" ? c.farmUnavailableOption : c.chooseFarmPlaceholder
      }
      value={selected?.data.value ?? null}
      title={selected?.data.label}
      error={selection.error ? c[selection.error] : undefined}
      disabled={disabled}
      comboboxProps={{ withinPortal: true }}
      data={Array.from(options.values(), (option) => option.data)}
      onChange={(value) => {
        if (value && options.get(value)?.data.disabled === false) onChange(value);
      }}
      renderOption={({ option, checked }) => {
        const farm = options.get(option.value);
        if (!farm) return option.label;
        return (
          <Group gap="xs" w="100%" className={styles.wrapText}>
            {checked && <CheckIcon size="0.75em" aria-hidden />}
            <Text size="sm" flex={1} miw={0}>
              {farm.name}
            </Text>
            <Text size="sm" miw={0}>
              {farm.stock}
            </Text>
          </Group>
        );
      }}
    />
  );
}

function PrepareQuantity({
  line,
  entry,
  error,
  min = 1,
  disabled,
  action,
  onChange,
}: {
  line: Pick<OrderLine, "name" | "sale_mode">;
  entry: { quantity: string; locale: AdminLocale };
  error?: "outOfRange";
  /** The lightest weight accepted, in grams: a Product added keeps its purchase minimum. */
  min?: number;
  disabled: boolean;
  /** Beside the field, level with its input, such as receiving more stock. */
  action?: ReactNode;
  onChange: (change: { quantity: string; locale: AdminLocale }) => void;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const weighted = line.sale_mode === "weight";
  return (
    <AdminQuantityInput
      className={`${lineControls.field} ${styles.prepareQuantity}`}
      // The Product's name is shown above; the accessible name keeps it.
      label={`${c.prepareQuantityLabel}${weighted ? " (kg)" : ""}`}
      aria-label={`${c.prepareQuantity.replace("{product}", line.name)}${weighted ? " (kg)" : ""}`}
      decimalSeparator={weighted ? (locale === "vi" ? "," : ".") : undefined}
      rightSection={weighted ? "kg" : undefined}
      inputContainer={inputWithAction(action)}
      disabled={disabled}
      error={
        error
          ? weighted
            ? commerceWeightCopy(locale).prepareRange.replace(
                "{min}",
                formatWeightKg(min, locale, false),
              )
            : c.prepareQuantityRange.replace("{max}", String(commerceOrderLimit()))
          : undefined
      }
      value={weighted ? weightDraftText(entry.quantity, entry.locale, locale) : entry.quantity}
      onValueChange={(quantity) => onChange({ quantity, locale })}
    />
  );
}

function ProductsSkeleton() {
  return (
    <Stack component="ul" aria-hidden gap={0} m={0} p={0} className={styles.productList}>
      {[0, 1, 2].map((index) => (
        <Box component="li" key={index}>
          {index > 0 && <Divider my="xs" />}
          <Stack gap="sm">
            <Group justify="space-between" align="flex-start">
              <Stack gap={4} w="45%">
                <Skeleton height="var(--mantine-font-size-md)" width="80%" />
                <Skeleton height="var(--mantine-font-size-sm)" width="60%" />
              </Stack>
              <Stack gap={4} w="25%" align="flex-end">
                <Skeleton height="var(--mantine-font-size-md)" width="80%" />
                <Skeleton height="var(--mantine-font-size-sm)" />
              </Stack>
            </Group>
            <Box className={styles.source} ms="xs" ps="sm">
              <Skeleton height="var(--mantine-spacing-xl)" />
            </Box>
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

function LineSummary({
  line,
  product,
  labelId,
  skuLabelId,
  restored,
  fallbackName,
  actions,
}: {
  /** The figures to show: the saved line, or Core's preview of it. */
  line?: OrderLine;
  /** A Product added and not yet previewed. */
  product?: StoreProduct | null;
  labelId: string;
  skuLabelId: string;
  /** A removed line the Admin is bringing back: its saved figures are still 0. */
  restored?: boolean;
  /** The name to show when neither a line nor a Product is at hand. */
  fallbackName?: string;
  actions?: ReactNode;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const saleMode = line?.sale_mode ?? product?.sale_mode;
  const name =
    line?.name ?? (product ? storeOrderProductName(product, locale) : (fallbackName ?? ""));
  const unit =
    saleMode === "weight"
      ? commerceWeightCopy(locale).weight
      : line
        ? `${line.unit_size} ${line.unit_label}`
        : product
          ? `${formatDecimalInput(product.unit_size)} ${locale === "vi" ? product.unit_label_vi : product.unit_label_en}`
          : "";
  const removed = !restored && line?.quantity === 0;
  // A row with neither a line nor a Product lost its line meanwhile: it was not added.
  const added = !restored && (line ? line.ordered_quantity === 0 : Boolean(product));
  const figures = restored ? undefined : line;
  const price = line?.unit_price_vnd ?? product?.retail_price_vnd;
  const changed = figures && figures.ordered_quantity !== figures.quantity;
  const hasQuota = figures && (figures.quota_quantity > 0 || figures.quota_units > 0);

  return (
    <Stack gap={4}>
      <Group justify="space-between" align="flex-start" gap="xs">
        <Stack className={styles.productIdentity} gap={4} miw={0}>
          <Text id={labelId} size="md" fw={600} td={removed ? "line-through" : undefined}>
            {name}
          </Text>
          <Text size="sm" c="dimmed">
            <span id={skuLabelId}>{line?.sku ?? product?.sku}</span> · {unit}
          </Text>
          {(removed || added) && (
            <Badge variant="light" color={removed ? "gray" : "blue"} size="sm">
              {removed ? c.lineRemovedWhilePreparing : c.lineAddedWhilePreparing}
            </Badge>
          )}
        </Stack>
        <Stack gap={4} miw={0} maw="100%" ms="auto" ta="end" className={styles.numeric}>
          {figures ? (
            <>
              <Text size="md" fw={600}>
                {changed && `${formatStoreMoney(figures.ordered_cash_subtotal_vnd, locale)} → `}
                {formatStoreMoney(figures.cash_subtotal_vnd, locale)}
              </Text>
              <Text size="sm" c="dimmed">
                {changed &&
                  `${formatCommerceQuantity(figures.ordered_quantity, figures.sale_mode, locale)} → `}
                {formatCommerceQuantity(figures.quantity, figures.sale_mode, locale)} ×{" "}
                {formatCommercePrice(figures.unit_price_vnd, locale, figures.sale_mode)}
              </Text>
              {hasQuota && (
                <Text size="sm" c="dimmed">
                  {c.cashSubtotal}
                </Text>
              )}
            </>
          ) : (
            price && (
              <Text size="sm" c="dimmed">
                {formatCommercePrice(price, locale, saleMode)}
              </Text>
            )
          )}
        </Stack>
        {actions}
      </Group>
      {figures && hasQuota && (
        <Group gap="xs">
          <Text size="sm" c="dimmed">
            {c.quotaUsage
              .replace("{quantity}", String(figures.quota_quantity))
              .replace("{units}", String(figures.quota_units))}
          </Text>
          <Text size="sm" c="dimmed">
            {c.cashUsage.replace("{quantity}", String(figures.cash_quantity))}
          </Text>
        </Group>
      )}
    </Stack>
  );
}

type Item = {
  key: string;
  /** The line as saved; absent for a Product added and not yet saved. */
  saved?: OrderLine;
  /** The figures shown: Core's preview of the edit, else the saved line. */
  shown?: OrderLine;
  row?: EditRow;
  restored?: boolean;
};

function editItems(order: StoreOrder, edit: NonNullable<StoreOrderProductsProps["edit"]>) {
  const saved = new Map(order.lines.map((line) => [line.id.toLowerCase(), line]));
  const byProduct = new Map(order.lines.map((line) => [line.product_id.toLowerCase(), line]));
  const previewed = new Map(
    edit.preview?.lines.map((line) => [line.product_id.toLowerCase(), line]),
  );
  return edit.rows.map((row): Item => {
    const line =
      (row.lineId && saved.get(row.lineId.toLowerCase())) || byProduct.get(row.productId);
    const preview = previewed.get(row.productId);
    return {
      key: row.key,
      saved: line,
      shown: preview ?? line,
      row,
      restored: !preview && line?.quantity === 0,
    };
  });
}

export function StoreOrderProducts({ order, prepare, edit }: StoreOrderProductsProps) {
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const createCopy = storeOrderCreateCopy(locale);
  const id = useId();
  const allocationsByLine = new Map<string, StoreOrderAllocation[]>();
  for (const row of order?.allocations ?? []) {
    const lineId = row.line_id.toLowerCase();
    const group = allocationsByLine.get(lineId);
    if (group) group.push(row);
    else allocationsByLine.set(lineId, [row]);
  }
  const items: Item[] = order
    ? edit
      ? editItems(order, edit)
      : order.lines.map((line) => ({ key: line.id.toLowerCase(), saved: line, shown: line }))
    : [];

  return (
    <DataListPaper component="section" aria-labelledby={id} p="md">
      <Stack gap="md">
        <Group justify="space-between" gap="xs">
          <Title id={id} order={2} size="md" fw={600}>
            {c.productsTitle}
          </Title>
          {edit && (
            <Group gap="xs">
              <Button
                type="button"
                size="sm"
                variant="default"
                leftSection={<IconPlus size={16} aria-hidden />}
                disabled={edit.disabled || edit.rows.length >= MAX_ORDER_LINES}
                onClick={edit.onAdd}
              >
                {createCopy.addProduct}
              </Button>
              {edit.save}
            </Group>
          )}
        </Group>
        {edit?.saveNote && (
          <Text size="sm" c="dimmed">
            {edit.saveNote}
          </Text>
        )}
        {edit?.error && (
          <Text size="sm" c="danger" role="alert">
            {edit.error}
          </Text>
        )}
        {order ? (
          <Stack component="ul" role="list" gap={0} m={0} p={0} className={styles.productList}>
            {items.map(({ key, saved, shown, row, restored }, index) => {
              const productLabelId = `${id}-${key}`;
              const skuLabelId = `${productLabelId}-sku`;
              const farmLabelId = `${productLabelId}-farm`;
              // Only a saved line has a Farm to choose; a line just added gets one once saved.
              const selection =
                saved && saved.quantity > 0 ? prepare?.selections.get(key) : undefined;
              const entry = prepare?.draft.get(key);
              const allocations = allocationsByLine.get(key) ?? [];
              const name =
                shown?.name ??
                (row?.product ? storeOrderProductName(row.product, locale) : (row?.name ?? ""));
              const editError = edit?.errors.get(key);
              const removeLabel = createCopy.removeProduct.replace("{product}", name);
              // The last item stays: an order with none is cancelled instead.
              const lastRow = edit?.rows.length === 1;
              const productError = row && edit?.productErrors?.get(row.productId);
              // A Product added picks its Farm as when recording an order; a line already in
              // the order keeps the Farm Core holds its stock at.
              const picksFarm = Boolean(edit && row?.product && !row.lineId && !restored);
              // Only a line choosing its Farm reads the Farms' stock for its quantity.
              const requested =
                picksFarm && row
                  ? (parsePrepareQuantity(
                      row,
                      { sale_mode: row.saleMode },
                      locale,
                      storeLineEditMinimum(row),
                    ) ?? undefined)
                  : undefined;
              const heldFarms = new Set(allocations.map((allocation) => allocation.farm_id));
              // A line that went meanwhile is only removed: there is nothing to receive for.
              const receipt =
                edit && row && editError !== "missing" ? (
                  <StockReceiptAction
                    product={{ id: row.productId, name, saleMode: row.saleMode }}
                    requested={requested}
                    available={
                      picksFarm
                        ? storeOrderFarmAvailability(edit.farmOptions?.get(row.productId))
                        : undefined
                    }
                    initialFarmId={
                      picksFarm
                        ? row.farmId || row.rejectedFarmId
                        : heldFarms.size === 1
                          ? [...heldFarms][0]
                          : undefined
                    }
                    // Until the Farms are read, an added Product's need has nothing to meet.
                    disabled={edit.disabled || (picksFarm && Boolean(edit.farmPending))}
                    onSaved={async ({ farmId, covers }) => {
                      // Chosen once the Farms show the new stock, not over the old.
                      const read = await edit.onStockReceived();
                      if (read && picksFarm && covers)
                        edit.onEdit(key, { farmId, rejectedFarmId: undefined });
                    }}
                  />
                ) : null;
              let quantityField: ReactNode = null;
              if (edit && row)
                quantityField = (
                  <PrepareQuantity
                    line={{ name, sale_mode: row.saleMode }}
                    entry={row}
                    error={editError === "outOfRange" ? editError : undefined}
                    min={storeLineEditMinimum(row)}
                    disabled={edit.disabled}
                    // After the Farm, as when recording an order; here when no Farm shows.
                    action={picksFarm || (prepare && selection) ? undefined : receipt}
                    onChange={(change) => edit.onEdit(key, change)}
                  />
                );
              else if (prepare && selection && entry && saved)
                quantityField = (
                  <PrepareQuantity
                    line={saved}
                    entry={entry}
                    error={selection.quantityError}
                    disabled={prepare.disabled}
                    onChange={(change) => prepare.onChange(key, change)}
                  />
                );
              let farmField: ReactNode = null;
              if (edit && row && picksFarm)
                farmField = (
                  <StoreOrderFarmSelect
                    name={name}
                    label={c.supplyingFarm}
                    saleMode={row.saleMode}
                    choice={{ farmId: row.farmId ?? "", rejectedFarmId: row.rejectedFarmId }}
                    options={edit.farmOptions?.get(row.productId)}
                    requested={requested}
                    pending={Boolean(edit.farmPending)}
                    disabled={edit.disabled}
                    action={receipt}
                    onChange={(farmId) => edit.onEdit(key, { farmId, rejectedFarmId: undefined })}
                  />
                );
              else if (prepare && selection)
                farmField = (
                  <SupplyingFarmSelect
                    selection={selection}
                    labelId={farmLabelId}
                    labelledBy={`${farmLabelId} ${productLabelId} ${skuLabelId}`}
                    disabled={prepare.disabled}
                    action={receipt}
                    onChange={(farmId) => prepare.onChange(key, { farmId })}
                  />
                );

              return (
                <Box component="li" key={key} aria-labelledby={productLabelId} miw={0}>
                  {index > 0 && <Divider my="xs" aria-hidden />}
                  <Stack gap="sm">
                    <LineSummary
                      line={shown}
                      product={row?.product}
                      labelId={productLabelId}
                      skuLabelId={skuLabelId}
                      restored={restored}
                      fallbackName={row?.name}
                      actions={
                        edit && (
                          <Tooltip label={lastRow ? c.keepOneLine : removeLabel}>
                            <ActionIcon
                              aria-label={removeLabel}
                              aria-description={lastRow ? c.keepOneLine : undefined}
                              type="button"
                              variant="subtle"
                              color="danger"
                              disabled={edit.disabled}
                              // Kept focusable so the reason shows on hover and focus.
                              data-disabled={lastRow || undefined}
                              aria-disabled={lastRow || undefined}
                              onClick={() => {
                                if (!lastRow) edit.onRemove(key);
                              }}
                            >
                              <IconTrash size={17} aria-hidden />
                            </ActionIcon>
                          </Tooltip>
                        )
                      }
                    />
                    {/* Quantity and Farm share a row, and wrap on a narrow screen. */}
                    {(quantityField || farmField) && (
                      <Box className={lineControls.controls}>
                        {quantityField}
                        {farmField}
                      </Box>
                    )}
                    {edit &&
                      row?.product &&
                      (edit.quotaEligible?.has(row.productId) || row.useQuota) && (
                        <Checkbox
                          label={createCopy.useQuota}
                          aria-label={`${createCopy.useQuota} · ${name}`}
                          checked={row.useQuota}
                          disabled={edit.disabled}
                          onChange={(event) =>
                            edit.onEdit(key, { useQuota: event.currentTarget.checked })
                          }
                        />
                      )}
                    {editError === "missing" && (
                      <Text size="sm" c="danger" role="alert">
                        {c.editLinesMissing}
                      </Text>
                    )}
                    {productError && (
                      <Text size="sm" c="danger" role="alert">
                        {productError}
                      </Text>
                    )}
                    {!farmField && allocations.length > 0 && (
                      <Box
                        role="group"
                        aria-labelledby={farmLabelId}
                        className={styles.source}
                        ms="xs"
                        ps="sm"
                        miw={0}
                      >
                        <span id={farmLabelId} hidden>
                          {c.supplyingFarm}
                        </span>
                        <SourceSnapshot allocations={allocations} quantityLabel={c.batchQuantity} />
                      </Box>
                    )}
                  </Stack>
                </Box>
              );
            })}
          </Stack>
        ) : (
          <ListState
            embedded
            loading
            loadingLabel={c.detailLoading}
            loadingPlaceholder={<ProductsSkeleton />}
            hasData={false}
            isEmpty={false}
            empty=""
            error=""
            onRetry={() => {}}
            retryLabel={t.common.retry}
          />
        )}
        {edit && !edit.rows.length && (
          <Text size="sm" c="danger" role="alert">
            {c.editLinesEmpty}
          </Text>
        )}
        {edit?.footer}
      </Stack>
    </DataListPaper>
  );
}
