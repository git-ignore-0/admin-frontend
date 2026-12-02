"use client";

import { Alert, Modal, Stack, Text } from "@mantine/core";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { UserPicker } from "@/components/admin-user-picker";
import { useAdminUserDetail, useAdminUsersMutationAccess } from "@/lib/admin-users-query";
import { requestErrorMessage } from "@/lib/client-error";
import { csaCustomerAssignmentHref, type CustomerListContext } from "@/lib/csa-customers-query";
import layout from "./overlay-layout.module.css";

type Props = {
  opened: boolean;
  context: CustomerListContext;
  onClose: () => void;
};

export function CSAFirstAssignmentDialog({ opened, context, onClose }: Props) {
  const { t } = useAdminI18n();
  return (
    <Modal.Root
      opened={opened}
      onClose={onClose}
      size={480}
      classNames={{ content: layout.content, body: layout.body }}
    >
      <Modal.Overlay />
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{t.csaCustomers.selectAccount}</Modal.Title>
          <Modal.CloseButton aria-label={t.common.close} />
        </Modal.Header>
        {opened && <AccountSelection context={context} onClose={onClose} />}
      </Modal.Content>
    </Modal.Root>
  );
}

type AccountCheck = { id: string; accessCurrent: () => boolean };

function AccountSelection({ context, onClose }: Omit<Props, "opened">) {
  const { locale, t } = useAdminI18n();
  const router = useRouter();
  const { captureMutationAccess } = useAdminUsersMutationAccess();
  const active = useRef<AccountCheck | null>(null);
  const [pending, setPending] = useState<AccountCheck | null>(null);
  const [error, setError] = useState("");
  const {
    data,
    error: readError,
    accessDenied,
    waitingForConnection,
    isPending,
    isFetching,
  } = useAdminUserDetail(pending?.id ?? null, locale);
  const account = data?.data;
  const destination = pending ? csaCustomerAssignmentHref(context, pending.id, true) : null;

  useEffect(() => {
    if (!pending || active.current !== pending || !destination) return;
    const accessLost = accessDenied || !pending.accessCurrent();
    if (!accessLost && !waitingForConnection && (isPending || isFetching)) return;

    active.current = null;
    setPending(null);
    if (accessDenied) return;
    if (accessLost) setError(t.common.forbidden);
    else if (waitingForConnection) setError(t.users.offline);
    else if (readError) setError(requestErrorMessage(readError, t));
    else if (!account || account.status !== "active") setError(t.memberships.userUnavailable);
    else if (account.has_csa_membership) setError(t.memberships.firstAlreadyAssigned);
    else {
      onClose();
      router.push(destination);
    }
  }, [
    accessDenied,
    account,
    destination,
    isFetching,
    isPending,
    onClose,
    pending,
    readError,
    router,
    t,
    waitingForConnection,
  ]);

  return (
    <Modal.Body>
      <Stack gap="sm">
        <UserPicker
          inlineResults
          description={t.csaCustomers.chooseUser}
          status="active"
          hasMembership={false}
          userId={null}
          name={undefined}
          disabled={false}
          checking={Boolean(pending)}
          onChange={(id) => {
            if (!id || active.current) return;
            const accessCurrent = captureMutationAccess();
            if (!accessCurrent) {
              setError(t.common.forbidden);
              return;
            }
            const check = { id, accessCurrent };
            active.current = check;
            setError("");
            setPending(check);
          }}
        />
        {pending && (
          <Text size="sm" c="dimmed" role="status">
            {t.csaCustomers.loadingAccount}
          </Text>
        )}
        {error && (
          <Alert color="danger" role="alert">
            {error}
          </Alert>
        )}
      </Stack>
    </Modal.Body>
  );
}
