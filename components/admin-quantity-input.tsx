"use client";

import { TextInput, type TextInputProps } from "@mantine/core";

import { useNumericInputHandlers } from "@/lib/use-numeric-input-handlers";

const groupedNumber = /^[1-9]\d{0,2}([.,])\d{3}$/u;

type Props = Omit<TextInputProps, "type" | "inputMode" | "value" | "onChange"> & {
  value: string;
  decimalSeparator?: "." | ",";
  isValidValue?: (value: string) => boolean;
  reportRejectedKeys?: boolean;
  onValueChange: (value: string) => void;
  onRejectedEdit?: () => void;
  rejected?: boolean;
};

export function AdminQuantityInput({
  value,
  decimalSeparator,
  isValidValue,
  reportRejectedKeys,
  onValueChange,
  onRejectedEdit,
  rejected,
  ...props
}: Props) {
  const handlers = useNumericInputHandlers({
    display: value,
    reportRejectedKeys,
    invalidCharacter: decimalSeparator ? /[^0-9.,]/u : undefined,
    isValidValue: (candidate) =>
      (!decimalSeparator || /^\d*(?:[.,]\d{0,3})?$/u.test(candidate)) &&
      isValidValue?.(candidate) !== false,
    isValidPaste: (pasted) => {
      if (!decimalSeparator) return true;
      const groupingSeparator = groupedNumber.exec(pasted)?.[1];
      return !groupingSeparator || groupingSeparator === decimalSeparator;
    },
    onValueChange: (candidate) =>
      onValueChange(decimalSeparator ? candidate.replace(/[.,]/u, decimalSeparator) : candidate),
    onRejectedEdit,
    rejected,
  });

  return (
    <TextInput
      {...props}
      {...handlers}
      type="text"
      inputMode={decimalSeparator ? "decimal" : "numeric"}
      value={value}
    />
  );
}
