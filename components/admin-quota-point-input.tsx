"use client";

import { Button, Group, Stack } from "@mantine/core";

import { AdminQuantityInput } from "@/components/admin-quantity-input";
import { FRACTIONAL_QUOTA_POINTS, parsePositiveInteger } from "@/lib/numeric-input";

type Props = {
  label: string;
  name: string;
  value: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  onValueChange: (value: string) => void;
};

export function AdminQuotaPointInput({
  label,
  name,
  value,
  required,
  disabled,
  readOnly,
  onValueChange,
}: Props) {
  const currentPoints = Number(value);
  const isFractionalPreset = FRACTIONAL_QUOTA_POINTS.includes(currentPoints);

  function selectFractionalValue(input: HTMLInputElement) {
    if (!readOnly && isFractionalPreset) input.select();
  }

  return (
    <Stack gap="xs">
      <AdminQuantityInput
        label={label}
        name={name}
        value={value}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        onFocus={(event) => selectFractionalValue(event.currentTarget)}
        onClick={(event) => selectFractionalValue(event.currentTarget)}
        isValidValue={(next) => next[0] !== "0" && parsePositiveInteger(next).value !== undefined}
        onValueChange={onValueChange}
      />
      {!readOnly && (
        <Group gap="xs">
          {FRACTIONAL_QUOTA_POINTS.map((point) => {
            const preset = String(point);
            const selected = currentPoints === point;
            return (
              <Button
                key={preset}
                type="button"
                size="compact-sm"
                variant={selected ? "light" : "default"}
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => onValueChange(preset)}
              >
                {preset}
              </Button>
            );
          })}
        </Group>
      )}
    </Stack>
  );
}
