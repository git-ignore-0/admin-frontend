"use client";

import { Alert, Button, Stack, Text } from "@mantine/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { RecoveryAlert } from "@/components/recovery-alert";
import { useToast } from "@/components/toast-provider";
import { requestErrorMessage } from "@/lib/client-error";
import {
  farmBulkSupplyInput,
  farmBulkSupplyProduct,
  type FarmBulkSupplyDraft,
  type FarmBulkSupplyProduct,
} from "@/lib/farm-bulk-draft";
import {
  farmAccess,
  farmAccessDenied,
  farmNotFound,
  farmSupplyKey,
  isFarmGone,
  retireFarmAccess,
  useFarmAccess,
} from "@/lib/farm-query";
import { getFarmProduct, type FarmBulkIntent } from "@/lib/farms-api";
import type { FarmSupplyInput } from "@/lib/farm-supply-form";
import type { FarmProduct } from "@/lib/types";
import { useFarmBulkWrite } from "@/lib/use-farm-bulk-write";

/**
 * Saving a supply draft for one Farm, as the stock receipt screen and the order line's
 * receipt dialog both do: the write, its toast, and the review of a failed or unknown
 * outcome. `setDraft` is the caller's guarded draft writer.
 */
export function useFarmSupplySubmission({
  farmId,
  draft,
  setDraft,
  onSaved,
}: {
  farmId: string;
  draft: FarmBulkSupplyDraft;
  setDraft: (draft: FarmBulkSupplyDraft) => void;
  onSaved: (intent: FarmBulkIntent) => void;
}) {
  const { locale, t } = useAdminI18n();
  const vi = locale === "vi";
  const client = useQueryClient();
  const currentSession = useIsAdminQueryScopeCurrent();
  const access = useFarmAccess();
  const toast = useToast();
  const [review, setReview] = useState<Record<string, FarmProduct | null> | null>(null);
  const [reviewError, setReviewError] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const reviewRequest = useRef<AbortController | null>(null);
  useEffect(() => () => reviewRequest.current?.abort(), []);
  const usable = currentSession() && !access.error && !isFarmGone(client, farmId);
  const write = useFarmBulkWrite(farmId);
  const { confirmedIntent, acknowledgeSuccess } = write;

  useEffect(() => {
    if (!confirmedIntent || !currentSession() || access.error) return;
    acknowledgeSuccess();
  }, [confirmedIntent, acknowledgeSuccess, currentSession, access.error]);

  function saved(intent: FarmBulkIntent) {
    const count = intent.items.length;
    toast(
      vi
        ? `Đã bổ sung nguồn cung cho ${count} sản phẩm.`
        : `Supply added for ${count} ${count === 1 ? "product" : "products"}.`,
    );
    onSaved(intent);
  }

  async function inspectConflict() {
    const failure = write.failure;
    if (failure?.kind !== "conflict" || reviewRequest.current || !usable) return;
    const revision = farmAccess(client).revision;
    const controller = new AbortController();
    reviewRequest.current = controller;
    setReviewing(true);
    setReview(null);
    setReviewError("");
    const current = () =>
      !controller.signal.aborted &&
      currentSession() &&
      farmAccess(client).revision === revision &&
      !farmAccess(client).error;
    const targets = Object.keys(failure.itemCodes);
    const ids = targets.length ? targets : failure.intent.items.map(({ product_id }) => product_id);
    try {
      const entries = await Promise.all(
        ids.map(async (id) => {
          try {
            const source = await getFarmProduct(farmId, id, controller.signal);
            return [
              id,
              source.supply_status === "supplying" && source.product_status === "active"
                ? source
                : null,
            ] as const;
          } catch (cause) {
            if (farmNotFound(cause)) return [id, null] as const;
            throw cause;
          }
        }),
      );
      if (current()) setReview(Object.fromEntries(entries));
    } catch (cause) {
      if (current() && farmAccessDenied(cause)) retireFarmAccess(client, cause);
      else if (current()) setReviewError(requestErrorMessage(cause, t));
    } finally {
      reviewRequest.current = null;
      if (current()) setReviewing(false);
    }
  }

  function applyReview() {
    if (!review || reviewRequest.current || reviewing) return;
    const items = { ...draft.items };
    for (const [id, source] of Object.entries(review)) {
      if (!source && items[id]) return;
      if (source && items[id]) items[id] = { ...items[id], product: farmBulkSupplyProduct(source) };
    }
    setDraft({ ...draft, items });
    setReview(null);
    write.resetFailure();
    // A screen that reads the source itself must read what was reviewed, not its old copy.
    const reviewed = new Set(Object.keys(review).map((id) => id.toLowerCase()));
    const scope = farmSupplyKey(farmId);
    void client.invalidateQueries({
      queryKey: scope,
      predicate: ({ queryKey }) =>
        queryKey[scope.length] === "source" &&
        reviewed.has(String(queryKey[scope.length + 1]).toLowerCase()),
    });
  }

  const failure = write.failure;
  const itemErrors: Record<string, string> = {};
  for (const [id, message] of Object.entries(failure?.itemErrors ?? {})) {
    if (message) itemErrors[id] = message;
  }
  for (const [id, code] of Object.entries(failure?.itemCodes ?? {})) {
    if (
      code === "farm_product_removed" ||
      code === "product_not_selling" ||
      code === "farm_product_changed"
    ) {
      itemErrors[id] = vi
        ? "Nguồn cung không còn đủ điều kiện."
        : "This supply source is no longer eligible.";
    } else {
      itemErrors[id] = vi
        ? "Nguồn cung đã thay đổi. Hãy kiểm tra lại."
        : "Supply has changed. Review the latest source.";
    }
  }
  const recovery: ReactNode =
    failure?.kind === "unknown" ? (
      <Stack gap="xs">
        <RecoveryAlert
          message={
            failure.receiptNotFound
              ? vi
                ? "Chưa tìm thấy biên nhận. Giao dịch vẫn có thể đã được lưu."
                : "No receipt was found yet. The submission may still have been saved."
              : vi
                ? "Chưa xác định kết quả. Nguồn cung có thể đã được lưu."
                : "The outcome is unknown. Supply may have been saved."
          }
          retryLabel={vi ? "Kiểm tra biên nhận" : "Check receipt"}
          onRetry={() => write.recover(saved)}
          loading={write.checking}
        />
        <Button
          type="button"
          variant="default"
          disabled={write.checking || write.pending || write.blocked}
          onClick={() => write.retry(saved)}
        >
          {vi ? "Gửi lại giao dịch này" : "Resubmit this intent"}
        </Button>
      </Stack>
    ) : failure?.kind === "idempotency_conflict" ? (
      <RecoveryAlert
        message={
          vi
            ? "Mã giao dịch đã gắn với nội dung khác. Kiểm tra nguồn cung trước khi bắt đầu giao dịch mới."
            : "This key belongs to a different intent. Check the supply before starting a new submission."
        }
        retryLabel={vi ? "Đã kiểm tra, tiếp tục chỉnh sửa" : "Reviewed, return to editing"}
        onRetry={write.resetFailure}
      />
    ) : failure?.kind === "conflict" ? (
      <Stack gap="xs">
        <RecoveryAlert
          message={
            vi
              ? "Nguồn cung đã thay đổi. Đọc lại và kiểm tra đơn vị bán trước khi lưu."
              : "Supply has changed. Read the latest source and review its sale unit before saving."
          }
          retryLabel={vi ? "Đọc lại nguồn cung" : "Read latest supply"}
          onRetry={() => {
            void inspectConflict();
          }}
          loading={reviewing}
        />
        {reviewError && (
          <Text c="danger" size="sm" role="alert">
            {reviewError}
          </Text>
        )}
        {review && (
          <Stack gap="xs">
            {Object.entries(review).map(([id, latest]) => {
              const previous = draft.items[id]?.product;
              const name = previous ? (vi ? previous.name_vi : previous.name_en) : id;
              return (
                <Text key={id} size="sm">
                  {name} ·{" "}
                  {latest
                    ? `${latest.unit_size} ${vi ? latest.unit_label_vi : latest.unit_label_en}`
                    : vi
                      ? "Không còn đủ điều kiện. Hãy bỏ sản phẩm này."
                      : "No longer eligible. Remove this product."}
                </Text>
              );
            })}
            <Button
              type="button"
              variant="default"
              disabled={Object.entries(review).some(
                ([id, source]) => !source && Boolean(draft.items[id]),
              )}
              onClick={applyReview}
            >
              {vi ? "Dùng thông tin đã kiểm tra" : "Use reviewed supply"}
            </Button>
          </Stack>
        )}
      </Stack>
    ) : failure ? (
      <Alert color="danger" role="alert">
        {requestErrorMessage(failure.cause, t)}
      </Alert>
    ) : null;

  return {
    write,
    reviewing,
    /** Fields stay as they are while a write or a review is under way. */
    locked: write.locked || reviewing,
    /** A save cannot start, whatever the draft holds. */
    submitBlocked: write.blocked || failure?.kind === "conflict",
    errors: (failure && { ...failure.fieldErrors, items: itemErrors }) || undefined,
    recovery,
    submit(input: FarmSupplyInput<FarmBulkSupplyProduct>) {
      if (write.locked || write.blocked || failure?.kind === "conflict") return;
      write.submit(farmBulkSupplyInput(input), saved);
    },
  };
}
