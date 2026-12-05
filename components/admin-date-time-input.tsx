"use client";

import { Box, Group } from "@mantine/core";
import { TimeInput } from "@mantine/dates";

import { AdminDateInput } from "@/components/admin-date-input";
import type { AdminDateTimeValue } from "@/lib/admin-date-time";

type Props = {
  id: string;
  value: AdminDateTimeValue;
  onValueChange: (value: AdminDateTimeValue) => void;
  pickerLabel: string;
  timeLabel: string;
  /** Earliest and latest selectable day, as `YYYY-MM-DD`. */
  min?: string;
  max?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
};

/**
 * One date and one time for the same instant. It keeps both as draft strings, so the form can
 * validate them together; `adminDateTimeToIso` turns a complete draft into an instant in the
 * time zone the caller names.
 */
export function AdminDateTimeInput({
  id,
  value,
  onValueChange,
  pickerLabel,
  timeLabel,
  min,
  max,
  disabled,
  required,
  invalid,
  describedBy,
}: Props) {
  return (
    <Group gap="xs" align="flex-start" wrap="nowrap">
      <Box flex="1 1 0" miw={0}>
        <AdminDateInput
          id={id}
          required={required}
          disabled={disabled}
          value={value.date}
          pickerLabel={pickerLabel}
          min={min}
          max={max}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          onValueChange={(date) => onValueChange({ ...value, date })}
        />
      </Box>
      <TimeInput
        id={`${id}-time`}
        w="6.5rem"
        aria-label={timeLabel}
        required={required}
        disabled={disabled}
        error={invalid}
        value={value.time}
        aria-describedby={describedBy}
        onChange={(event) => onValueChange({ ...value, time: event.currentTarget.value })}
      />
    </Group>
  );
}
