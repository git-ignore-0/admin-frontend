import { Button, Checkbox, Paper, Select, Table } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataListPaper } from "@/components/data-list-paper";
import { ListState } from "@/components/list-state";
import { ListToolbar, listFilterSelectProps } from "@/components/list-toolbar";
import { RefreshButton } from "@/components/refresh-button";
import { useListFilterDraft } from "@/lib/use-list-filter-draft";
import { Pagination } from "@/components/pagination";
import { TableSkeletonRows } from "@/components/table-skeleton-rows";

afterEach(cleanup);

it("scopes the Data List shell and keeps pagination outside the keyboard-accessible table", () => {
  render(
    <>
      <Paper component="section" aria-label="Editor">
        Editor
      </Paper>
      <DataListPaper component="section" aria-label="Results">
        <Table.ScrollContainer
          type="native"
          minWidth={480}
          role="region"
          aria-label="Rows"
          tabIndex={0}
        >
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col">Sample</Table.Th>
              </Table.Tr>
            </Table.Thead>
          </Table>
        </Table.ScrollContainer>
        <footer>1 result</footer>
      </DataListPaper>
    </>,
  );
  const list = screen.getByRole("region", { name: "Results" });
  const scroll = within(list).getByRole("region", { name: "Rows" });
  expect(list).toHaveAttribute("data-list-paper");
  expect(screen.getByRole("region", { name: "Editor" })).not.toHaveAttribute("data-list-paper");
  expect(scroll).toHaveAttribute("tabindex", "0");
  expect(scroll.style.getPropertyValue("--table-min-width")).toBe(
    "calc(30rem * var(--mantine-scale))",
  );
  expect(within(scroll).getByRole("columnheader", { name: "Sample" })).toBeVisible();
  const footer = list.querySelector("footer");
  expect(footer).toHaveTextContent("1 result");
  expect(scroll).not.toContainElement(footer);
});

