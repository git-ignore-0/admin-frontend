"use client";

import { Alert, Stack, Text } from "@mantine/core";
import { type FormEvent, type ReactNode, useState } from "react";

import {
  AddressFields,
  useAddressFields,
  type AddressFieldsValue,
} from "@/components/address-fields";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { EditableSection, EditorActions, useEditorSave } from "@/components/editable-section";
import { useToast } from "@/components/toast-provider";
import { requireUserShippingAddress } from "@/lib/admin-users";
import { api } from "@/lib/client-api";
import { type ClientApiError, requestErrorMessage } from "@/lib/client-error";
import type { UserShippingAddress } from "@/lib/types";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";

type AddressProps = {
  userId: string;
  address: UserShippingAddress | null | undefined;
  historicalLocation?: AddressFieldsValue;
  canEdit: boolean;
  disabled: boolean;
  refresh: () => Promise<unknown>;
  onProtectedTarget: () => void;
  onSavingChange: (saving: boolean) => void;
  onAddressSaved: (address: UserShippingAddress, expectedVersion: string | null) => void;
};

function addressDraft(address: AddressFieldsValue | undefined): AddressFieldsValue {
  return {
    province_code: address?.province_code ?? "",
    ward_code: address?.ward_code ?? "",
    address: address?.address ?? "",
  };
}

export function UserShippingAddressSection({
  embedded = false,
  feedback,
  onEditingChange,
  ...props
}: AddressProps & {
  embedded?: boolean;
  feedback?: ReactNode;
  onEditingChange?: (editing: boolean) => void;
}) {
  const { t } = useAdminI18n();
  const { address, historicalLocation, canEdit, disabled } = props;
  const location = address === undefined ? historicalLocation : address;
  const hasLocation =
    location &&
    [location.address, location.province_code, location.ward_code].some((value) => value.trim());
  const copy = t.users.shippingAddress;
  if (!canEdit && !hasLocation && !feedback) return null;

  return (
    <EditableSection
      title={copy.title}
      editLabel={hasLocation ? copy.edit : copy.add}
      canEdit={canEdit}
      disabled={disabled}
      embedded={embedded}
      notice={
        !feedback &&
        address?.is_supported === false && (
          <Alert color="warning">{t.csaCustomers.shippingAreaUnsupported}</Alert>
        )
      }
      footer={feedback}
      onEditingChange={onEditingChange}
      editor={(headingId, close) => (
        <ShippingAddressEditor {...props} headingId={headingId} onClose={close} />
      )}
    >
      {location && hasLocation ? (
        <ShippingAddressView location={location} embedded={embedded} />
      ) : (
        <Text c="dimmed" size="sm">
          {copy.empty}
        </Text>
      )}
    </EditableSection>
  );
}

// Its own component so the unit names are read only while the address is shown.
function ShippingAddressView({
  location,
  embedded,
}: {
  location: AddressFieldsValue;
  embedded: boolean;
}) {
  const { locale } = useAdminI18n();
  const { provinceName, wardName } = useAdministrativeUnitNames(
    location.province_code || null,
    location.ward_code || null,
    locale,
  );
  const areaName = [wardName ?? location.ward_code, provinceName ?? location.province_code]
    .filter(Boolean)
    .join(", ");

  return (
    <Stack gap={4} style={{ overflowWrap: "anywhere" }}>
      {location.address && (
        <Text size={embedded ? "md" : undefined} style={{ whiteSpace: "pre-wrap" }}>
          {location.address}
        </Text>
      )}
      {areaName && (
        <Text c="dimmed" size="sm">
          {areaName}
        </Text>
      )}
    </Stack>
  );
}

function ShippingAddressEditor({
  userId,
  address,
  historicalLocation,
  disabled,
  refresh,
  onProtectedTarget,
  onSavingChange,
  onAddressSaved,
  headingId,
  onClose,
}: AddressProps & { headingId: string; onClose: () => void }) {
  const { t } = useAdminI18n();
  const toast = useToast();
  const copy = t.users.shippingAddress;
  const addressCopy = t.addressFields;
  const [originalAddress, setOriginalAddress] = useState(address);
  const [draft, setDraft] = useState(() => addressDraft(address ?? historicalLocation));
  const [versionConflict, setVersionConflict] = useState(false);
  const [error, setError] = useState("");
  const { form, saving, save } = useEditorSave(onSavingChange);
  const addressState = useAddressFields(draft);
  const blocked = disabled || saving;
  const expectedVersion = originalAddress?.updated_at ?? null;
  const addressChanged = expectedVersion !== (address?.updated_at ?? null);
  const needsLatestAddress = versionConflict || addressChanged;
  const hasChanges =
    !originalAddress ||
    draft.province_code !== originalAddress.province_code ||
    draft.ward_code !== originalAddress.ward_code ||
    draft.address.trim() !== originalAddress.address;
  const canSave = !blocked && !needsLatestAddress && hasChanges && addressState.valid;

  function loadLatestAddress() {
    setDraft(addressDraft(address ?? historicalLocation));
    setOriginalAddress(address);
    setVersionConflict(false);
    setError("");
    form.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setError("");
    void save(
      async (signal, isCurrent) => {
        const saved = await api<UserShippingAddress>(
          `admin/users/${encodeURIComponent(userId)}/shipping-address`,
          {
            method: "PUT",
            signal,
            body: JSON.stringify({
              ...draft,
              address: draft.address.trim(),
              expected_updated_at: expectedVersion,
            }),
          },
          { shouldRedirectToLogin: isCurrent },
        );
        if (!isCurrent()) return;
        requireUserShippingAddress(saved);
        onAddressSaved(saved, expectedVersion);
        toast(copy.saved);
        onClose();
      },
      (caught) => {
        const failure = caught instanceof Error ? (caught as ClientApiError) : undefined;
        if (failure?.message === "shipping_area_unsupported") {
          setError(t.csaCustomers.shippingAreaUnsupported);
          void addressState.query.refetch();
        } else if (failure?.message === "account_target_protected") {
          onProtectedTarget();
        } else if (failure?.message === "shipping_address_changed") {
          // Offer the latest address only once it has been read.
          void refresh().then(() => setVersionConflict(true));
        } else {
          setError(
            requestErrorMessage(caught, t, {
              province_code: addressCopy.province,
              ward_code: addressCopy.ward,
              address: addressCopy.address,
            }),
          );
          if (failure?.status === 403 && failure.message !== "csrf_rejected") refresh();
        }
      },
    );
  }

  return (
    <form ref={form} tabIndex={-1} aria-labelledby={headingId} aria-busy={saving} onSubmit={submit}>
      <Stack gap="sm">
        <AddressFields value={draft} onChange={setDraft} state={addressState} disabled={blocked} />
        <EditorActions
          error={error}
          conflict={
            needsLatestAddress && {
              message: copy.versionConflict,
              label: copy.useLatest,
              disabled: blocked,
              onUseLatest: loadLatestAddress,
            }
          }
          cancelLabel={copy.cancel}
          saveLabel={copy.save}
          saving={saving}
          canSave={canSave}
          onCancel={onClose}
        />
      </Stack>
    </form>
  );
}
