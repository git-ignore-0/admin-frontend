import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { requirePaginatedList, requireResponseList } from "@/lib/api-response";
import type { ApiEnvelope } from "@/lib/client-api";
import type { PaginationMeta } from "@/lib/types";
import { usePaginatedList } from "@/lib/use-paginated-list";

type Page = ApiEnvelope<string[], PaginationMeta>;
const pageData = (page: number, item: string): Page => ({
  data: [item],
  meta: { page, page_size: 10, total: 25 },
});
const getErrorMessage = (error: unknown) => (error as Error).message;

function pendingTransport() {
  const requests: Array<{
    page: number;
    signal: AbortSignal;
    resolve: (value: Page) => void;
    reject: (error: Error) => void;
  }> = [];
  const fetchPage = vi.fn(
    (page: number, signal: AbortSignal) =>
      new Promise<Page>((resolve, reject) => {
        // Deliberately ignores cancellation so the hook's identity guard is exercised.
        requests.push({ page, signal, resolve, reject });
      }),
  );
  return { requests, fetchPage };
}

afterEach(cleanup);

it("preserves primitive arrays and extended envelopes when no record validator is supplied", () => {
  const payload = {
    data: [null, 0, "item"],
    meta: { page: 1, page_size: 10, total: 3, balance: 0 },
    extra: [],
  };
  expect(requireResponseList(payload.data)).toBe(payload.data);
  expect(requirePaginatedList(payload)).toBe(payload);
});

it("aborts superseded reads and ignores their late data, failures, and loading updates", async () => {
  const { requests, fetchPage } = pendingTransport();
  const { result } = renderHook(() => usePaginatedList({ fetchPage, getErrorMessage }));
  expect(result.current.loading).toBe(true);
  act(() => result.current.setPage(2));
  expect(requests[0].signal.aborted).toBe(true);
  expect(requests[1].page).toBe(2);
  expect(requests[1].signal.aborted).toBe(false);
  act(() => result.current.setPage(3));
  expect(requests[1].signal.aborted).toBe(true);
  expect(result.current.loading).toBe(true);
  await act(async () => requests[2].resolve(pageData(3, "latest")));
  await act(async () => {
    requests[1].reject(new Error("old failure"));
    requests[0].resolve(pageData(1, "old data"));
  });
  expect(result.current).toMatchObject({
    items: ["latest"],
    meta: pageData(3, "").meta,
    error: "",
    loading: false,
  });
  expect(requests[2].signal.aborted).toBe(false);
});

it("cancels on reload and unmount while rejecting a superseded read", async () => {
  const { requests, fetchPage } = pendingTransport();
  const { result, unmount } = renderHook(() => usePaginatedList({ fetchPage, getErrorMessage }));
  act(() => result.current.reload());
  expect(requests[0].signal.aborted).toBe(true);
  expect(requests[1].page).toBe(1);
  await act(async () => requests[1].resolve(pageData(1, "latest")));
  await act(async () => requests[0].resolve(pageData(1, "obsolete")));
  expect(result.current).toMatchObject({
    items: ["latest"],
    meta: pageData(1, "").meta,
    loading: false,
    error: "",
  });
  act(() => result.current.reload());
  unmount();
  expect(requests[2].signal.aborted).toBe(true);
});

it("does not display cancellation and still handles a genuine error from a one-argument callback", async () => {
  const fetchPage = vi
    .fn(async (page: number) => pageData(page, "ready"))
    .mockRejectedValueOnce(new DOMException("aborted", "AbortError"))
    .mockRejectedValueOnce(new Error("failure"));
  const { result } = renderHook(() => usePaginatedList({ fetchPage, getErrorMessage }));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.error).toBe("");
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.error).toBe("failure"));
  expect(result.current.loading).toBe(false);
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.items).toEqual(["ready"]));
  expect(result.current).toMatchObject({ error: "", loading: false, meta: pageData(1, "").meta });
});

it.each(["data", "denial"] as const)(
  "ignores late %s across disable and re-enable of the same query",
  async (completion) => {
    const { requests, fetchPage } = pendingTransport();
    const { result, rerender } = renderHook(
      ({ enabled }) => usePaginatedList({ fetchPage, getErrorMessage, enabled }),
      { initialProps: { enabled: true } },
    );
    await act(async () => requests[0].resolve(pageData(1, "previous")));
    act(result.current.reload);
    rerender({ enabled: false });
    expect(requests[1].signal.aborted).toBe(true);
    expect(result.current).toMatchObject({ items: null, meta: null, error: "", loading: false });
    act(result.current.reload);
    expect(requests).toHaveLength(2);
    rerender({ enabled: true });
    expect(requests).toHaveLength(3);
    await act(async () => requests[2].resolve(pageData(1, "fresh")));
    await act(async () => {
      if (completion === "data") requests[1].resolve(pageData(1, "private"));
      else requests[1].reject(Object.assign(new Error("forbidden"), { status: 403 }));
    });
    expect(result.current).toMatchObject({ items: ["fresh"], error: "", loading: false });
  },
);

it("changes query identity on the same controlled page and delegates page navigation", async () => {
  const { requests, fetchPage } = pendingTransport();
  const onPage = vi.fn();
  const { result, rerender } = renderHook(
    ({ key, page }) =>
      usePaginatedList({
        fetchPage,
        getErrorMessage,
        requestKey: key,
        controlledPage: page,
        onPage,
      }),
    { initialProps: { key: "original", page: 2 } },
  );
  rerender({ key: "filtered", page: 2 });
  expect(requests[0].signal.aborted).toBe(true);
  await act(async () => requests[1].resolve(pageData(2, "filtered result")));
  await act(async () => requests[0].reject(Object.assign(new Error("forbidden"), { status: 403 })));
  expect(result.current).toMatchObject({ items: ["filtered result"], error: "", page: 2 });
  act(() => result.current.setPage(3));
  expect(onPage).toHaveBeenCalledExactlyOnceWith(3);
  expect(requests).toHaveLength(2);
  expect(result.current.page).toBe(2);
  rerender({ key: "filtered", page: 3 });
  expect(requests).toHaveLength(3);
  expect(result.current).toMatchObject({ items: null, meta: null, loading: true });
  await act(async () => requests[2].resolve(pageData(3, "third page")));
  expect(result.current).toMatchObject({ items: ["third page"], page: 3, loading: false });
});

it.each([
  { data: {}, meta: { page: 1, page_size: 20, total: 0 } },
  { data: [] },
  { data: [], meta: { page: 1, page_size: 0, total: 0 } },
  { data: [], meta: { page: 1, page_size: 20, total: -1 } },
])("keeps the last valid page when a reload receives %j", async (invalidPage) => {
  const fetchPage = vi
    .fn<() => Promise<Page>>()
    .mockResolvedValueOnce(pageData(1, "loaded"))
    .mockResolvedValueOnce(invalidPage as Page);
  const { result } = renderHook(() => usePaginatedList({ fetchPage, getErrorMessage }));
  await waitFor(() => expect(result.current.items).toEqual(["loaded"]));
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current).toMatchObject({
    items: ["loaded"],
    meta: { page: 1, page_size: 10, total: 25 },
    error: "invalid_response",
  });
});
