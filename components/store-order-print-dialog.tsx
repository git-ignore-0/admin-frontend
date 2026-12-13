"use client";

import { ActionIcon, Button, Group, Modal, SegmentedControl, Tabs, Tooltip } from "@mantine/core";
import { IconPrinter } from "@tabler/icons-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { StoreOrderInvoice } from "@/components/store-order-invoice";
import { StoreOrderSheet } from "@/components/store-order-sheet";
import { buildOrderSheet } from "@/lib/store-order-invoice";
import { canPrintStoreInvoice } from "@/lib/store-orders";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";
import type { StoreOrder } from "@/lib/types";

import layout from "./overlay-layout.module.css";
import styles from "./store-order-invoice.module.css";

type PrintDocument = "sheet" | "invoice";

export function StoreOrderPrintDialog({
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
  const [printLocale, setPrintLocale] = useState(locale);
  const invoiceAllowed = canPrintStoreInvoice(order);
  const [selected, setSelected] = useState<PrintDocument>(invoiceAllowed ? "invoice" : "sheet");
  const active = invoiceAllowed ? selected : "sheet";
  const content = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const restoreOnClose = useRef(false);

  useLayoutEffect(() => {
    // The whole dialog scrolls on very short screens.
    if (content.current) content.current.scrollTop = 0;
    if (body.current) body.current.scrollTop = 0;
  }, [active]);

  const { province_code, ward_code } = order.shipping_address;
  const { loading, provinceName, wardName } = useAdministrativeUnitNames(
    active === "invoice" ? province_code : null,
    active === "invoice" ? ward_code : null,
    printLocale,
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
        content: `${layout.content} ${layout.recordDetailContent} ${styles.printContent}`,
        body: `${layout.body} ${styles.printBody}`,
      }}
    >
      <Modal.Overlay />
      <Tabs
        value={active}
        onChange={(value) => {
          if (value === "sheet" || (value === "invoice" && invoiceAllowed)) setSelected(value);
        }}
        keepMounted={false}
      >
        <Modal.Content ref={content} aria-label={c.printOrder}>
          <Modal.Header py="xs">
            <Tabs.List aria-label={c.printDocument}>
              <Tabs.Tab value="sheet" px="xs">
                {c.orderSheet}
              </Tabs.Tab>
              <Tabs.Tab
                value="invoice"
                px="xs"
                disabled={!invoiceAllowed}
                aria-label={c.salesInvoice}
              >
                <span className={styles.fullLabel}>{c.salesInvoice}</span>
                <span className={styles.shortLabel}>{c.invoiceShort}</span>
              </Tabs.Tab>
            </Tabs.List>
            <Modal.CloseButton aria-label={t.common.close} />
          </Modal.Header>
          <Modal.Body ref={body}>
            <Tabs.Panel value="sheet" tabIndex={0} data-document="sheet">
              {active === "sheet" && (
                <StoreOrderSheet data={buildOrderSheet(order, printLocale)} locale={printLocale} />
              )}
            </Tabs.Panel>
            <Tabs.Panel value="invoice" tabIndex={0}>
              <StoreOrderInvoice order={order} locale={printLocale} location={location} />
            </Tabs.Panel>
          </Modal.Body>
          <Group
            component="footer"
            className={`${layout.footer} ${styles.noPrint}`}
            justify="space-between"
            px="md"
            py="sm"
            gap="xs"
          >
            <SegmentedControl
              aria-label={c.printLanguage}
              size="xs"
              radius="xl"
              value={printLocale}
              onChange={(value) => setPrintLocale(value === "en" ? "en" : "vi")}
              data={[
                { value: "vi", label: t.common.vietnamese },
                { value: "en", label: t.common.english },
              ]}
            />
            <Button
              type="button"
              loading={active === "invoice" && loading}
              onClick={() => window.print()}
            >
              {c.print}
            </Button>
          </Group>
        </Modal.Content>
      </Tabs>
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
  const { printOrder } = storeOrdersCopy(locale);
  return (
    <Tooltip label={printOrder}>
      <ActionIcon
        variant="default"
        type="button"
        aria-label={printOrder}
        disabled={disabled}
        onClick={(event) => onClick(event.currentTarget)}
      >
        <IconPrinter size={17} aria-hidden />
      </ActionIcon>
    </Tooltip>
  );
}
