"use client";

import {
  ActionIcon,
  Alert,
  Button,
  Stack,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { useClipboard } from "@mantine/hooks";
import { IconCheck, IconCopy, IconRefresh } from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState, type RefObject } from "react";

import { AddressLine } from "@/components/address-line";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { DialogFrame } from "@/components/dialog-frame";
import type { AdminDictionary, AdminLocale } from "@/lib/admin-i18n";
import type { StoreOrderGuest } from "@/lib/admin-store-order-api";
import { accountFailure } from "@/lib/admin-users";
import { useRefreshAdminUsers } from "@/lib/admin-users-query";
import { apiErrorContext, isUncertainMutationError, type ClientApiError } from "@/lib/client-error";
import {
  createGuestAccount,
  suggestGuestPassword,
  type GuestAccountRequest,
} from "@/lib/guest-contacts";
import { guestAccountMessage, guestContactsCopy } from "@/lib/guest-contacts-copy";
import { guestContactsKey } from "@/lib/guest-contacts-query";
import { formatVietnamPhone } from "@/lib/phone-number";
import { storeOrdersCopy } from "@/lib/store-orders-copy";

type AccountOwner = { user_id: string; name: string; active: boolean };
/** Refusals that mean the guest in the saved list is gone or different now. */
const staleGuestCodes = new Set([
  "guest_account_locked",
  "store_guest_contact_not_found",
  "store_guest_contact_changed",
]);
type Refusal = {
  message?: string;
  /** Shown at the password field. */
  password?: string;
  /** The account that already has this phone number. */
  owner?: AccountOwner;
};

function describeRefusal(error: ClientApiError, t: AdminDictionary, locale: AdminLocale): Refusal {
  const copy = guestContactsCopy(locale);
  switch (error.message) {
    case "store_guest_account_exists": {
      const owner = apiErrorContext<AccountOwner>(error);
      if (!owner) break;
      const message = owner.active
        ? copy.accountExists.replace("{name}", () => owner.name)
        : copy.accountLocked;
      return { message, owner };
    }
    case "guest_account_locked":
      return { message: copy.accountLocked };
    case "store_guest_contact_not_found":
      return { message: copy.removed };
    case "store_guest_contact_changed":
      return { message: copy.guestChanged };
    case "store_shipping_area_unsupported":
      return { message: t.csaCustomers.shippingAreaUnsupported };
    case "store_phone_invalid":
      return { message: t.phoneInput.invalid };
  }
  const { fields, message } = accountFailure(error, t, locale);
  return {
    message: error.field === "recipient_name" ? copy.accountNameTooLong : message,
    password: fields.password1,
  };
}

