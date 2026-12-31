"use client";

import { Group, Table, UnstyledButton, type TableThProps } from "@mantine/core";
import { IconChevronDown, IconChevronUp, IconSelector } from "@tabler/icons-react";
import { useLayoutEffect, useRef, type MutableRefObject } from "react";

import type { ListSort, SortDirection } from "@/lib/types";

/** A column heading that asks the server for another order. The caller owns the applied sort. */
export function SortableTh<C extends string>({
  column,
  sort,
  firstDirection,
  onSort,
  disabled,
  focusRef,
  children,
  ...props
}: TableThProps & {
  column: C;
  sort: ListSort;
  firstDirection: SortDirection;
  onSort: (sort: ListSort<NoInfer<C>>) => void;
  /** The loading placeholder is hidden from assistive technology, so it takes no buttons. */
  disabled?: boolean;
  /** Held by the list, which outlives the headings: the column whose button should regain focus. */
  focusRef: MutableRefObject<string | null>;
}) {
  const button = useRef<HTMLButtonElement>(null);
  // Loading replaces the table, so the clicked button is gone by the time its rows arrive. A plain
  // effect may run after the new button is already on screen: a key pressed by then goes nowhere,
  // and a click is forgotten.
  useLayoutEffect(() => {
    if (disabled || focusRef.current !== column) return;
    focusRef.current = null;
    if (document.activeElement === document.body) button.current?.focus({ preventScroll: true });
  }, [column, disabled, focusRef, sort]);
  const direction = sort === `${column}_asc` ? "asc" : sort === `${column}_desc` ? "desc" : null;
  const next = direction ? (direction === "asc" ? "desc" : "asc") : firstDirection;
  const Icon =
    direction === "asc" ? IconChevronUp : direction === "desc" ? IconChevronDown : IconSelector;
  const label = (
    <Group component="span" gap={4} wrap="nowrap" display="inline-flex">
      {children}
      <Icon size={14} aria-hidden />
    </Group>
  );
  return (
    <Table.Th
      scope="col"
      aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : undefined}
      {...props}
    >
      {disabled ? (
        label
      ) : (
        <UnstyledButton
          ref={button}
          fz="inherit"
          fw="inherit"
          onClick={() => {
            focusRef.current = column;
            onSort(`${column}_${next}`);
          }}
        >
          {label}
        </UnstyledButton>
      )}
    </Table.Th>
  );
}
