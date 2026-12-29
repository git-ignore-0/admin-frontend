"use client";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import type { StoreOrderGuest } from "@/lib/admin-store-order-api";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";

/** A saved address on one line, with codes standing in until the area names load. */
export function AddressLine({
  address,
}: {
  address: Pick<StoreOrderGuest, "address" | "province_code" | "ward_code">;
}) {
  const { locale } = useAdminI18n();
  const { provinceName, wardName } = useAdministrativeUnitNames(
    address.province_code,
    address.ward_code,
    locale,
  );
  return [address.address, wardName ?? address.ward_code, provinceName ?? address.province_code]
    .filter(Boolean)
    .join(", ");
}
