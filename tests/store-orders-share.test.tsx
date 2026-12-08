import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode, type Ref } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import StoreOrderPage from "@/app/(admin)/store-orders/[id]/page";
import { AdminI18nProvider, useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { StoreOrderDetail } from "@/components/store-order-detail";
import { useToast } from "@/components/toast-provider";
import { api } from "@/lib/client-api";
import { adminDeliveredStoreOrderFixture, storeOrderFixture } from "@/tests/store-orders-fixture";
import type { StoreOrder } from "@/lib/types";

vi.mock("@/lib/client-api", async () => {
  const { createStoreOrderApiMock } = await import("@/tests/store-orders-fixture");
  return createStoreOrderApiMock();
});
vi.mock("@/components/toast-provider", () => ({ useToast: vi.fn() }));
vi.mock("@/lib/use-administrative-unit-names", () => ({
  useAdministrativeUnitNames: () => ({ provinceName: null, wardName: null }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/store-orders",
}));

const publicOrigin = "https://store.example.test/";
const token = "a2".repeat(32);
const shareUrl = `https://store.example.test/store/orders/share/vi#token=${token}`;
const order = storeOrderFixture({ expires_at: null });
const other = storeOrderFixture({
  id: "14111111-1111-4111-8111-111111111111",
  reference_code: "NFV-STORE-002",
  expires_at: null,
});
const csa = storeOrderFixture({
  expires_at: null,
  csa: {
    round: {
      id: other.id,
      name: "CSA",
      status: "closed",
      sequence: 1,
      opens_at: order.server_time,
      closes_at: order.server_time,
      delivery_date: "2026-11-02",
      server_time: order.server_time,
    },
    selection: {
      id: "25111111-1111-4111-8111-111111111111",
      round_id: other.id,
      order_id: order.id,
      membership_id: "36111111-1111-4111-8111-111111111111",
      state: "locked",
      revision: 1,
      reopen_until: null,
      server_time: order.server_time,
      lines: [],
    },
  },
});
const toast = vi.fn();
const writeText = vi.fn<(text: string) => Promise<void>>();
const clipboardProperty = Object.getOwnPropertyDescriptor(navigator, "clipboard");

function clipboard(value: object | undefined) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function shareCalls() {
  return vi.mocked(api).mock.calls.filter(([path]) => path.endsWith("/share"));
}

function LocaleToggle() {
  const { setLocale } = useAdminI18n();
  return <button onClick={() => setLocale("vi")}>Tiếng Việt</button>;
}

function Detail({
  shown = order,
  origin = publicOrigin,
  scope,
  session = "initial",
}: {
  shown?: StoreOrder;
  origin?: string | null;
  scope?: Ref<() => void>;
  session?: string;
}) {
  return (
    <AdminI18nProvider initialLocale="en">
      <LocaleToggle />
      <AdminQueryProvider key={session} ref={scope}>
        <StoreOrderDetail orderId={shown.id} publicOrigin={origin} />
      </AdminQueryProvider>
    </AdminI18nProvider>
  );
}

beforeEach(() => {
  vi.mocked(api)
    .mockReset()
    .mockImplementation(async (path) => {
      if (path === `admin/store-orders/${order.id}`) return order;
      if (path === `admin/store-orders/${other.id}`) return other;
      if (path.endsWith("/share")) return { share_token: token };
      throw new Error("Unexpected request");
    });
  toast.mockReset();
  vi.mocked(useToast).mockReturnValue(toast);
  writeText.mockReset().mockResolvedValue(undefined);
  clipboard({ writeText });
  vi.stubGlobal("ClipboardItem", undefined);
});

afterEach(() => {
  cleanup();
  if (clipboardProperty) Object.defineProperty(navigator, "clipboard", clipboardProperty);
  else Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  storeOrderFixture({ status: "pending_delivery", expires_at: null }),
  storeOrderFixture({ status: "delivered", expires_at: null }),
  storeOrderFixture({
    status: "completed",
    payment_status: "received",
    payment_method: "cash",
    payment_received_at: "2026-10-31T10:00:00Z",
    expires_at: null,
  }),
  storeOrderFixture({ status: "cancelled", expires_at: null }),
  adminDeliveredStoreOrderFixture(),
  csa,
])("shows one utility action for valid order fixture %#", async (shown) => {
  vi.mocked(api).mockResolvedValueOnce(shown);
  render(<Detail shown={shown} />);
  expect(await screen.findByRole("button", { name: "Share" })).toBeEnabled();
  expect(screen.getAllByRole("button", { name: "Share" })).toHaveLength(1);
  expect(shareCalls()).toHaveLength(0);
});

it("shares once per click sequence and toasts only after clipboard completion", async () => {
  const request = deferred<{ share_token: string }>();
  const written = deferred<void>();
  writeText.mockReturnValueOnce(written.promise);
  render(
    <StrictMode>
      <Detail />
    </StrictMode>,
  );
  const button = await screen.findByRole("button", { name: "Share" });
  expect(button).not.toHaveTextContent("Share");
  expect(shareCalls()).toHaveLength(0);
  const originalReads = vi.mocked(api).mock.calls.length;
  vi.mocked(api).mockReturnValueOnce(request.promise);
  act(() => {
    fireEvent.click(button);
    fireEvent.click(button);
  });
  expect(button).toHaveAttribute("aria-busy", "true");
  expect(shareCalls()).toHaveLength(1);
  expect(writeText).not.toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();

  await act(async () => request.resolve({ share_token: token }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith(shareUrl);
  expect(toast).not.toHaveBeenCalled();
  await act(async () => written.resolve(undefined));
  expect(toast).toHaveBeenCalledExactlyOnceWith("Order link copied");
  expect(button).toBeEnabled();
  expect(vi.mocked(api).mock.calls.length).toBe(originalReads + 1);
  expect(JSON.stringify(window.localStorage)).not.toContain(token);
  expect(JSON.stringify(window.sessionStorage)).not.toContain(token);
});

it("keeps a business action draft independent of Share completion", async () => {
  const request = deferred<{ share_token: string }>();
  render(<Detail />);
  const button = await screen.findByRole("button", { name: "Share" });
  vi.mocked(api).mockReturnValueOnce(request.promise);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
  const dialog = screen.getByRole("dialog");
  const reason = within(dialog).getByRole("textbox", { name: "Cancellation reason" });
  fireEvent.change(reason, { target: { value: "Customer called" } });
  await act(async () => request.resolve({ share_token: token }));
  expect(reason).toHaveValue("Customer called");
  expect(dialog).toBeInTheDocument();
  expect(toast).toHaveBeenCalledExactlyOnceWith("Order link copied");
});

it("keeps the Vietnamese URL on locale change and uses the current language for the toast", async () => {
  const request = deferred<{ share_token: string }>();
  render(<Detail />);
  const button = await screen.findByRole("button", { name: "Share" });
  vi.mocked(api).mockReturnValueOnce(request.promise);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("button", { name: "Tiếng Việt" }));
  expect(screen.getByRole("button", { name: "Chia sẻ" })).toBeInTheDocument();
  await act(async () => request.resolve({ share_token: token }));
  expect(shareCalls()).toHaveLength(1);
  expect(writeText).toHaveBeenCalledExactlyOnceWith(shareUrl);
  expect(toast).toHaveBeenCalledExactlyOnceWith("Đã sao chép liên kết đơn hàng");
});

it("keeps detail usable when runtime configuration is missing", async () => {
  vi.stubEnv("PUBLIC_FE_ORIGIN", undefined);
  const page = await StoreOrderPage({
    params: Promise.resolve({ id: order.id }),
    searchParams: Promise.resolve({}),
  });
  render(
    <AdminI18nProvider initialLocale="en">
      <AdminQueryProvider>{page}</AdminQueryProvider>
    </AdminI18nProvider>,
  );
  expect(await screen.findByText(order.reference_code)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Share" }));
  expect(toast).toHaveBeenCalledWith(
    "The public storefront origin is not configured correctly.",
    "error",
  );
  expect(shareCalls()).toHaveLength(0);
  expect(writeText).not.toHaveBeenCalled();
});

it.each(["network", "malformed", "clipboard"] as const)(
  "shows a %s failure and allows manual retry",
  async (failure) => {
    render(<Detail />);
    const button = await screen.findByRole("button", { name: "Share" });
    if (failure === "network") vi.mocked(api).mockRejectedValueOnce(new Error("network_error"));
    if (failure === "malformed") vi.mocked(api).mockResolvedValueOnce({ share_token: "invalid" });
    if (failure === "clipboard") {
      writeText.mockRejectedValueOnce(new DOMException("denied", "NotAllowedError"));
    }
    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), "error"));
    expect(toast).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: order.reference_code })).toBeVisible();
    expect(button).toBeEnabled();
    expect(writeText).toHaveBeenCalledTimes(failure === "clipboard" ? 1 : 0);

    fireEvent.click(button);
    await waitFor(() => expect(toast).toHaveBeenLastCalledWith("Order link copied"));
    expect(shareCalls()).toHaveLength(2);
  },
);

