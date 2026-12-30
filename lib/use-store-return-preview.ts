"use client";

import { useDebouncedValue } from "@mantine/hooks";
import { keepPreviousData, skipToken, useQuery } from "@tanstack/react-query";

import type { ClientApiError } from "@/lib/client-error";
import { previewStoreReturn } from "@/lib/store-orders";
import type { StoreReturnLine } from "@/lib/types";

/** What Core would refund for these lines, and which goods may go back into stock. */
export function useStoreReturnPreview(orderId: string, lines: StoreReturnLine[] | null) {
  const linesKey = lines ? JSON.stringify(lines) : null;
  const [debouncedKey] = useDebouncedValue(linesKey, 400);
  const settledKey = debouncedKey === linesKey ? debouncedKey : null;
  const query = useQuery({
    queryKey: ["store-order-return-preview", orderId, settledKey],
    retry: false,
    gcTime: 0,
    // The fields about each product stay in place while the next answer loads.
    placeholderData: keepPreviousData,
    queryFn: settledKey
      ? ({ signal }) =>
          previewStoreReturn(orderId, JSON.parse(settledKey) as StoreReturnLine[], signal)
      : skipToken,
  });
  return {
    /** Core's answer for exactly these lines; amounts come only from here. */
    preview: settledKey && query.isSuccess && !query.isPlaceholderData ? query.data : undefined,
    /** The last answer, for which fields each product shows. */
    latest: query.data,
    error: settledKey && query.isError ? (query.error as ClientApiError) : null,
    retry: () => void query.refetch(),
  };
}
