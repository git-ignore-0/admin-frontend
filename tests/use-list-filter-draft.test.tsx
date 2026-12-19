import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import { useListFilterDraft } from "@/lib/use-list-filter-draft";

const applied = { types: ["damaged", "lost"] };

it("treats the same movement types in another order as unchanged", () => {
  const { result } = renderHook(() => useListFilterDraft(applied));
  act(() => result.current.setDraft({ types: ["lost", "damaged"] }));
  expect(result.current.changed).toBe(false);
});

it("sees a different set of types as a change, even with the same length", () => {
  const { result } = renderHook(() => useListFilterDraft(applied));
  act(() => result.current.setDraft({ types: ["damaged", "damaged"] }));
  expect(result.current.changed).toBe(true);
  act(() => result.current.setDraft({ types: ["damaged"] }));
  expect(result.current.changed).toBe(true);
});
