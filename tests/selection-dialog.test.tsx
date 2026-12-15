import { Button, Table } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { SelectionDialog } from "@/components/selection-dialog";

afterEach(cleanup);

const state = {
  empty: "No records",
  error: "",
  hasData: true,
  isEmpty: false,
  loading: false,
  loadingLabel: "Loading records",
  retryLabel: "Retry",
  onRetry: vi.fn(),
};

function rows() {
  return (
    <Table.ScrollContainer minWidth={300} type="native" role="region" aria-label="Records">
      <Table>
        <Table.Tbody>
          <Table.Tr>
            <Table.Td>Caller record</Table.Td>
          </Table.Tr>
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}

it("keeps caller actions outside the scrolling body and pager outside the table", () => {
  const page = vi.fn();
  const confirm = vi.fn();
  const close = vi.fn();
  render(
    <SelectionDialog
      opened
      title="Choose records"
      onClose={close}
      toolbar={<input aria-label="Caller search" />}
      summary="2 selected"
      actions={<Button onClick={confirm}>Use selection</Button>}
      list={{
        content: rows(),
        state,
        pagination: {
          page: 1,
          pageSize: 30,
          total: 31,
          onPage: page,
          previousLabel: "Previous",
          nextLabel: "Next",
          summary: "Page {page} of {pages}",
        },
      }}
    />,
  );
  const dialog = screen.getByRole("dialog", { name: "Choose records" });
  const body = dialog.querySelector(".mantine-Modal-body")!;
  const action = within(dialog).getByRole("button", { name: "Use selection" });
  expect(body).toContainElement(screen.getByRole("textbox", { name: "Caller search" }));
  expect(body).toContainElement(screen.getByRole("region", { name: "Records" }));
  expect(body).not.toContainElement(action);
  expect(action.closest("footer")).toContainElement(screen.getByText("2 selected"));
  expect(screen.getByRole("region", { name: "Records" })).not.toContainElement(
    screen.getByRole("button", { name: "Next" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(page).toHaveBeenCalledExactlyOnceWith(2);
  fireEvent.click(action);
  expect(confirm).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByText("Caller record")).toBeVisible();
});

it("delegates retry and accepts recovery-only content without a list", () => {
  const retry = vi.fn();
  const props = { opened: true, title: "Pick", onClose: vi.fn(), actions: <Button>Done</Button> };
  const view = render(
    <SelectionDialog
      {...props}
      list={{ state: { ...state, error: "Could not load", hasData: false, onRetry: retry } }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(retry).toHaveBeenCalledOnce();
  view.rerender(
    <SelectionDialog {...props}>
      <p>Check the previous operation</p>
    </SelectionDialog>,
  );
  expect(screen.getByText("Check the previous operation")).toBeVisible();
  expect(screen.queryByText("Could not load")).not.toBeInTheDocument();
  expect(screen.queryByText("No records")).not.toBeInTheDocument();
});

it.each([false, true])(
  "keeps busy work cancellable only when the caller permits dismissal (%s)",
  (dismissDisabled) => {
    const close = vi.fn();
    render(
      <SelectionDialog
        opened
        title="Pick"
        busy
        dismissDisabled={dismissDisabled}
        onClose={close}
        closeButtonLabel="Close picker"
        actions={<Button>Done</Button>}
      />,
    );
    const button = screen.getByRole("button", { name: "Close picker" });
    if (dismissDisabled) expect(button).toBeDisabled();
    else expect(button).toBeEnabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(dismissDisabled ? 0 : 1);
  },
);

it("mounts only while opened and returns focus to the caller's trigger on closing", async () => {
  const trigger = createRef<HTMLButtonElement>();
  function Example() {
    const [opened, setOpened] = useState(false);
    return (
      <>
        <Button ref={trigger} onClick={() => setOpened(true)}>
          Open picker
        </Button>
        <SelectionDialog
          opened={opened}
          title="Pick"
          onClose={() => setOpened(false)}
          returnFocusRef={trigger}
          actions={<Button onClick={() => setOpened(false)}>Cancel selection</Button>}
        >
          <input aria-label="Caller field" />
        </SelectionDialog>
      </>
    );
  }
  render(<Example />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open picker" }));
  screen.getByRole("textbox", { name: "Caller field" }).focus();
  fireEvent.click(screen.getByRole("button", { name: "Cancel selection" }));
  await act(async () => {});
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger.current).toHaveFocus();
});
