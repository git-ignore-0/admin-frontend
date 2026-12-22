import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { selectOption } from "./select-option";

import { AdminI18nProvider } from "@/components/admin-i18n-provider";
import { WorkshopList } from "@/components/workshop-list";
import { api } from "@/lib/client-api";
import type { Workshop } from "@/lib/types";

vi.mock("@/lib/client-api", () => ({ api: vi.fn() }));
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  function navigate(href: string, replace = false) {
    if (replace) window.history.replaceState(null, "", href);
    else window.history.pushState(null, "", href);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
  return {
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (listener) => {
            window.addEventListener("popstate", listener);
            return () => window.removeEventListener("popstate", listener);
          },
          () => window.location.search,
        ),
      ),
    useRouter: () => ({
      push: (href: string) => navigate(href),
      replace: (href: string) => navigate(href, true),
    }),
  };
});

afterEach(() => {
  cleanup();
  vi.mocked(api).mockReset();
  window.history.replaceState(null, "", "/workshops");
});

function renderList() {
  return render(
    <AdminI18nProvider initialLocale="vi">
      <WorkshopList />
    </AdminI18nProvider>,
  );
}

const ongoingWorkshop: Workshop = {
  id: "workshop-id",
  revision_id: "revision-id",
  revision_number: 1,
  version: 1,
  default_locale: "vi",
  start_at: "2026-07-21T01:00:00Z",
  end_at: "2026-07-21T03:00:00Z",
  event_timezone: "Asia/Ho_Chi_Minh",
  effective_status: "ongoing",
  registration_url: "",
  has_published_revision: true,
  translations: [
    {
      locale: "vi",
      title: "Workshop đang diễn ra",
      summary: "Workshop thực hành",
      body: { type: "doc", content: [] },
      is_ready: true,
    },
  ],
  updated_at: "2026-07-21T01:00:00Z",
};

describe("workshop list", () => {
  it("renders Core's status and event timezone in the shared data list", async () => {
    vi.mocked(api).mockResolvedValue([ongoingWorkshop]);
    renderList();
    expect(screen.getByRole("status")).toHaveTextContent("Đang tải workshop");
    expect(await screen.findByText("Đang diễn ra")).toBeInTheDocument();
    expect(screen.getByText("21/07/2026 08:00")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Workshop" })).toHaveAttribute("tabindex", "0");
    const paper = screen.getByRole("table").closest("[data-list-paper]");
    expect(paper).not.toBeNull();
    expect(paper?.querySelector("footer")).toHaveTextContent("1 kết quả");
    expect(screen.getAllByRole("columnheader")).toHaveLength(4);
    expect(screen.getByRole("link", { name: "Workshop đang diễn ra" })).toHaveAttribute(
      "href",
      "/workshops/workshop-id",
    );
    expect(screen.getByRole("link", { name: "Tạo workshop" })).toHaveAttribute(
      "href",
      "/workshops/new",
    );
  });

  it("applies filter drafts and bilingual title search without reloading the full collection", async () => {
    vi.mocked(api).mockResolvedValue([
      ongoingWorkshop,
      {
        ...ongoingWorkshop,
        id: "completed-id",
        effective_status: "completed",
        translations: [
          { ...ongoingWorkshop.translations[0], title: "Workshop đã xong" },
          { ...ongoingWorkshop.translations[0], locale: "en", title: "Soil health" },
        ],
      },
    ]);
    renderList();
    await screen.findByText("Workshop đang diễn ra");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    selectOption(screen.getByRole("combobox", { name: "Trạng thái" }), "completed");
    expect(screen.getByText("Workshop đang diễn ra")).toBeVisible();
    expect(window.location.search).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() => expect(screen.queryByText("Workshop đang diễn ra")).toBeNull());
    expect(window.location.search).toBe("?status=completed");
    const search = screen.getByRole("searchbox", { name: "Tìm workshop" });
    fireEvent.change(search, { target: { value: "Soil" } });
    fireEvent.submit(screen.getByRole("search", { name: "Tìm workshop" }));
    expect(screen.getByText("Workshop đã xong")).toBeVisible();
    expect(window.location.search).toContain("search=Soil");
    fireEvent.change(search, { target: { value: "Không khớp" } });
    fireEvent.submit(screen.getByRole("search", { name: "Tìm workshop" }));
    expect(await screen.findByText("Không có workshop khớp điều kiện.")).toBeVisible();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("restores URL pagination and corrects a page outside the filtered results", async () => {
    window.history.replaceState(null, "", "/workshops?page=2");
    vi.mocked(api).mockResolvedValue(
      Array.from({ length: 21 }, (_, index) => ({
        ...ongoingWorkshop,
        id: `workshop-${index}`,
        translations: [
          {
            ...ongoingWorkshop.translations[0],
            title: `Workshop ${index + 1}`,
          },
        ],
      })),
    );
    renderList();
    expect(await screen.findByText("Workshop 21")).toBeVisible();
    expect(screen.queryByText("Workshop 1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    selectOption(screen.getByRole("combobox", { name: "Trạng thái" }), "completed");
    fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));
    expect(window.location.search).toBe("?page=2");
    expect(screen.getByText("Workshop 21")).toBeVisible();
    expect(screen.getByRole("button", { name: "Áp dụng" })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Trước" }));
    expect(await screen.findByText("Workshop 1")).toBeVisible();
    expect(window.location.search).toBe("");
    act(() => {
      window.history.replaceState(null, "", "/workshops?search=21&page=2");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => expect(window.location.search).toBe("?search=21"));
    expect(screen.getByRole("searchbox", { name: "Tìm workshop" })).toHaveValue("21");
    expect(screen.getByText("Workshop 21")).toBeVisible();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("retries failed loads and keeps one creation action in the empty state", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("network_error")).mockResolvedValueOnce([]);
    renderList();
    expect(await screen.findByRole("alert")).toHaveTextContent("Không thể kết nối");
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("Chưa có workshop nào.")).toBeVisible();
    expect(screen.getAllByRole("link", { name: "Tạo workshop" })).toHaveLength(1);
    expect(api).toHaveBeenCalledTimes(2);
  });

  it("restores the applied status on history navigation while filters are open", async () => {
    vi.mocked(api).mockResolvedValue([ongoingWorkshop]);
    renderList();
    await screen.findByText("Workshop đang diễn ra");
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    const field = screen.getByRole("combobox", { name: "Trạng thái" });
    selectOption(field, "completed");
    act(() => {
      window.history.replaceState(null, "", "/workshops?status=ongoing");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(field).toHaveValue("Đang diễn ra");
    expect(screen.getByRole("button", { name: "Áp dụng" })).toBeDisabled();
  });

  it("discards a dismissed filter draft and aborts its read on unmount", async () => {
    vi.mocked(api).mockResolvedValue([ongoingWorkshop]);
    const view = renderList();
    await screen.findByText("Workshop đang diễn ra");
    const signal = vi.mocked(api).mock.calls[0][1]?.signal;
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    selectOption(screen.getByRole("combobox", { name: "Trạng thái" }), "completed");
    fireEvent.keyDown(screen.getByRole("button", { name: "Áp dụng" }), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Bộ lọc" }));
    expect(screen.getByRole("combobox", { name: "Trạng thái" })).toHaveValue("Tất cả trạng thái");
    expect(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Áp dụng" }),
    ).toBeDisabled();
    view.unmount();
    expect(signal?.aborted).toBe(true);
  });
});
