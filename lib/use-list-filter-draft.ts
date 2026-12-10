"use client";

import { useState, type SetStateAction } from "react";

type FilterValues = Record<string, string | boolean | null | undefined>;

/** Applied values stay with the list; the popover owns only edits awaiting Apply. */
export function useListFilterDraft<T extends FilterValues>(applied: T) {
  const [state, setState] = useState({ applied, draft: applied });
  // Back/forward navigation or a status tab can change the applied values while open.
  if (Object.keys(applied).some((key) => state.applied[key] !== applied[key])) {
    setState({ applied, draft: applied });
  }
  return {
    draft: state.draft,
    setDraft: (update: SetStateAction<T>) =>
      setState((current) => ({
        ...current,
        draft: typeof update === "function" ? update(current.draft) : update,
      })),
    reset: () => setState({ applied, draft: applied }),
    changed: Object.keys(applied).some((key) => state.draft[key] !== applied[key]),
  };
}
