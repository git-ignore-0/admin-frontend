import { Table } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useLayoutEffect, useRef, useState } from "react";
import { afterEach, expect, it } from "vitest";

import { SortableTh } from "@/components/sortable-th";
import type { ListSort } from "@/lib/types";

afterEach(cleanup);

/** Like the lists: loading swaps in another table, which remounts every heading. */
function Harness({ cached = false, onCommit = () => {} }) {
  const focusRef = useRef<string | null>(null);
  const [sort, setSort] = useState<ListSort>("total_desc");
  const [loading, setLoading] = useState(false);
  // Runs once the headings are in the page, before the browser paints or handles a key.
  useLayoutEffect(() => {
    onCommit();
  });
  return (
    <>
      <input aria-label="other" />
      <button type="button" onClick={() => setLoading(true)}>
        load
      </button>
      <button type="button" onClick={() => setLoading(false)}>
        loaded
      </button>
      <Table>
        <Table.Thead key={String(loading)}>
          <Table.Tr>
            <SortableTh
              column="total"
              sort={sort}
              firstDirection="desc"
              onSort={(next) => {
                setSort(next);
                if (!cached) setLoading(true);
              }}
              focusRef={focusRef}
              disabled={loading}
            >
              Total
            </SortableTh>
          </Table.Tr>
        </Table.Thead>
      </Table>
    </>
  );
}

const heading = () => screen.getByRole("button", { name: "Total" });
// fireEvent.click leaves focus where it is.
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

function sortByTotal() {
  heading().focus();
  fireEvent.click(heading());
}

it("gives focus back to the clicked heading once its rows have loaded", () => {
  render(<Harness />);
  sortByTotal();
  expect(document.body).toHaveFocus();
  press("loaded");
  expect(heading()).toHaveFocus();
});

it("never shows the rows before focus is back on the clicked heading", () => {
  const focused: (Element | null)[] = [];
  render(<Harness onCommit={() => focused.push(document.activeElement)} />);
  sortByTotal();
  press("loaded");
  expect(focused.at(-1)).toBe(heading());
});

it("leaves focus where the user moved it while loading", () => {
  render(<Harness />);
  sortByTotal();
  screen.getByRole("textbox", { name: "other" }).focus();
  press("loaded");
  expect(screen.getByRole("textbox", { name: "other" })).toHaveFocus();
});

it("forgets the click when the rows arrive without a reload", () => {
  render(<Harness cached />);
  sortByTotal();
  heading().blur();
  press("load");
  press("loaded");
  expect(document.body).toHaveFocus();
});