/** Create an account for a saved guest, then show the password once so it can be sent. */
export function GuestAccountDialog({
  contactId,
  guest,
  publicOrigin,
  fallbackFocusRef,
  onAccount,
  onClose,
}: {
  contactId: string;
  /** The details on the order form, already checked. */
  guest: StoreOrderGuest;
  publicOrigin: string | null;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  /** A new account, or the one that already has this phone number. */
  onAccount: (userId: string) => void;
  onClose: () => void;
}) {
  const { locale, t } = useAdminI18n();
  const copy = guestContactsCopy(locale);
  const orderCopy = storeOrdersCopy(locale);
  const client = useQueryClient();
  const refreshUsers = useRefreshAdminUsers();
  const scope = useAdminRecordScope(contactId);
  const formId = useId();
  // The password lives only here: never in the order draft or the query cache.
  const [password, setPassword] = useState(suggestGuestPassword);
  const [suggested, setSuggested] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ClientApiError>();
  /** A request whose result is unknown; only this exact one may be sent again. */
  const [unresolved, setUnresolved] = useState<GuestAccountRequest>();
  const [created, setCreated] = useState(false);
  const sending = useRef(false);
  const selected = useRef(false);

  const phone = formatVietnamPhone(guest.phone_number) ?? guest.phone_number;
  if (created)
    return (
      <CreatedAccount
        name={guest.recipient_name}
        message={guestAccountMessage({ origin: publicOrigin, phone, password }, locale)}
        fallbackFocusRef={fallbackFocusRef}
        onClose={onClose}
      />
    );

  const refreshGuests = () => void client.invalidateQueries({ queryKey: guestContactsKey });
  const { owner, ...failure }: Refusal = !error
    ? {}
    : unresolved
      ? { message: orderCopy.mutationUncertain }
      : describeRefusal(error, t, locale);

  async function submit() {
    const password1 = password.trim();
    if (sending.current || owner || !password1) return;
    const request = unresolved ?? { ...guest, password1, idempotency_key: crypto.randomUUID() };
    const current = scope.capture();
    sending.current = true;
    setPassword(password1);
    setBusy(true);
    setError(undefined);
    try {
      const userId = await createGuestAccount(contactId, request, locale);
      if (!current()) return;
      setCreated(true);
      onAccount(userId);
      void refreshUsers();
    } catch (caught) {
      if (!current()) return;
      const failed = caught as ClientApiError;
      setError(failed);
      setUnresolved(isUncertainMutationError(failed) ? request : undefined);
      if (staleGuestCodes.has(failed.message)) refreshGuests();
    } finally {
      sending.current = false;
      if (current()) setBusy(false);
    }
  }

  const passwordLocked = busy || Boolean(unresolved || owner);
  function changePassword(next: string, isSuggestion = false) {
    setPassword(next);
    setSuggested(isSuggestion);
    setError(undefined);
  }

  return (
    <ConfirmationDialog
      title={t.users.accountActions.create}
      cancelLabel={copy.cancel}
      confirmLabel={unresolved ? orderCopy.retryRequest : t.users.accountActions.create}
      busyLabel={copy.creatingAccount}
      busy={busy}
      confirmDisabled={Boolean(owner) || !password.trim()}
      formId={formId}
      error={failure.message}
      alternateLabel={owner?.active ? copy.useAccount : undefined}
      onAlternate={() => {
        if (!owner) return;
        onAccount(owner.user_id);
        onClose();
      }}
      fallbackFocusRef={fallbackFocusRef}
      onCancel={() => {
        // The account may exist after all, and then the guest is gone.
        if (unresolved) refreshGuests();
        onClose();
      }}
    >
      <Stack gap={4} style={{ overflowWrap: "anywhere" }}>
        <Text fw={600}>{guest.recipient_name}</Text>
        <Text>{phone}</Text>
        <Text size="sm" c="dimmed">
          <AddressLine address={guest} />
        </Text>
      </Stack>
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          // React bubbles this through the dialog's portal to the order form around it.
          event.stopPropagation();
          void submit();
        }}
      >
        <TextInput
          data-autofocus
          label={copy.accountPassword}
          // A suggested password already meets the rules.
          description={
            suggested && !failure.password ? undefined : t.users.accountActions.passwordPolicy
          }
          inputWrapperOrder={["label", "input", "description", "error"]}
          name="password1"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          disabled={passwordLocked}
          error={failure.password}
          value={password}
          onFocus={(event) => {
            if (selected.current) return;
            selected.current = true;
            event.currentTarget.select();
          }}
          onChange={(event) => changePassword(event.currentTarget.value)}
          rightSectionPointerEvents="all"
          rightSection={
            <Tooltip label={copy.anotherPassword}>
              <ActionIcon
                type="button"
                size="sm"
                aria-label={copy.anotherPassword}
                disabled={passwordLocked}
                onClick={() => changePassword(suggestGuestPassword(), true)}
              >
                <IconRefresh size={17} aria-hidden />
              </ActionIcon>
            </Tooltip>
          }
        />
      </form>
      <Text size="sm" c="dimmed">
        {copy.accountEffect}
      </Text>
    </ConfirmationDialog>
  );
}

function CreatedAccount({
  name,
  message,
  fallbackFocusRef,
  onClose,
}: {
  name: string;
  message: string;
  fallbackFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const { locale } = useAdminI18n();
  const copy = guestContactsCopy(locale);
  const clipboard = useClipboard();
  return (
    <DialogFrame
      title={copy.accountCreated}
      // A stray click or Escape would lose the password.
      dismissDisabled
      fallbackFocusRef={fallbackFocusRef}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="default" onClick={onClose}>
            {copy.continueOrder}
          </Button>
          <Button
            type="button"
            data-autofocus
            leftSection={
              clipboard.copied ? (
                <IconCheck size={16} aria-hidden />
              ) : (
                <IconCopy size={16} aria-hidden />
              )
            }
            onClick={() => {
              clipboard.reset();
              clipboard.copy(message);
            }}
          >
            {clipboard.copied ? copy.messageCopied : copy.copyMessage}
          </Button>
        </>
      }
    >
      <Stack gap="md">
        <Alert color="success" role="status">
          {copy.accountSelected.replace("{name}", () => name)}
        </Alert>
        <Textarea
          label={copy.messageLabel}
          description={copy.passwordOnce}
          value={message}
          readOnly
          autosize
        />
        {clipboard.error && !clipboard.copied && (
          <Text size="sm" c="danger" role="alert">
            {copy.copyFailed}
          </Text>
        )}
      </Stack>
    </DialogFrame>
  );
}
