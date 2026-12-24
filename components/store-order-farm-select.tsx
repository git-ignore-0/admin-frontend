"use client";

import type { ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FormSelect } from "@/components/nfv-controls";
import { inputWithAction } from "@/components/stock-receipt-action";
import { formatCommerceQuantity, type CommerceSaleMode } from "@/lib/commerce-quantity";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import type { StoreOrderFarmChoice, StoreOrderFarmOptionsRow } from "@/lib/store-order-farm-choice";
import lineControls from "./store-order-line-controls.module.css";

/**
 * The Farm a line is filled from, picked among those whose stock selling today covers the
 * quantity; used when recording an order and when adding a Product while preparing.
 */
export function StoreOrderFarmSelect({
  name,
  label,
  saleMode,
  choice,
  options,
  requested,
  pending,
  disabled,
  error,
  missing,
  action,
  onChange,
}: {
  /** The Product's name, for the field's accessible name. */
  name: string;
  /** The field's label where the screen names the Farm otherwise. */
  label?: string;
  saleMode: CommerceSaleMode;
  choice: StoreOrderFarmChoice;
  options: StoreOrderFarmOptionsRow | undefined;
  /** The quantity in the line's base unit, while valid. */
  requested: number | undefined;
  pending: boolean;
  disabled: boolean;
  /** A problem the Backend reported; `true` marks the field without words. */
  error?: string | true;
  /** No Farm is chosen and the Admin should be told. */
  missing?: boolean;
  /** Beside the field, level with its input, such as receiving more stock. */
  action?: ReactNode;
  onChange: (farmId: string) => void;
}) {
  const { locale } = useAdminI18n();
  const copy = storeOrderCreateCopy(locale);
  const formatQuantity = (value: number) => formatCommerceQuantity(value, saleMode, locale);
  const hasEnoughStock = options?.farms.some(
    (farm) => requested !== undefined && farm.available_quantity >= requested,
  );
  const rejectedFarm = options?.farms.find((farm) => farm.farm_id === choice.rejectedFarmId);
  let farmError: string | undefined;
  if (rejectedFarm && requested !== undefined && rejectedFarm.available_quantity < requested) {
    farmError = copy.farmInsufficient
      .replace("{name}", rejectedFarm.farm_name)
      .replace("{available}", formatQuantity(rejectedFarm.available_quantity))
      .replace("{quantity}", formatQuantity(requested));
  } else if (choice.rejectedFarmId && options && !rejectedFarm) {
    farmError = copy.farmInvalid;
  }
  return (
    <FormSelect
      className={lineControls.farmField}
      label={label ?? copy.farm}
      // Notes go under the field, so it stays level with quantity and price.
      inputWrapperOrder={["label", "input", "description", "error"]}
      inputContainer={inputWithAction(action)}
      aria-label={`${label ?? copy.farm} · ${name}`}
      required
      // Notes sit inside the empty field, so they never move the rows below.
      placeholder={
        options && !hasEnoughStock
          ? options.farms.some((farm) => farm.available_quantity > 0)
            ? copy.noFarmForQuantity
            : copy.noFarm
          : pending
            ? copy.farmWaiting
            : copy.farmPlaceholder
      }
      disabled={disabled || !options}
      value={choice.farmId || null}
      error={error ?? farmError ?? (missing ? copy.farmRequired : undefined)}
      data={(options?.farms ?? []).map((farm) => ({
        value: farm.farm_id,
        disabled: requested === undefined || farm.available_quantity < requested,
        label: copy.farmOption
          .replace("{name}", farm.farm_name)
          .replace("{count}", formatQuantity(farm.available_quantity)),
      }))}
      onChange={(farmId) => onChange(farmId ?? "")}
    />
  );
}