it("reports unavailable clipboard without creating a token request", async () => {
  clipboard(undefined);
  render(<Detail />);
  fireEvent.click(await screen.findByRole("button", { name: "Share" }));
  expect(toast).toHaveBeenCalledWith("Couldn't copy the order link. Try again.", "error");
  expect(shareCalls()).toHaveLength(0);
});

it.each(["order", "unmount", "session", "access"] as const)(
  "discards a late token after the %s becomes obsolete",
  async (reason) => {
    const request = deferred<{ share_token: string }>();
    const scope = { current: null as (() => void) | null };
    const view = render(<Detail scope={scope} />);
    const button = await screen.findByRole("button", { name: "Share" });
    vi.mocked(api).mockReturnValueOnce(request.promise);
    fireEvent.click(button);
    const [, init, options] = shareCalls()[0];

    if (reason === "order") view.rerender(<Detail shown={other} scope={scope} />);
    if (reason === "unmount") view.unmount();
    if (reason === "session") act(() => scope.current?.());
    if (reason === "access") {
      vi.mocked(api).mockRejectedValueOnce(Object.assign(new Error("forbidden"), { status: 403 }));
      fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
      await waitFor(() => expect(screen.queryByRole("button", { name: "Share" })).toBeNull());
    }

    expect(options?.shouldRedirectToLogin?.()).toBe(false);
    if (reason !== "session") expect(init?.signal?.aborted).toBe(true);
    await act(async () => request.resolve({ share_token: token }));
    expect(writeText).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  },
);

