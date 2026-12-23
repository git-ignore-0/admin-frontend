"use client";

import { Box, Button, Group, Skeleton, Stack, Text } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FarmProductLinkRecovery } from "@/components/farm-product-link-recovery";
import { FormSelect } from "@/components/nfv-controls";
import { RecoveryAlert } from "@/components/recovery-alert";
import { farmName, StockFarmSelect } from "@/components/stock-farm-select";
import type { AdminLocale } from "@/lib/admin-i18n";
import { requestErrorMessage } from "@/lib/client-error";
import { formatCommerceQuantity } from "@/lib/commerce-quantity";
import { farmSupplyKey } from "@/lib/farm-query";
import { farmProductLinkIssue, farmsCopy } from "@/lib/farms-copy";
import { listAvailableFarmProducts } from "@/lib/farms-api";
import { DEFAULT_STOCK_LEDGER_SORT, stockLedgerQuery } from "@/lib/stock-ledger-api";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";
import { stockPeriodForPreset } from "@/lib/stock-ledger-navigation";
import { useFarmProductLinkWrite } from "@/lib/use-farm-product-link-write";

const copy = {
  vi: {
    noFarms: "Chưa có trang trại nào cung cấp sản phẩm này.",
    addFarm: "Thêm trang trại cung cấp",
    newFarm: "Trang trại cung cấp mới",
    add: "Thêm",
    cannotLink: "Không thêm được sản phẩm này cho trang trại đã chọn.",
  },
  en: {
    noFarms: "No Farm supplies this product yet.",
    addFarm: "Add a supplying Farm",
    newFarm: "New supplying Farm",
    add: "Add",
    cannotLink: "This product cannot be added to the chosen Farm.",
  },
} satisfies Record<AdminLocale, Record<string, string>>;

/** The Farms supplying one product now, from its stock ledger, with each one's stock. */
export function useProductFarms(productId: string) {
  const [period] = useState(() => stockPeriodForPreset("week"));
  const ledger = useQuery(
    stockLedgerQuery({
      group: "farm",
      productId: productId.toLowerCase(),
      ...period,
      search: "",
      sort: DEFAULT_STOCK_LEDGER_SORT,
      page: 1,
    }),
  );
  const summary = ledger.data?.meta.summary;
  return {
    ledger,
    sku: summary?.product.sku,
    saleMode: summary?.product.sale_mode,
    farms: (summary?.farms ?? []).filter((farm) => farm.supplying),
  };
}

export type ProductFarms = ReturnType<typeof useProductFarms>;

/**
 * Choose the Farm to receive one product from, among those supplying it, in a select like the
 * receipt screen's Farm field. Adding a Farm is its own step, opened beside the select: one
 * link request, answered here, after which the Farm is chosen.
 */
export function ProductFarmPicker({
  productId,
  productFarms,
  value,
  onChange,
  available,
  disabled = false,
}: {
  productId: string;
  productFarms: ProductFarms;
  /** The chosen Farm, by id. */
  value?: string;
  onChange: (farmId: string) => void;
  /** Stock each Farm can sell today for an order line, by lower-case Farm id. */
  available?: ReadonlyMap<string, number>;
  disabled?: boolean;
}) {
  const { locale, t } = useAdminI18n();
  const c = copy[locale];
  const s = stockLedgerCopy(locale);
  const { ledger, sku, saleMode, farms } = productFarms;
  const chosen = value?.toLowerCase();
  const listed = farms.find((farm) => farm.id.toLowerCase() === chosen);
  const [adding, setAdding] = useState(false);

  function label(farm: (typeof farms)[number]) {
    // For an order line, the stock it can use today; otherwise what the Farm holds now.
    const count = available ? (available.get(farm.id.toLowerCase()) ?? 0) : farm.stock;
    return s.farmStockOption
      .replace("{name}", farmName(farm, locale))
      .replace("{count}", formatCommerceQuantity(count, saleMode, locale));
  }

  if (ledger.isPending) return <Skeleton height={36} aria-label={s.loadingFarms} />;
  if (ledger.isError)
    return (
      <RecoveryAlert
        message={requestErrorMessage(ledger.error, t)}
        retryLabel={t.common.retry}
        onRetry={() => void ledger.refetch()}
        loading={ledger.isFetching}
      />
    );

  const supplying = new Set(farms.map((farm) => farm.id.toLowerCase()));
  return (
    <Stack gap="sm">
      <Group align="flex-end" gap="xs" wrap="nowrap">
        <Box flex={1} miw={0} maw={420}>
          <FormSelect
            label={s.farm}
            required
            placeholder={farms.length ? s.chooseFarm : c.noFarms}
            value={listed?.id ?? null}
            disabled={disabled || !farms.length}
            data={farms.map((farm) => ({ value: farm.id, label: label(farm) }))}
            onChange={(farmId) => {
              if (farmId) onChange(farmId);
            }}
          />
        </Box>
        {!adding && (
          <Button
            variant="default"
            leftSection={<IconPlus size={16} aria-hidden />}
            disabled={disabled}
            onClick={() => setAdding(true)}
          >
            {c.addFarm}
          </Button>
        )}
      </Group>
      {adding && (
        <AddSupplyingFarm
          productId={productId}
          sku={sku}
          supplying={supplying}
          disabled={disabled}
          onAdded={onChange}
          onClose={() => setAdding(false)}
          onStale={() => void ledger.refetch()}
        />
      )}
    </Stack>
  );
}

