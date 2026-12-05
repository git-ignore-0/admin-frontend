"use client";

import { Input, Paper, Stack, Title } from "@mantine/core";
import { useId } from "react";

import { AdminDateInput } from "@/components/admin-date-input";
import { AdminDateTimeInput } from "@/components/admin-date-time-input";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { FormField, FormSelect, FormTextarea } from "@/components/nfv-controls";
import {
  storeOrderInitialStatuses,
  type StoreOrderInitialStatus,
} from "@/lib/admin-store-order-api";
import { storeOrderStatusLabel } from "@/components/store-order-create-review";
import { storeOrderCreateCopy } from "@/lib/store-order-create-copy";
import { MAX_ADMIN_NOTE_LENGTH, type StoreOrderDraft } from "@/lib/store-order-draft";
import { storeOrdersCopy } from "@/lib/store-orders-copy";

import styles from "./store-order-create.module.css";

type OrderFieldChange = Partial<
  Pick<StoreOrderDraft, "placedAt" | "deliveryDate" | "deliveredAt" | "paymentMethod" | "adminNote">
>;

/** The "Order" block: starting status, dates, payment method for a delivered order, and the note. */
export function StoreOrderCreateOrderFields({
  draft,
  disabled,
  today,
  deliveryMinimum,
  cutoffNote,
  errors,
  onStatusChange,
  onChange,
}: {
  draft: Pick<
    StoreOrderDraft,
    "status" | "placedAt" | "deliveryDate" | "deliveredAt" | "paymentMethod" | "adminNote"
  >;
  disabled: boolean;
  /** Latest selectable day (`YYYY-MM-DD`) for the order and delivery times. */
  today: string;
  /** Earliest delivery day of a waiting order (`YYYY-MM-DD`). */
  deliveryMinimum: string;
  cutoffNote: boolean;
  errors: {
    status?: string;
    placedAt?: string;
    deliveredAt?: string;
    deliveryDate?: string;
    note?: string;
  };
  onStatusChange: (status: StoreOrderInitialStatus) => void;
  onChange: (change: OrderFieldChange) => void;
}) {
  const { locale } = useAdminI18n();
  const c = storeOrdersCopy(locale);
  const copy = storeOrderCreateCopy(locale);
  const typeHeading = useId();
  const dateId = useId();
  const placedId = useId();
  const deliveredId = useId();
  const noteId = useId();
  return (
    <Paper component="section" aria-labelledby={typeHeading} p="md">
      <Stack gap="sm">
        <Title id={typeHeading} order={2} size="md" fw={600}>
          {copy.order}
        </Title>
        <div className={styles.orderFields}>
          <FormSelect
            className={styles.selectField}
            label={copy.startingStatus}
            required
            allowDeselect={false}
            disabled={disabled}
            error={errors.status}
            data={storeOrderInitialStatuses.map((value) => ({
              value,
              label: storeOrderStatusLabel(value, copy),
            }))}
            value={draft.status}
            onChange={(value) => {
              const status = storeOrderInitialStatuses.find((item) => item === value);
              if (status) onStatusChange(status);
            }}
          />
          {draft.status === "delivered" && (
            <FormSelect
              className={styles.selectField}
              label={copy.paymentMethod}
              required
              allowDeselect={false}
              disabled={disabled}
              data={[
                { value: "bank_transfer", label: copy.methodBankTransfer },
                { value: "cash", label: copy.methodCash },
              ]}
              value={draft.paymentMethod}
              onChange={(value) => {
                if (value === "bank_transfer" || value === "cash")
                  onChange({ paymentMethod: value });
              }}
            />
          )}
        </div>
        <div className={styles.orderFields}>
          <Input.Wrapper id={placedId} label={copy.placedAt} required error={errors.placedAt}>
            <AdminDateTimeInput
              id={placedId}
              required
              disabled={disabled}
              value={draft.placedAt}
              pickerLabel={copy.placedAtPicker}
              timeLabel={copy.placedAtTime}
              max={today}
              invalid={Boolean(errors.placedAt)}
              describedBy={errors.placedAt ? `${placedId}-error` : undefined}
              onValueChange={(placedAt) => onChange({ placedAt })}
            />
          </Input.Wrapper>
          {draft.status === "delivered" ? (
            <Input.Wrapper
              id={deliveredId}
              label={copy.deliveredAt}
              required
              error={errors.deliveredAt}
            >
              <AdminDateTimeInput
                id={deliveredId}
                required
                disabled={disabled}
                value={draft.deliveredAt}
                pickerLabel={copy.deliveredAtPicker}
                timeLabel={copy.deliveredAtTime}
                max={today}
                invalid={Boolean(errors.deliveredAt)}
                describedBy={errors.deliveredAt ? `${deliveredId}-error` : undefined}
                onValueChange={(deliveredAt) => onChange({ deliveredAt })}
              />
            </Input.Wrapper>
          ) : (
            <Input.Wrapper
              id={dateId}
              label={c.deliveryDate}
              required
              error={errors.deliveryDate}
              description={cutoffNote ? copy.dateCutoffNote : undefined}
            >
              <AdminDateInput
                id={dateId}
                required
                disabled={disabled}
                value={draft.deliveryDate}
                pickerLabel={copy.datePicker}
                min={deliveryMinimum}
                aria-invalid={Boolean(errors.deliveryDate)}
                aria-describedby={errors.deliveryDate ? `${dateId}-error` : undefined}
                onValueChange={(deliveryDate) => onChange({ deliveryDate })}
              />
            </Input.Wrapper>
          )}
        </div>
        <FormField label={copy.adminNote} error={errors.note}>
          <FormTextarea
            id={noteId}
            rows={3}
            maxLength={MAX_ADMIN_NOTE_LENGTH}
            disabled={disabled}
            value={draft.adminNote}
            onChange={(event) => {
              const adminNote = event.currentTarget.value;
              onChange({ adminNote });
            }}
          />
        </FormField>
      </Stack>
    </Paper>
  );
}