it.each(["resolve", "reject"] as const)(
  "ignores clipboard %s from the previous order while the new Share is pending",
  async (outcome) => {
    const previousWrite = deferred<void>();
    const nextRequest = deferred<{ share_token: string }>();
    writeText.mockReturnValueOnce(previousWrite.promise);
    const view = render(<Detail />);
    fireEvent.click(await screen.findByRole("button", { name: "Share" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());

    view.rerender(<Detail shown={other} />);
    const nextButton = await screen.findByRole("button", { name: "Share" });
    vi.mocked(api).mockReturnValueOnce(nextRequest.promise);
    fireEvent.click(nextButton);
    await act(async () => {
      if (outcome === "reject") previousWrite.reject(new Error("clipboard_denied"));
      else previousWrite.resolve(undefined);
    });
    expect(toast).not.toHaveBeenCalled();
    expect(nextButton).toHaveAttribute("aria-busy", "true");
    await act(async () => nextRequest.resolve({ share_token: token }));
    expect(toast).toHaveBeenCalledExactlyOnceWith("Order link copied");
  },
);

class TestClipboardItem {
  constructor(readonly data: Record<string, Promise<Blob>>) {}
}

it.each([
  { code: "forbidden", status: 403, useItem: false },
  { code: "forbidden", status: 403, useItem: true },
  { code: "store_order_not_found", status: 404, useItem: false },
])(
  "retires the order after Share returns $code (ClipboardItem=$useItem)",
  async ({ code, status, useItem }) => {
    const consume = vi.fn();
    if (useItem) {
      vi.stubGlobal("ClipboardItem", TestClipboardItem);
      clipboard({
        write: async ([item]: TestClipboardItem[]) => consume(await item.data["text/plain"]),
        writeText,
      });
    }
    render(<Detail />);
    const button = await screen.findByRole("button", { name: "Share" });
    vi.mocked(api).mockRejectedValueOnce(Object.assign(new Error(code), { status }));
    fireEvent.click(button);

    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByText(order.shipping_address.recipient_name)).not.toBeInTheDocument();
    expect(screen.queryByText(order.reference_code)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    expect(consume).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.any(String), "error");
    expect(api).toHaveBeenCalledTimes(2);
  },
);

it.each([
  ["request_failed", 404],
  ["backend_route_not_allowed", 404],
  ["csrf_rejected", 403],
])("keeps the order when only the Share request fails with %s", async (code, status) => {
  render(<Detail />);
  const button = await screen.findByRole("button", { name: "Share" });
  vi.mocked(api).mockRejectedValueOnce(Object.assign(new Error(code), { status }));
  fireEvent.click(button);

  await waitFor(() => expect(toast).toHaveBeenCalledExactlyOnceWith(expect.any(String), "error"));
  expect(screen.getByText(order.shipping_address.recipient_name)).toBeVisible();
  expect(button).toBeEnabled();
  expect(writeText).not.toHaveBeenCalled();
  expect(api).toHaveBeenCalledTimes(2);

  fireEvent.click(button);
  await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(shareUrl));
  expect(toast).toHaveBeenLastCalledWith("Order link copied");
});

