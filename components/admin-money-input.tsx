"use client";

import { Text, TextInput, type TextInputProps } from "@mantine/core";
import { useState } from "react";

import { useNumericInputHandlers } from "@/lib/use-numeric-input-handlers";

const moneyFormat = new Intl.NumberFormat("vi-VN");
const groupedVnd = /^[1-9]\d{0,2}([.,])\d{3}(?:\1\d{3})*$/u;

function normalizeMoneyPaste(value: string) {
  return groupedVnd.test(value) ? value.replace(/[.,]/gu, "") : value;
}

type Props = Omit<TextInputProps, "value" | "onChange" | "type" | "inputMode"> & {
  value: string;
  perKilogram?: boolean;
  isValidValue?: (value: string) => boolean;
  onValueChange: (value: string) => void;
  onRejectedEdit?: () => void;
  rejected?: boolean;
};

export function AdminMoneyInput({
  value,
  perKilogram,
  isValidValue,
  onValueChange,
  onRejectedEdit,
  rejected,
  maxLength,
  onFocus,
  onBlur,
  ...props
}: Props) {
  const [focused, setFocused] = useState(false);
  const display = !focused && /^\d+$/u.test(value) ? moneyFormat.format(BigInt(value)) : value;
  const handlers = useNumericInputHandlers({
    display,
    isValidValue: (candidate) =>
      (maxLength === undefined || candidate.length <= maxLength) &&
      isValidValue?.(candidate) !== false,
    normalizePaste: normalizeMoneyPaste,
    reportRejectedKeys: true,
    onValueChange,
    onRejectedEdit,
    rejected,
  });

  return (
    <TextInput
      {...props}
      {...handlers}
      type="text"
      inputMode="numeric"
      maxLength={maxLength}
      value={display}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      rightSectionWidth={perKilogram ? "4.5rem" : "2.5rem"}
      rightSectionPointerEvents="none"
      // Right-align the unit so "₫" and "₫/kg" end at the same edge in every price field.
      styles={{
        section: { justifyContent: "flex-end", paddingInlineEnd: "var(--mantine-spacing-sm)" },
      }}
      rightSection={
        <Text component="span" size="sm" c="dimmed" aria-hidden>
          {perKilogram ? "₫/kg" : "₫"}
        </Text>
      }
    />
  );
}
