"use client";

import { Box, Divider, Stack } from "@mantine/core";
import type { ComponentProps, ReactNode, Ref } from "react";

import { DataListPaper } from "@/components/data-list-paper";
import { DialogFrame, type DialogFrameProps } from "@/components/dialog-frame";
import { ListState } from "@/components/list-state";
import { Pagination } from "@/components/pagination";
import styles from "./selection-dialog.module.css";

type SelectionDialogList = {
  id?: string;
  ref?: Ref<HTMLDivElement>;
  content?: ReactNode;
  state: Omit<ComponentProps<typeof ListState>, "embedded">;
  pagination?: ComponentProps<typeof Pagination>;
};

export type SelectionDialogProps = Omit<DialogFrameProps, "footer"> & {
  opened: boolean;
  toolbar?: ReactNode;
  list?: SelectionDialogList;
  afterList?: ReactNode;
  summary?: ReactNode;
  actions: ReactNode;
};

/** Presentation only: the caller owns rows, selection, filters, limits and all handlers. */
export function SelectionDialog({
  opened,
  toolbar,
  list,
  afterList,
  summary,
  actions,
  children,
  size = "xl",
  ...frame
}: SelectionDialogProps) {
  if (!opened) return null;
  return (
    <DialogFrame
      {...frame}
      size={size}
      footer={
        <>
          {summary !== undefined && (
            <Box className={styles.summary} me="auto" role="status">
              {summary}
            </Box>
          )}
          {actions}
        </>
      }
    >
      <Stack gap="md">
        {children}
        {toolbar}
        {list && (
          <DataListPaper id={list.id} ref={list.ref}>
            {list.content}
            <Box p={list.state.error ? "md" : undefined}>
              <ListState {...list.state} embedded />
            </Box>
            {list.pagination && (
              <>
                <Divider />
                <Box px="md" py="sm">
                  <Pagination {...list.pagination} />
                </Box>
              </>
            )}
          </DataListPaper>
        )}
        {afterList}
      </Stack>
    </DialogFrame>
  );
}
