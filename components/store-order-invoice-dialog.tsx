"use client";

import { ActionIcon, Button, Group, Modal, Tooltip } from "@mantine/core";
import { IconPrinter } from "@tabler/icons-react";
import { useEffect, useRef } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { StoreOrderInvoice } from "@/components/store-order-invoice";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";
import type { StoreOrder } from "@/lib/types";

import styles from "./store-order-invoice.module.css";

export function StoreOrderInvoiceDialog({
  order,
  opener,
  onClose,
}: {
  order: StoreOrder;
  opener: HTMLButtonElement | null;
  onClose: () => void;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const restoreOnClose = useRef(false);
  // The invoice names the ward and province, so wait for those before printing.
  const { loading } = useAdministrativeUnitNames(
    order.shipping_address.province_code,
    order.shipping_address.ward_code,
    locale,
  );

  useEffect(() => {
    // The parent unmounts the dialog, so restore focus after its portal is removed.
    return () => {
      if (!restoreOnClose.current) return;
      queueMicrotask(() => {
        if (opener?.isConnected && document.activeElement === document.body) {
          opener.focus({ preventScroll: true });
        }
      });
    };
  }, [opener]);

  function closeDialog() {
    restoreOnClose.current = true;
    onClose();
  }

  return (
    <Modal.Root
      opened
      onClose={closeDialog}
      centered
      size="lg"
      returnFocus={false}
      portalProps={{ reuseTargetNode: false, className: "store-order-invoice-portal" }}
      classNames={{
        overlay: styles.noPrint,
        header: styles.noPrint,
        inner: styles.printInner,
        content: styles.printContent,
        body: styles.printBody,
      }}
    >
      <Modal.Overlay />
      <Modal.Content>
        <Modal.Header>
          <Modal.Title>{c.printInvoice}</Modal.Title>
          <Modal.CloseButton aria-label={c.closeInvoice} />
        </Modal.Header>
        <Modal.Body>
          <StoreOrderInvoice order={order} />
          <Group className={styles.noPrint} justify="flex-end" mt="md" gap="xs">
            <Button variant="default" type="button" onClick={closeDialog}>
              {c.closeInvoice}
            </Button>
            <Button type="button" loading={loading} onClick={() => window.print()}>
              {c.print}
            </Button>
          </Group>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
}

export function StoreOrderPrintButton({
  loading,
  disabled,
  describedBy,
  variant = "default",
  onClick,
}: {
  loading: boolean;
  disabled?: boolean;
  describedBy?: string;
  variant?: "default" | "subtle";
  onClick: (opener: HTMLButtonElement) => void;
}) {
  const { locale } = useAdminI18n();
  const { printInvoice } = storeOrdersCopy(locale);
  return (
    <Tooltip label={printInvoice}>
      <ActionIcon
        variant={variant}
        type="button"
        aria-label={printInvoice}
        aria-describedby={describedBy}
        aria-busy={loading}
        loading={loading}
        disabled={disabled}
        onClick={(event) => onClick(event.currentTarget)}
      >
        <IconPrinter size={17} aria-hidden />
      </ActionIcon>
    </Tooltip>
  );
}
