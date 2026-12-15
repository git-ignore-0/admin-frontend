"use client";

import { Button, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { SourceBlocker } from "@/components/farm-source-blocker";
import { RecoveryAlert } from "@/components/recovery-alert";
import type { FarmBatchFilter } from "@/lib/farm-supply-query";
import { farmsCopy } from "@/lib/farms-copy";
import type { CommerceSaleMode } from "@/lib/commerce-quantity";
import { type FarmSourceWrite, settledFarmSupplyReview } from "@/lib/use-farm-source-write";

type Props = {
  write: FarmSourceWrite;
  saleMode?: CommerceSaleMode;
  /** Batch page reread when the admin checks the latest Farm state. */
  filter: FarmBatchFilter;
  onClose: () => void;
  children?: ReactNode;
};

/** Reconciles a Farm supply write whose outcome Core did not confirm. */
export function FarmSupplyWriteFeedback({ write, saleMode, filter, onClose, children }: Props) {
  const { locale } = useAdminI18n();
  const c = farmsCopy(locale);
  if (!write.failure || write.failure.type === "rejected") return null;
  const comparable = settledFarmSupplyReview(write.review);
  return (
    <Stack gap="sm" align="flex-start">
      {write.failure.blocker && (
        <SourceBlocker blocker={write.failure.blocker} saleMode={saleMode} />
      )}
      {!comparable && !write.checking && (
        <RecoveryAlert
          message={
            write.resendsOnCheck
              ? c.writeOffUnconfirmed
              : write.failure.type === "uncertain"
                ? c.supplyWriteUnconfirmed
                : c.supplyWriteConflict
          }
          retryLabel={write.resendsOnCheck ? c.resendWriteOff : c.checkLatestFarm}
          onRetry={() => write.recover(filter)}
        />
      )}
      {write.checking && (
        <Text size="sm" role="status">
          {c.loadingSource}
        </Text>
      )}
      {write.review && (
        <Text size="sm" role="status">
          {write.review === "matches"
            ? c.observedExpected
            : write.review === "changed"
              ? c.reviewCurrent
              : write.review === "not_applied"
                ? c.notApplied
                : c.stillUnconfirmed}
        </Text>
      )}
      {comparable && (
        <Button variant="default" onClick={onClose}>
          {c.closeAndReview}
        </Button>
      )}
      {!comparable && !write.checking && children}
    </Stack>
  );
}