it("discards a GET already in flight when Share retires the order", async () => {
  const share = deferred<unknown>();
  const stale = deferred<StoreOrder>();
  const fresh = deferred<StoreOrder>();
  render(<Detail />);
  const button = await screen.findByRole("button", { name: "Share" });
  vi.mocked(api).mockReturnValueOnce(share.promise).mockReturnValueOnce(stale.promise);
  fireEvent.click(button);
  fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
  const staleSignal = vi.mocked(api).mock.lastCall?.[1]?.signal;
  expect(staleSignal?.aborted).toBe(false);

  await act(async () => share.reject(Object.assign(new Error("forbidden"), { status: 403 })));
  expect(screen.getByRole("alert")).toBeVisible();
  expect(staleSignal?.aborted).toBe(true);
  vi.mocked(api).mockReturnValueOnce(fresh.promise);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(vi.mocked(api).mock.lastCall?.[0]).toBe(`admin/store-orders/${order.id}`);
  expect(api).toHaveBeenCalledTimes(4);

  await act(async () => stale.resolve(order));
  expect(screen.queryByText(order.shipping_address.recipient_name)).not.toBeInTheDocument();
  await act(async () => fresh.resolve({ ...order, reference_code: "FRESH-ORDER" }));
  expect(screen.getByRole("heading", { name: "FRESH-ORDER" })).toBeVisible();
  expect(writeText).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledExactlyOnceWith(expect.any(String), "error");
});

