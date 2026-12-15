"use client";
import { ActionIcon, Tooltip } from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import { useRef, useState } from "react";

export type RefreshButtonProps = {
  label: string;
  /** Return the pending request or drive loading while it runs. The caller owns errors. */
  onRefresh: () => void | Promise<void>;
  /** When supplied, controls the spinner independently of the pending callback lock. */
  loading?: boolean;
  disabled?: boolean;
};

export function RefreshButton({
  label,
  onRefresh,
  loading: externalLoading,
  disabled = false,
}: RefreshButtonProps) {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const loading = externalLoading ?? pending;

  async function handleRefresh() {
    if (disabled || loading || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await onRefresh();
    } catch {
      // The consumer owns the request and its error presentation.
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        aria-busy={loading}
        disabled={disabled || loading || pending}
        loading={loading}
        onClick={handleRefresh}
        type="button"
        variant="default"
      >
        <IconRefresh size={17} aria-hidden />
      </ActionIcon>
    </Tooltip>
  );
}
