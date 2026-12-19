"use client";

import { useState } from "react";

type FilterValue = string | boolean | null | undefined | readonly string[];
type FilterValues = Record<string, FilterValue>;

function sameValue(a: FilterValue, b: FilterValue) {
  if (Array.isArray(a) && Array.isArray(b)) {
    // The same items in another order are the same filter.
    return (
      new Set(a).size === new Set(b).size &&
      [...a].every((item) => b.includes(item)) &&
      [...b].every((item) => a.includes(item))
    );
  }
  return a === b;
}

/** Applied values stay with the list; the popover owns only edits awaiting Apply. */
export function useListFilterDraft<T extends FilterValues>(applied: T) {
  const [previous, setPrevious] = useState(applied);
  const [draft, setDraft] = useState(applied);
  const keys = Object.keys(applied);

  // Back/forward navigation or a status tab can change the applied values while open.
  if (keys.some((key) => !sameValue(previous[key], applied[key]))) {
    setPrevious(applied);
    setDraft(applied);
  }

  return {
    draft,
    setDraft,
    reset: () => setDraft(applied),
    changed: keys.some((key) => !sameValue(draft[key], applied[key])),
  };
}