/**
 * The product among those the Farm can link, new or again; `null` when it cannot. The search
 * by SKU also matches names, so the product may be on a later page.
 */
async function findLinkable(farmId: string, product: string, sku: string, signal: AbortSignal) {
  for (let page = 1; ; page += 1) {
    const result = await listAvailableFarmProducts(farmId, { search: sku, page }, signal);
    const row = result.data.find((item) => item.id.toLowerCase() === product);
    if (row) return row;
    if (page * result.meta.page_size >= result.meta.total) return null;
  }
}

function AddSupplyingFarm({
  productId,
  sku,
  supplying,
  disabled,
  onAdded,
  onClose,
  onStale,
}: {
  productId: string;
  sku?: string;
  supplying: ReadonlySet<string>;
  disabled: boolean;
  onAdded: (farmId: string) => void;
  onClose: () => void;
  /** The supplying Farms may have changed elsewhere: read them again. */
  onStale: () => void;
}) {
  const { locale, t } = useAdminI18n();
  const c = copy[locale];
  const s = stockLedgerCopy(locale);
  const product = productId.toLowerCase();
  const [farmId, setFarmId] = useState("");
  const link = useFarmProductLinkWrite(farmId);
  // Core says whether the product can be linked to this Farm, new or again.
  const linkable = useQuery({
    queryKey: [...farmSupplyKey(farmId), "available", { product }],
    queryFn: farmId && sku ? ({ signal }) => findLinkable(farmId, product, sku, signal) : skipToken,
  });
  const locked = disabled || link.unresolved;

  function added(id = farmId) {
    link.clearFailure();
    onClose();
    onAdded(id);
  }

  // Core will not link it, or says it is linked already: the Farm may supply the product
  // since the list was read, as from another tab. Read the list again; once it shows the
  // Farm, choose it instead of asking to add it.
  const refused = linkable.data === null || link.failure?.kind === "conflict";
  const staleRef = useRef(onStale);
  staleRef.current = onStale;
  useEffect(() => {
    if (farmId && refused) staleRef.current();
  }, [farmId, refused]);
  const nowSupplying = Boolean(farmId) && supplying.has(farmId.toLowerCase());
  const addedRef = useRef(added);
  addedRef.current = added;
  useEffect(() => {
    if (nowSupplying && !link.unresolved) addedRef.current();
  }, [nowSupplying, link.unresolved]);

  return (
    <Stack gap="xs">
      <Group align="flex-end" gap="xs" wrap="nowrap">
        <Box flex={1} miw={0}>
          <StockFarmSelect
            label={c.newFarm}
            placeholder={s.chooseFarm}
            clearable={false}
            activeOnly
            exclude={supplying}
            disabled={locked}
            value={farmId || undefined}
            onChange={(id) => {
              if (!id || locked) return;
              link.clearFailure();
              setFarmId(id);
            }}
          />
        </Box>
        <Button
          loading={link.pending || linkable.isFetching}
          // A key conflict is acknowledged first, in the recovery below.
          disabled={
            locked ||
            !linkable.data ||
            link.blocked ||
            link.failure?.kind === "idempotency_conflict"
          }
          onClick={() => {
            if (linkable.data) link.submit([linkable.data], () => added());
          }}
        >
          {c.add}
        </Button>
        <Button variant="default" disabled={link.unresolved} onClick={onClose}>
          {farmsCopy(locale).cancel}
        </Button>
      </Group>
      {linkable.isError && (
        <RecoveryAlert
          message={requestErrorMessage(linkable.error, t)}
          retryLabel={t.common.retry}
          onRetry={() => void linkable.refetch()}
          loading={linkable.isFetching}
        />
      )}
      {linkable.data === null && (
        <Text size="sm" c="danger" role="alert">
          {c.cannotLink}
        </Text>
      )}
      <FarmProductLinkRecovery write={link} onSuccess={() => added()} />
      {link.failure?.kind === "conflict" && (
        <Text size="sm" c="danger" role="alert">
          {farmProductLinkIssue(link.failure.itemCodes[product] ?? "", locale)}
        </Text>
      )}
      {link.failure?.kind === "rejected" && (
        <Text size="sm" c="danger" role="alert">
          {requestErrorMessage(link.failure.cause, t)}
        </Text>
      )}
    </Stack>
  );
}
