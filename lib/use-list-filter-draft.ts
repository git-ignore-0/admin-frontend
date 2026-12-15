"use client";

import { useState } from "react";

type FilterValues = Record<string, string | boolean | null | undefined>;

/** Applied values stay with the list; the popover owns only edits awaiting Apply. */
export function useListFilterDraft<T extends FilterValues>(applied: T) {
  const [previous, setPrevious] = useState(applied);
  const [draft, setDraft] = useState(applied);
  const keys = Object.keys(applied);

  // Back/forward navigation or a status tab can change the applied values while open.
  if (keys.some((key) => previous[key] !== applied[key])) {
    setPrevious(applied);
    setDraft(applied);
  }

  return {
    draft,
    setDraft,
    reset: () => setDraft(applied),
    changed: keys.some((key) => draft[key] !== applied[key]),
  };
}
