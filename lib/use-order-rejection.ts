"use client";

import { useCallback, useState } from "react";

import type { ClientApiError } from "@/lib/client-error";
import type { StoreOrderDraft } from "@/lib/store-order-draft";
import type { StoreProduct } from "@/lib/types";

type Draft = StoreOrderDraft<StoreProduct>;

/**
 * What Core refused when the Admin asked for a quote, and the refusal kept after the draft is
 * edited so the fields it concerned stay red until they are edited themselves. A refusal of the
 * creation request itself is owned by `useStoreOrderCreation`; `currentRejection` joins the two.
 * The functions never change identity, so they are safe in dependency lists.
 */
export function useOrderRejection() {
  const [quoteError, report] = useState<unknown>();
  const [kept, setKept] = useState<{ error: ClientApiError; draft: Draft }>();
  /** The Admin edits the draft: the refusal on show leaves, but its fields stay marked. */
  const keep = useCallback((problem: ClientApiError | undefined, draft: Draft) => {
    if (problem) setKept({ error: problem, draft });
    report(undefined);
  }, []);
  /** A new attempt: nothing is refused any more. */
  const clear = useCallback(() => {
    report(undefined);
    setKept(undefined);
  }, []);
  /** The draft starts over: the fields it marked are gone. */
  const forgetKept = useCallback(() => setKept(undefined), []);
  return { quoteError, kept, report, keep, clear, forgetKept };
}

/** The refusal on show: the live one of either request, else the one kept after an edit. */
export function currentRejection(
  creationIssue: unknown,
  rejection: Pick<ReturnType<typeof useOrderRejection>, "quoteError" | "kept">,
  draft: Draft,
) {
  const issue = creationIssue ?? rejection.quoteError;
  const problem: ClientApiError | undefined = issue instanceof Error ? issue : undefined;
  return {
    issue,
    problem,
    issueCode: problem?.message ?? "",
    /** The refusal with the draft it was sent for, so fields edited since are not marked. */
    refused: problem ? { error: problem, draft } : rejection.kept,
  };
}
