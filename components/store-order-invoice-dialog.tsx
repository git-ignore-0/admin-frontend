"use client";

import { ActionIcon, Button, Group, Modal, SegmentedControl, Tooltip } from "@mantine/core";
import { IconPrinter } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { StoreOrderInvoice } from "@/components/store-order-invoice";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";
import type { StoreOrder } from "@/lib/types";

import layout from "./overlay-layout.module.css";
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
  const { locale, t } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const [invoiceLocale, setInvoiceLocale] = useState(locale);
  const restoreOnClose = useRef(false);
  // The invoice names the ward and province, so wait for those before printing.
  const { province_code, ward_code } = order.shipping_address;
  const { loading, provinceName, wardName } = useAdministrativeUnitNames(
    province_code,
    ward_code,
    invoiceLocale,
  );
  const location = [wardName ?? ward_code, provinceName ?? province_code]
    .filter(Boolean)
    .join(", ");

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
        content: `${layout.content} ${styles.printContent}`,
        body: `${layout.body} ${styles.printBody}`,
      }}
    >
      <Modal.Overlay />
      <Modal.Content>
        <Modal.Header>
          <Group gap="sm">
            <Modal.Title>{c.printInvoice}</Modal.Title>
            <SegmentedControl
              aria-label={c.invoiceLanguage}
              size="xs"
              radius="xl"
              value={invoiceLocale}
              onChange={(value) => setInvoiceLocale(value === "en" ? "en" : "vi")}
              data={[
                { value: "vi", label: t.common.vietnamese },
                { value: "en", label: t.common.english },
              ]}
            />
          </Group>
          <Modal.CloseButton aria-label={c.closeInvoice} />
        </Modal.Header>
        <Modal.Body>
          <StoreOrderInvoice order={order} locale={invoiceLocale} location={location} />
        </Modal.Body>
        <Group
          component="footer"
          className={`${layout.footer} ${styles.noPrint}`}
          justify="flex-end"
          p="md"
          gap="xs"
        >
          <Button type="button" loading={loading} onClick={() => window.print()}>
            {c.print}
          </Button>
        </Group>
      </Modal.Content>
    </Modal.Root>
  );
}

export function StoreOrderPrintButton({
  disabled,
  onClick,
}: {
  disabled?: boolean;
  onClick: (opener: HTMLButtonElement) => void;
}) {
  const { locale } = useAdminI18n();
  const { printInvoice } = storeOrdersCopy(locale);
  return (
    <Tooltip label={printInvoice}>
      <ActionIcon
        variant="default"
        type="button"
        aria-label={printInvoice}
        disabled={disabled}
        onClick={(event) => onClick(event.currentTarget)}
      >
        <IconPrinter size={17} aria-hidden />
      </ActionIcon>
    </Tooltip>
  );
}