it.each(["confirmed", "unknown"] as const)(
  "keeps a pending business intent retired after its late %s result",
  async (outcome) => {
    const share = deferred<unknown>();
    const mutation = deferred<StoreOrder>();
    render(<Detail />);
    const button = await screen.findByRole("button", { name: "Share" });
    vi.mocked(api).mockReturnValueOnce(share.promise).mockReturnValueOnce(mutation.promise);
    fireEvent.click(button);
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Cancellation reason" }), {
      target: { value: "Customer called" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel order" }));
    expect(vi.mocked(api).mock.lastCall?.[0]).toBe(`admin/store-orders/${order.id}/cancel`);

    await act(async () => share.reject(Object.assign(new Error("forbidden"), { status: 403 })));
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await act(async () => {
      if (outcome === "confirmed") {
        mutation.resolve({ ...order, status: "cancelled", cancelled_at: order.server_time });
      } else {
        mutation.reject(new Error("network_error"));
      }
    });
    expect(screen.queryByText(order.shipping_address.recipient_name)).not.toBeInTheDocument();
    expect(toast).toHaveBeenCalledExactlyOnceWith(expect.any(String), "error");
    expect(writeText).not.toHaveBeenCalled();

    const retry = screen.getByRole("button", { name: "Try again" });
    expect(api).toHaveBeenCalledTimes(3);
    fireEvent.click(retry);
    expect(await screen.findByText(order.shipping_address.recipient_name)).toBeVisible();
    expect(screen.getByRole("button", { name: "Cancel order" })).toBeDisabled();
    expect(vi.mocked(api).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(2);
  },
);

it.each(["order", "session"] as const)(
  "ignores Share authorization errors from the previous %s",
  async (scope) => {
    const obsolete = deferred<unknown>();
    const view = render(<Detail />);
    const button = await screen.findByRole("button", { name: "Share" });
    vi.mocked(api).mockReturnValueOnce(obsolete.promise);
    fireEvent.click(button);
    const next = scope === "order" ? other : order;
    view.rerender(<Detail shown={next} session={scope === "session" ? "next" : "initial"} />);
    await screen.findByRole("heading", { name: next.reference_code });

    await act(async () => obsolete.reject(Object.assign(new Error("forbidden"), { status: 403 })));
    expect(screen.getByRole("heading", { name: next.reference_code })).toBeVisible();
    expect(screen.getByRole("button", { name: "Share" })).toBeEnabled();
    expect(toast).not.toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
  },
);

function blobAsText(blob: Blob) {
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.readAsText(blob);
  });
}

it("dispatches ClipboardItem during the click and supplies its text after the API returns", async () => {
  const request = deferred<{ share_token: string }>();
  const write = vi.fn(async ([item]: TestClipboardItem[]) =>
    blobAsText(await item.data["text/plain"]),
  );
  vi.stubGlobal("ClipboardItem", TestClipboardItem);
  clipboard({ write, writeText });
  render(<Detail />);
  const button = await screen.findByRole("button", { name: "Share" });
  vi.mocked(api).mockReturnValueOnce(request.promise);
  fireEvent.click(button);
  expect(write).toHaveBeenCalledOnce();
  expect(toast).not.toHaveBeenCalled();
  await act(async () => request.resolve({ share_token: token }));
  await expect(write.mock.results[0].value).resolves.toBe(shareUrl);
  await waitFor(() => expect(toast).toHaveBeenCalledExactlyOnceWith("Order link copied"));
  expect(writeText).not.toHaveBeenCalled();
});

it("rejects deferred clipboard data if the order changes before the token arrives", async () => {
  const request = deferred<{ share_token: string }>();
  const write = vi.fn(async ([item]: TestClipboardItem[]) => {
    await item.data["text/plain"];
  });
  vi.stubGlobal("ClipboardItem", TestClipboardItem);
  clipboard({ write, writeText });
  const view = render(<Detail />);
  const button = await screen.findByRole("button", { name: "Share" });
  vi.mocked(api).mockReturnValueOnce(request.promise);
  fireEvent.click(button);
  expect(write).toHaveBeenCalledOnce();
  view.rerender(<Detail shown={other} />);
  await act(async () => request.resolve({ share_token: token }));
  await expect(write.mock.results[0].value).rejects.toMatchObject({ name: "AbortError" });
  expect(toast).not.toHaveBeenCalled();
  expect(writeText).not.toHaveBeenCalled();
});

it("aborts a pending API call when the browser immediately rejects ClipboardItem", async () => {
  const request = deferred<{ share_token: string }>();
  const write = vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError"));
  vi.stubGlobal("ClipboardItem", TestClipboardItem);
  clipboard({ write, writeText });
  render(<Detail />);
  const button = await screen.findByRole("button", { name: "Share" });
  vi.mocked(api).mockReturnValueOnce(request.promise);
  fireEvent.click(button);
  await waitFor(() => expect(button).toBeEnabled());
  expect(shareCalls()[0][1]?.signal?.aborted).toBe(true);
  await act(async () => request.reject(new Error("late failure")));
  expect(writeText).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledExactlyOnceWith(
    "Couldn't copy the order link. Try again.",
    "error",
  );
  expect(screen.getByRole("heading", { name: order.reference_code })).toBeVisible();
});
