"use client";

import { ActionIcon, Tooltip } from "@mantine/core";
import { IconShare } from "@tabler/icons-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { useToast } from "@/components/toast-provider";
import { isProtectedDataError, requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import { storeOrdersCopy } from "@/lib/store-orders-copy";
import { getStoreOrderShareToken } from "@/lib/store-orders";

export function useStoreOrderShare(publicOrigin: string | null, scopeKey: string) {
  const { locale, t } = useAdminI18n();
  const copy = storeOrdersCopy(locale);
  const toast = useToast();
  const scope = useAdminRecordScope(scopeKey);
  const latestCopy = useRef({ copy, t });
  latestCopy.current = { copy, t };
  const active = useRef(false);
  const [sharingOrderId, setSharingOrderId] = useState<string | null>(null);

  const cancelShare = useCallback(() => {
    scope.retire();
    active.current = false;
    setSharingOrderId(null);
  }, [scope]);

  useLayoutEffect(() => {
    cancelShare();
  }, [cancelShare, scopeKey]);

  async function shareOrder(
    orderId: string,
    onUnavailable: (reason: "access" | "missing", message: string) => void,
    isCurrentLocation = () => true,
  ) {
    if (!scope.capture()() || !isCurrentLocation() || active.current) return;
    if (!publicOrigin) {
      toast(copy.shareOriginUnavailable, "error");
      return;
    }

    const clipboard = navigator.clipboard;
    const canWriteItem =
      typeof ClipboardItem === "function" && typeof clipboard?.write === "function";
    if (!canWriteItem && typeof clipboard?.writeText !== "function") {
      toast(copy.shareClipboardError, "error");
      return;
    }

    const url = new URL("/store/orders/share/vi", publicOrigin);
    const read = scope.beginRead();
    const isCurrent = () => read.current() && isCurrentLocation();
    const assertCurrent = () => {
      if (!isCurrent()) throw new DOMException("Share canceled", "AbortError");
    };
    active.current = true;
    setSharingOrderId(orderId);
    const link = getStoreOrderShareToken(orderId, read.signal, {
      shouldRedirectToLogin: isCurrent,
    }).then(
      (token) => {
        assertCurrent();
        url.hash = `token=${token}`;
        return url.href;
      },
      (caught: unknown) => {
        if (isCurrent()) {
          const feedback = requestErrorMessage(caught, latestCopy.current.t);
          const error = caught as ClientApiError | null;
          cancelShare();
          if (isProtectedDataError(caught)) onUnavailable("access", feedback);
          else if (error?.status === 404 && error.message === "store_order_not_found")
            onUnavailable("missing", feedback);
          toast(feedback, "error");
        }
        throw caught;
      },
    );

    async function writeLink() {
      if (canWriteItem) {
        // Dispatch from the click and release the text only after validating the token.
        const text = link.then((href) => {
          assertCurrent();
          return new Blob([href], { type: "text/plain" });
        });
        // A denied write may leave the deferred data without a consumer.
        void text.catch(() => {});
        await clipboard.write([new ClipboardItem({ "text/plain": text })]);
      } else {
        const href = await link;
        assertCurrent();
        await clipboard.writeText(href);
      }
    }

    try {
      await Promise.all([link, writeLink()]);
      if (isCurrent()) toast(latestCopy.current.copy.shareCopied);
    } catch {
      if (isCurrent()) toast(latestCopy.current.copy.shareClipboardError, "error");
    } finally {
      if (read.current()) cancelShare();
    }
  }

  return { shareOrder, sharingOrderId, cancelShare };
}

export function StoreOrderShareButton({
  loading,
  disabled,
  describedBy,
  variant = "default",
  onClick,
}: {
  loading: boolean;
  disabled?: boolean;
  describedBy?: string;
  variant?: "default" | "subtle";
  onClick: () => void;
}) {
  const { locale } = useAdminI18n();
  const { share } = storeOrdersCopy(locale);
  return (
    <Tooltip label={share}>
      <ActionIcon
        variant={variant}
        type="button"
        aria-label={share}
        aria-describedby={describedBy}
        aria-busy={loading}
        loading={loading}
        disabled={disabled}
        onClick={onClick}
      >
        <IconShare size={17} aria-hidden />
      </ActionIcon>
    </Tooltip>
  );
}
