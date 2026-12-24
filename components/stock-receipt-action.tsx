"use client";

import { ActionIcon, Box, Group, Tooltip } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState, type ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import {
  StockReceiptDialog,
  type StockReceiptDialogProps,
} from "@/components/stock-receipt-dialog";
import { stockLedgerCopy } from "@/lib/stock-ledger-copy";

/**
 * The "+" beside an order line: receive stock of its product without leaving the order.
 * It stands out when no Farm can fill the line's quantity today.
 */
export function StockReceiptAction({
  disabled = false,
  ...dialog
}: Omit<StockReceiptDialogProps, "onClose"> & { disabled?: boolean }) {
  const { locale } = useAdminI18n();
  const [opened, setOpened] = useState(false);
  const { requested, available } = dialog;
  const short =
    requested !== undefined &&
    available !== undefined &&
    ![...available.values()].some((quantity) => quantity >= requested);
  const text = stockLedgerCopy(locale).receiveFor.replace("{name}", dialog.product.name);
  return (
    <>
      <Tooltip label={text}>
        <ActionIcon
          type="button"
          variant={short ? "filled" : "default"}
          aria-label={text}
          disabled={disabled}
          onClick={() => setOpened(true)}
        >
          <IconPlus size={17} aria-hidden />
        </ActionIcon>
      </Tooltip>
      {opened && <StockReceiptDialog {...dialog} onClose={() => setOpened(false)} />}
    </>
  );
}

/**
 * An `inputContainer` that keeps an action beside a field's input, level with it whatever
 * label or message the field shows above or below.
 */
export function inputWithAction(action: ReactNode) {
  if (!action) return undefined;
  return function InputWithAction(input: ReactNode) {
    return (
      <Group gap="xs" wrap="nowrap" align="flex-start">
        <Box flex={1} miw={0}>
          {input}
        </Box>
        {action}
      </Group>
    );
  };
}