describe("shared list toolbar", () => {
  it("enables responsive action wrapping only when a primary action is present", () => {
    const props = {
      search: {
        label: "Search records",
        value: "",
        onChange: vi.fn(),
        onSubmit: vi.fn(),
      },
      filterPopover: {
        label: "Filters",
        apply: { label: "Apply", onApply: vi.fn() },
        children: <Checkbox label="Active" />,
      },
      refresh: { label: "Refresh records", onRefresh: vi.fn() },
    };
    const { rerender } = render(<ListToolbar {...props} />);
    const row = screen.getByRole("search").parentElement;
    const toolbar = row?.parentElement;
    expect(toolbar).not.toHaveAttribute("data-has-primary-action");
    expect(row).toContainElement(screen.getByRole("button", { name: "Filters" }));
    expect(row).toContainElement(screen.getByRole("button", { name: "Refresh records" }));
    rerender(<ListToolbar {...props} primaryAction={<Button>Create record</Button>} />);
    expect(toolbar).toHaveAttribute("data-has-primary-action", "true");
    expect(row).toContainElement(screen.getByRole("button", { name: "Create record" }));
  });

  it("supports a primary action on its own", () => {
    const create = vi.fn();
    render(<ListToolbar primaryAction={<Button onClick={create}>Create record</Button>} />);

    fireEvent.click(screen.getByRole("button", { name: "Create record" }));
    expect(create).toHaveBeenCalledOnce();
    expect(screen.queryByRole("search")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("submits the current draft and delegates clear to the caller", () => {
    const submit = vi.fn();
    const clear = vi.fn();

    function SearchExample() {
      const [value, setValue] = useState("");
      return (
        <ListToolbar
          search={{
            label: "Record search",
            value,
            onChange: setValue,
            onSubmit: submit,
            submitLabel: "Search records",
            clearLabel: "Clear search",
            onClear: () => {
              clear();
              setValue("");
            },
          }}
        />
      );
    }

    render(<SearchExample />);
    const input = screen.getByRole("searchbox", { name: "Record search" });
    fireEvent.change(input, { target: { value: " Nguyễn An " } });
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search records" }));
    expect(submit).toHaveBeenCalledExactlyOnceWith(" Nguyễn An ");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(clear).toHaveBeenCalledOnce();
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    expect(submit).toHaveBeenCalledOnce();
  });

  it("keeps an applied search visible and clearable when the draft is emptied", () => {
    function SearchExample() {
      const [draft, setDraft] = useState("NFV-006");
      const [applied, setApplied] = useState("NFV-006");
      return (
        <ListToolbar
          search={{
            label: "Record search",
            value: draft,
            appliedValue: applied,
            formatAppliedValue: (query) => `Applied search: ${query}`,
            onChange: setDraft,
            onSubmit: setApplied,
            clearLabel: "Clear search",
            onClear: () => {
              setDraft("");
              setApplied("");
            },
          }}
        />
      );
    }

    render(<SearchExample />);
    const input = screen.getByRole("searchbox", { name: "Record search" });
    expect(screen.queryByText("Applied search: NFV-006")).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveAccessibleDescription("Applied search: NFV-006");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.queryByText("Applied search: NFV-006")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it("keeps searchable filters closed until the user opens them", async () => {
    const onChange = vi.fn();
    render(
      <ListToolbar
        filterPopover={{
          label: "Filters",
          apply: { label: "Apply", onApply: vi.fn() },
          children: (
            <Select
              {...listFilterSelectProps}
              label="Farm"
              searchable
              data={["Farm A", "Farm B"]}
              onChange={onChange}
            />
          ),
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    const panel = screen.getByRole("dialog", { name: "Filters" });
    const farm = within(panel).getByLabelText("Farm", { selector: "input" });
    await waitFor(() => expect(panel).toHaveFocus());
    expect(farm).not.toHaveFocus();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    fireEvent.keyDown(panel, { key: "Tab" });
    expect(farm).toHaveFocus();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    act(() => panel.focus());
    fireEvent.keyDown(panel, { key: "Tab", shiftKey: true });
    const apply = within(panel).getByRole("button", { name: "Apply" });
    expect(apply).toHaveFocus();
    fireEvent.keyDown(apply, { key: "Tab" });
    expect(farm).toHaveFocus();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.keyDown(farm, { key: "ArrowDown", code: "ArrowDown" });
    expect(screen.getByRole("option", { name: "Farm A" })).toBeVisible();
    fireEvent.keyDown(farm, { key: "Escape" });
    expect(panel).toBeVisible();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    fireEvent.click(farm);
    expect(screen.getByRole("option", { name: "Farm B" })).toBeVisible();
    fireEvent.change(farm, { target: { value: "Farm B" } });
    expect(screen.queryByRole("option", { name: "Farm A" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Farm B" })).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(farm, { key: "Escape" });
    fireEvent.keyDown(farm, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters" })).toHaveFocus();
  });

  it.each([false, true])(
    "returns focus after a busy Escape unless focus moved (%s)",
    async (moveFocus) => {
      const toolbar = (busy: boolean) => (
        <ListToolbar
          busy={busy}
          filterPopover={{
            label: "Filters",
            apply: { label: "Apply", onApply: vi.fn() },
            children: "Filter fields",
          }}
          primaryAction={<Button>New</Button>}
        />
      );
      const view = render(toolbar(false));
      const trigger = screen.getByRole("button", { name: "Filters" });
      fireEvent.click(trigger);
      const panel = screen.getByRole("dialog");
      await waitFor(() => expect(panel).toHaveFocus());
      view.rerender(toolbar(true));
      expect(trigger).toBeDisabled();
      fireEvent.keyDown(panel, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      const action = screen.getByRole("button", { name: "New" });
      if (moveFocus) action.focus();
      view.rerender(toolbar(false));
      expect(moveFocus ? action : trigger).toHaveFocus();
    },
  );

  it("exposes the active filter count and resets caller-owned controls", () => {
    function FilterExample() {
      const [active, setActive] = useState(true);
      const filters = useListFilterDraft({ active });
      return (
        <ListToolbar
          filterPopover={{
            label: "Bộ lọc",
            activeCount: Number(active),
            clearLabel: "Xóa bộ lọc",
            onOpen: filters.reset,
            onDismiss: filters.reset,
            apply: { label: "Áp dụng", onApply: () => setActive(filters.draft.active) },
            onClear: () => {
              filters.setDraft({ active: false });
              setActive(false);
            },
            children: (
              <Checkbox
                label="Đang hoạt động"
                checked={filters.draft.active}
                onChange={(event) => filters.setDraft({ active: event.currentTarget.checked })}
              />
            ),
          }}
        />
      );
    }

    render(<FilterExample />);
    const trigger = screen.getByRole("button", { name: "Bộ lọc (1)" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(trigger);
    const filter = screen.getByRole("dialog", { name: "Bộ lọc (1)" });
    expect(trigger).toHaveAttribute("aria-controls", filter.id);
    expect(within(filter).getByRole("checkbox", { name: "Đang hoạt động" })).toBeChecked();
    fireEvent.click(within(filter).getByRole("button", { name: "Xóa bộ lọc" }));
    expect(screen.getByRole("button", { name: "Bộ lọc" })).toHaveAttribute("aria-expanded", "true");
    expect(within(filter).getByRole("checkbox", { name: "Đang hoạt động" })).not.toBeChecked();
    expect(within(filter).getByRole("button", { name: "Xóa bộ lọc" })).toBeDisabled();
  });

  it("clears active filters from beside the trigger without opening the popover", () => {
    function ShortcutExample() {
      const [count, setCount] = useState(2);
      return (
        <ListToolbar
          filterPopover={{
            label: "Bộ lọc",
            activeCount: count,
            clearLabel: "Xóa bộ lọc",
            onClear: () => setCount(0),
            apply: { label: "Áp dụng", onApply: vi.fn() },
            children: <Checkbox label="Đang hoạt động" />,
          }}
        />
      );
    }

    render(<ShortcutExample />);
    fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc (2)" }));

    const trigger = screen.getByRole("button", { name: "Bộ lọc" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("button", { name: /Xóa bộ lọc/ })).not.toBeInTheDocument();
  });

  it("does not pull focus back on a later reload after the clear shortcut", () => {
    function ShortcutExample({ busy }: { busy: boolean }) {
      const [count, setCount] = useState(1);
      return (
        <ListToolbar
          busy={busy}
          filterPopover={{
            label: "Filters",
            activeCount: count,
            clearLabel: "Clear filters",
            onClear: () => setCount(0),
            apply: { label: "Apply", onApply: vi.fn() },
            children: "Filter fields",
          }}
        />
      );
    }

    const { rerender } = render(<ShortcutExample busy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters (1)" }));
    const trigger = screen.getByRole("button", { name: "Filters" });
    act(() => trigger.blur());

    rerender(<ShortcutExample busy />);
    rerender(<ShortcutExample busy={false} />);
    expect(trigger).not.toHaveFocus();
  });

  it("disables the clear shortcut while the list is busy", () => {
    const onClear = vi.fn();
    render(
      <ListToolbar
        busy
        filterPopover={{
          label: "Filters",
          activeCount: 1,
          clearLabel: "Clear filters",
          onClear,
          apply: { label: "Apply", onApply: vi.fn() },
          children: "Filter fields",
        }}
      />,
    );
    const shortcut = screen.getByRole("button", { name: "Clear filters (1)" });
    expect(shortcut).toBeDisabled();
    fireEvent.click(shortcut);
    expect(onClear).not.toHaveBeenCalled();
  });

  it("starts a fresh deferred draft after toggle dismissal and conditional unmount", () => {
    function DeferredFilters({ visible }: { visible: boolean }) {
      const [applied, setApplied] = useState(false);
      const filters = useListFilterDraft({ active: applied });
      return (
        <>
          <p>{applied ? "Filter applied" : "Unfiltered"}</p>
          {visible && (
            <ListToolbar
              filterPopover={{
                label: "Filters",
                onOpen: filters.reset,
                onDismiss: filters.reset,
                apply: { label: "Apply", onApply: () => setApplied(filters.draft.active) },
                children: (
                  <Checkbox
                    label="Active records"
                    checked={filters.draft.active}
                    onChange={(event) => filters.setDraft({ active: event.currentTarget.checked })}
                  />
                ),
              }}
            />
          )}
        </>
      );
    }

    const view = render(<DeferredFilters visible />);
    const toggle = () => fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    const checkbox = () => screen.getByRole("checkbox", { name: "Active records" });
    toggle();
    fireEvent.click(checkbox());
    toggle();
    toggle();
    expect(checkbox()).not.toBeChecked();
    fireEvent.click(checkbox());
    view.rerender(<DeferredFilters visible={false} />);
    view.rerender(<DeferredFilters visible />);
    toggle();
    expect(checkbox()).not.toBeChecked();
    expect(screen.getByText("Unfiltered")).toBeVisible();
    fireEvent.click(checkbox());
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByText("Filter applied")).toBeVisible();
    toggle();
    expect(checkbox()).toBeChecked();
  });

  it("restores applied navigation while a filter draft is open", () => {
    const apply = vi.fn();
    function Filters({ active }: { active: boolean }) {
      const filters = useListFilterDraft({ active });
      return (
        <ListToolbar
          filterPopover={{
            label: "Filters",
            onOpen: filters.reset,
            onDismiss: filters.reset,
            apply: {
              label: "Apply",
              disabled: !filters.changed,
              onApply: () => apply(filters.draft),
            },
            children: (
              <Checkbox
                label="Active records"
                checked={filters.draft.active}
                onChange={(event) => filters.setDraft({ active: event.currentTarget.checked })}
              />
            ),
          }}
        />
      );
    }
    const view = render(<Filters active={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Active records" }));
    expect(screen.getByRole("button", { name: "Apply" })).toBeEnabled();
    expect(apply).not.toHaveBeenCalled();
    view.rerender(<Filters active />);
    expect(screen.getByRole("checkbox", { name: "Active records" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Active records" }));
    view.rerender(<Filters active={false} />);
    expect(screen.getByRole("checkbox", { name: "Active records" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("locks repeated refreshes until the caller's promise settles", async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const onRefresh = vi.fn(() => pending);
    const view = render(<ListToolbar refresh={{ label: "Refresh records", onRefresh }} />);
    const refresh = screen.getByRole("button", { name: "Refresh records" });

    fireEvent.click(refresh);
    expect(refresh).toBeDisabled();
    expect(refresh).toHaveAttribute("aria-busy", "true");
    view.rerender(<ListToolbar busy refresh={{ label: "Refresh records", onRefresh }} />);
    expect(refresh).toHaveAttribute("aria-busy", "true");
    view.rerender(<ListToolbar refresh={{ label: "Refresh records", onRefresh }} />);
    fireEvent.click(refresh);
    expect(onRefresh).toHaveBeenCalledOnce();

    await act(async () => finish());
    expect(refresh).toBeEnabled();
    view.rerender(<ListToolbar refresh={{ label: "Refresh records", onRefresh, loading: true }} />);
    expect(refresh).toBeDisabled();
    fireEvent.click(refresh);
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("locks controls that change the list while busy and leaves the primary action available", () => {
    const submit = vi.fn();
    const add = vi.fn();
    render(
      <ListToolbar
        busy
        search={{ label: "Record search", value: "draft", onChange: vi.fn(), onSubmit: submit }}
        filterPopover={{
          label: "Filters",
          apply: { label: "Apply", onApply: vi.fn() },
          children: "Filter fields",
        }}
        refresh={{ label: "Refresh records", onRefresh: vi.fn() }}
        primaryAction={<Button onClick={add}>Create record</Button>}
      />,
    );
    const input = screen.getByRole("searchbox", { name: "Record search" });
    expect(input).toBeDisabled();
    expect(screen.getByRole("button", { name: "Record search" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Filters" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Refresh records" })).toBeDisabled();
    fireEvent.submit(screen.getByRole("search"));
    expect(submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Create record" }));
    expect(add).toHaveBeenCalledOnce();
  });
});

describe("shared list footer", () => {
  const props = {
    page: 1,
    pageSize: 30,
    onPage: vi.fn(),
    previousLabel: "Trước",
    nextLabel: "Sau",
    summary: "Trang {page}/{pages}",
  };

  it("offers an optional localized count across zero, one and multiple pages", () => {
    const labels = {
      resultCountLabel: "{count} kết quả",
      resultCountSingularLabel: "Có {count} kết quả",
    };
    const view = render(<Pagination {...props} total={0} {...labels} />);
    expect(screen.getByText("0 kết quả")).toBeVisible();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    view.rerender(<Pagination {...props} total={1} {...labels} />);
    expect(screen.getByText("Có 1 kết quả")).toBeVisible();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    view.rerender(<Pagination {...props} total={45} {...labels} />);
    expect(screen.getByText("45 kết quả")).toBeVisible();
    expect(screen.getByRole("navigation", { name: "Trang 1/2" })).toBeVisible();
  });

  it("keeps the existing one-page footer hidden when no result labels are supplied", () => {
    render(<Pagination {...props} total={30} />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByText("Trang 1/1")).not.toBeInTheDocument();
  });

  it.each([
    [0, 30],
    [3, 30],
    [1.5, 30],
    [Number.NaN, 30],
    [1, 0],
    [1, -1],
    [1, 2.5],
    [1, Number.POSITIVE_INFINITY],
  ])(
    "keeps an accurate count while suppressing navigation for page %s and size %s",
    (page, pageSize) => {
      const onPage = vi.fn();
      render(
        <Pagination
          {...props}
          page={page}
          pageSize={pageSize}
          total={60}
          onPage={onPage}
          resultCountLabel="{count} records"
        />,
      );
      expect(screen.getByText("60 records")).toBeVisible();
      expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
      expect(onPage).not.toHaveBeenCalled();
    },
  );

  it("waits for the caller to reconcile both the page and its records after a shrink", () => {
    const onPage = vi.fn();
    const view = render(<Pagination {...props} total={61} page={3} onPage={onPage} />);
    expect(screen.getByRole("navigation", { name: "Trang 3/3" })).toBeVisible();
    view.rerender(<Pagination {...props} total={60} page={3} onPage={onPage} />);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(onPage).not.toHaveBeenCalled();
    view.rerender(<Pagination {...props} total={60} page={2} onPage={onPage} disabled />);
    const navigation = screen.getByRole("navigation", { name: "Trang 2/2" });
    expect(navigation).toHaveAttribute("aria-busy", "true");
    expect(within(navigation).getByRole("button", { name: "Trước" })).toBeDisabled();
  });

  it("shares the native page controls between numbered and compact presentations", () => {
    const onPage = vi.fn();
    render(
      <Pagination
        {...props}
        page={4}
        total={180}
        resultCountLabel="{count} kết quả"
        onPage={onPage}
      />,
    );
    const nav = screen.getByRole("navigation", { name: "Trang 4/6" });
    expect(within(nav).getByText("4 / 6")).toHaveAttribute("aria-hidden", "true");
    expect(within(nav).queryByText("Trang 4/6")).not.toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "4" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(nav).getByRole("button", { name: "Trước" }));
    fireEvent.click(within(nav).getByRole("button", { name: "Sau" }));
    expect(onPage.mock.calls).toEqual([[3], [5]]);
  });
});

describe("shared list states", () => {
  it("uses a caller-provided loading skeleton and allows a recovery action for no results", () => {
    const onClear = vi.fn();
    const props = {
      empty: "No records",
      error: "",
      hasData: false,
      isEmpty: true,
      loadingLabel: "Loading records",
      noResults: "Nothing matches",
      onRetry: vi.fn(),
      retryLabel: "Retry",
    };
    const { rerender } = render(
      <ListState {...props} loading loadingPlaceholder={<div data-testid="skeleton" />} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading records");
    expect(screen.getByTestId("skeleton")).toBeVisible();
    rerender(
      <ListState
        {...props}
        loading={false}
        description="Change the query to see more records."
        action={<Button onClick={onClear}>Clear query</Button>}
      />,
    );
    expect(screen.getByText("Change the query to see more records.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Clear query" }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("distinguishes loading, refreshing, empty, no results, and errors with retry", () => {
    const retry = vi.fn();
    const props = {
      empty: "No records yet",
      error: "",
      hasData: false,
      isEmpty: false,
      loading: true,
      loadingLabel: "Loading records",
      refreshingLabel: "Refreshing records",
      onRetry: retry,
      retryLabel: "Retry",
    };

    const view = render(<ListState {...props} embedded />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading records");
    const placeholder = (
      <Table.ScrollContainer type="native" minWidth={480} aria-hidden>
        <Table>
          <Table.Thead>
            <Table.Tr>
              <Table.Th scope="col">Product</Table.Th>
              <Table.Th scope="col" ta="right">
                Quantity
              </Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            <TableSkeletonRows columns={2} height={36} alignments={[undefined, "right"]} />
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    );
    view.rerender(<ListState {...props} loadingPlaceholder={placeholder} embedded />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading records");
    const skeleton = screen.getByRole("table", { hidden: true });
    const scroll = skeleton.closest('[aria-hidden="true"]') as HTMLElement;
    expect(scroll.style.getPropertyValue("--table-min-width")).toBe(
      "calc(30rem * var(--mantine-scale))",
    );
    expect(scroll).not.toHaveAttribute("tabindex");
    expect(within(skeleton).getAllByRole("columnheader", { hidden: true })).toHaveLength(2);
    const cells = within(skeleton).getAllByRole("cell", { hidden: true });
    expect(cells).toHaveLength(6);
    expect(cells[1]).toHaveStyle({ textAlign: "right" });
    expect(skeleton.querySelector("input, a, button")).toBeNull();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    view.rerender(
      <>
        <p>Existing record</p>
        <ListState {...props} loadingPlaceholder={placeholder} hasData embedded />
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing records");
    expect(screen.getByText("Existing record")).toBeVisible();
    expect(screen.queryByRole("table", { hidden: true })).not.toBeInTheDocument();
    view.rerender(<ListState {...props} isEmpty loading={false} embedded />);
    expect(screen.getByText("No records yet")).toBeVisible();
    view.rerender(
      <ListState {...props} isEmpty loading={false} noResults="No matching records" embedded />,
    );
    expect(screen.getByText("No matching records")).toBeVisible();
    expect(screen.queryByText("No records yet")).not.toBeInTheDocument();

    for (const hasData of [false, true]) {
      view.rerender(
        <>
          {hasData && <p>Existing record</p>}
          <ListState {...props} hasData={hasData} error="Network error" loading={false} embedded />
        </>,
      );
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("Network error");
      fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
      if (hasData) expect(screen.getByText("Existing record")).toBeVisible();
    }
    expect(retry).toHaveBeenCalledTimes(2);
  });
});

it("keeps standalone refresh out of form submission and unlocks after rejection", async () => {
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  const onRefresh = vi.fn<() => void | Promise<void>>().mockRejectedValueOnce(new Error("failed"));
  const control = (disabled = false) => (
    <form onSubmit={submit}>
      <RefreshButton label="Reload" disabled={disabled} onRefresh={onRefresh} />
    </form>
  );
  const view = render(control(true));
  const button = screen.getByRole("button", { name: "Reload" });
  fireEvent.click(button);
  expect(onRefresh).not.toHaveBeenCalled();
  view.rerender(control());
  expect(button).toHaveAttribute("type", "button");
  await act(async () => {
    button.click();
    button.click();
  });
  expect(onRefresh).toHaveBeenCalledOnce();
  expect(button).toBeEnabled();
  await act(async () => button.click());
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(button).toHaveAttribute("aria-busy", "false");
  expect(submit).not.toHaveBeenCalled();
});
