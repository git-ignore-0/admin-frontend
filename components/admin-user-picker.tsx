"use client";

import {
  Box,
  Button,
  Combobox,
  Divider,
  Group,
  Loader,
  Paper,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  useCombobox,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { Pagination } from "@/components/pagination";
import { RecoveryAlert } from "@/components/recovery-alert";
import { userAccountPhone } from "@/lib/admin-users";
import { useAdminUsersList } from "@/lib/admin-users-query";
import { requestErrorMessage } from "@/lib/client-error";
import type { AdminUserListItem, AdminUserStatus } from "@/lib/types";

const pickerCopy = {
  vi: {
    searchUsers: "Tìm User",
    selectedUser: "User đã chọn",
    changeUser: "Đổi User",
  },
  en: {
    searchUsers: "Search users",
    selectedUser: "Selected user",
    changeUser: "Change user",
  },
} as const;

export function UserPicker({
  userId,
  name,
  onChange,
  disabled,
  error,
  status,
  hasMembership,
  inlineResults = false,
  checking = false,
  description,
}: {
  userId: string | null;
  name: string | undefined;
  onChange: (userId: string | null, record?: AdminUserListItem) => void;
  disabled: boolean;
  /** A boolean only colours the field; the words are told elsewhere. */
  error?: string | boolean;
  status?: AdminUserStatus;
  hasMembership?: boolean;
  inlineResults?: boolean;
  checking?: boolean;
  description?: string;
}) {
  const { locale, t } = useAdminI18n();
  const copy = pickerCopy[locale];
  const selectionLabelId = useId();
  const selectionErrorId = useId();
  const changeButton = useRef<HTMLButtonElement>(null);
  const focusAfterChange = useRef<"selection" | "search" | null>(null);
  const [input, setInput] = useState("");
  const [search] = useDebouncedValue(input.trim(), 220);
  const [page, setPage] = useState(1);
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const ready =
    !userId && !disabled && combobox.dropdownOpened && Boolean(search) && search === input.trim();
  const query = useAdminUsersList(
    {
      search: ready ? search : "",
      status: status ?? "",
      page: ready ? page : 1,
      hasMembership,
    },
    ready,
  );
  const data = ready && query.data;
  const lastPage = data ? Math.max(1, Math.ceil(data.meta.total / data.meta.page_size)) : page;
  const errorMessage = query.accessDenied
    ? t.common.forbidden
    : query.error
      ? requestErrorMessage(query.error, t)
      : query.waitingForConnection
        ? t.users.offline
        : "";
  useEffect(() => {
    if (page > lastPage) setPage(lastPage);
  }, [lastPage, page]);
  useLayoutEffect(() => {
    if (userId && focusAfterChange.current === "selection") {
      focusAfterChange.current = null;
      changeButton.current?.focus();
    } else if (!userId && focusAfterChange.current === "search") {
      focusAfterChange.current = null;
      combobox.targetRef.current?.focus();
    }
  }, [combobox, userId]);

  if (userId) {
    return (
      <Group
        role="group"
        aria-labelledby={selectionLabelId}
        gap="xs"
        align="center"
        justify="space-between"
      >
        <Stack gap={4} miw={0}>
          <Text id={selectionLabelId} c="dimmed" size="sm">
            {copy.selectedUser}
          </Text>
          <Box role="status">
            {name && (
              <Text fw={600} style={{ overflowWrap: "anywhere" }}>
                {name}
              </Text>
            )}
          </Box>
          {typeof error === "string" && error && (
            <Text id={selectionErrorId} size="sm" c="danger" role="alert">
              {error}
            </Text>
          )}
        </Stack>
        <Button
          ref={changeButton}
          type="button"
          variant="default"
          size="compact-sm"
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={typeof error === "string" && error ? selectionErrorId : undefined}
          onClick={() => {
            focusAfterChange.current = "search";
            onChange(null);
          }}
        >
          {copy.changeUser}
        </Button>
      </Group>
    );
  }

  const hasInput = Boolean(input.trim());
  const openResults = () => {
    if (!disabled && (!inlineResults || hasInput)) combobox.openDropdown();
  };
  const results = (
    <>
      <Combobox.Options aria-label={t.users.searchLabel} aria-busy={ready && query.isFetching}>
        <ScrollArea.Autosize mah={232} type="auto" offsetScrollbars>
          {data &&
            !errorMessage &&
            page <= lastPage &&
            data.data.map((user) => {
              const contact = [user.email, userAccountPhone(user)].filter(Boolean).join(" · ");
              return (
                <Combobox.Option key={user.id} value={user.id} disabled={checking}>
                  <Text fw={600}>{user.name}</Text>
                  {contact && (
                    <Text c="dimmed" size="sm">
                      {contact}
                    </Text>
                  )}
                </Combobox.Option>
              );
            })}
          {!input.trim() && <Combobox.Empty>{t.users.searchLabel}</Combobox.Empty>}
          {input.trim() && (!ready || (query.isFetching && !data)) && (
            <Combobox.Empty role="status">{t.users.searching}</Combobox.Empty>
          )}
          {data && !errorMessage && !query.isFetching && !data.data.length && (
            <Combobox.Empty>{t.users.noMatches}</Combobox.Empty>
          )}
        </ScrollArea.Autosize>
      </Combobox.Options>
      {ready && errorMessage && (
        <RecoveryAlert
          message={errorMessage}
          retryLabel={t.common.retry}
          loading={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      )}
      {data && !errorMessage && page <= lastPage && lastPage > 1 && (
        <>
          <Divider />
          <Box p="xs">
            <Pagination
              page={page}
              total={data.meta.total}
              pageSize={data.meta.page_size}
              onPage={(next) => {
                combobox.focusTarget();
                combobox.resetSelectedOption();
                setPage(next);
              }}
              disabled={checking || query.isFetching}
              previousLabel={t.common.previous}
              nextLabel={t.common.next}
              summary={t.common.pagination}
              resultCountLabel={t.common.resultCount}
              resultCountSingularLabel={t.common.resultCountSingular}
            />
          </Box>
        </>
      )}
    </>
  );

  return (
    <Box
      onBlur={(event) => {
        if (!inlineResults && !event.currentTarget.contains(event.relatedTarget))
          combobox.closeDropdown();
      }}
    >
      <Combobox
        store={combobox}
        withinPortal={false}
        onOptionSubmit={(id) => {
          if (checking || !ready || errorMessage || !data || page > lastPage) return;
          const user = data.data.find((row) => row.id === id);
          if (!user) return;
          if (inlineResults) {
            onChange(id, user);
            return;
          }
          focusAfterChange.current = "selection";
          onChange(id, user);
          setInput("");
          setPage(1);
          combobox.closeDropdown();
        }}
      >
        <Combobox.Target withExpandedAttribute withKeyboardNavigation={!inlineResults || hasInput}>
          <TextInput
            role="combobox"
            aria-autocomplete="list"
            required={!inlineResults}
            label={copy.searchUsers}
            description={description}
            inputWrapperOrder={
              inlineResults ? ["label", "input", "description", "error"] : undefined
            }
            placeholder={t.users.searchPlaceholder}
            data-autofocus={inlineResults || undefined}
            leftSection={inlineResults ? <IconSearch size={16} aria-hidden /> : undefined}
            leftSectionPointerEvents="none"
            disabled={disabled}
            readOnly={checking}
            error={error}
            value={input}
            onFocus={openResults}
            onClick={openResults}
            onChange={(event) => {
              setInput(event.currentTarget.value);
              setPage(1);
              combobox.resetSelectedOption();
              if (inlineResults && !event.currentTarget.value.trim()) combobox.closeDropdown();
              else combobox.openDropdown();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            rightSection={
              ready && query.isFetching ? (
                <Loader size="xs" />
              ) : inlineResults ? undefined : (
                <Combobox.Chevron />
              )
            }
            rightSectionPointerEvents="none"
          />
        </Combobox.Target>
        {!disabled &&
          (inlineResults ? (
            combobox.dropdownOpened &&
            hasInput && (
              <Paper withBorder radius="md" mt="xs" style={{ overflow: "hidden" }}>
                {results}
              </Paper>
            )
          ) : (
            <Combobox.Dropdown>{results}</Combobox.Dropdown>
          ))}
      </Combobox>
    </Box>
  );
}
