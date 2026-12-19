"use client";

import { Box, Button, Group, Stack, Text } from "@mantine/core";
import { useEffect, useId, useLayoutEffect, useRef } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { SearchCombobox } from "@/components/search-combobox";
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
  useLayoutEffect(() => {
    if (userId && focusAfterChange.current === "selection") {
      focusAfterChange.current = null;
      changeButton.current?.focus();
    }
  }, [userId]);
  // The search field takes the focus back as it mounts after "Change user".
  const focusSearch = !userId && focusAfterChange.current === "search";
  useEffect(() => {
    if (!userId) focusAfterChange.current = null;
  }, [userId]);

  function useUserResults(search: string, page: number, ready: boolean) {
    const query = useAdminUsersList({ search, status: status ?? "", page, hasMembership }, ready);
    return {
      data: query.data,
      isFetching: query.isFetching,
      errorMessage: query.accessDenied
        ? t.common.forbidden
        : query.error
          ? requestErrorMessage(query.error, t)
          : query.waitingForConnection
            ? t.users.offline
            : "",
      refetch: query.refetch,
    };
  }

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

  return (
    <SearchCombobox<AdminUserListItem>
      useResults={useUserResults}
      renderOption={(user) => ({
        title: user.name,
        detail: [user.email, userAccountPhone(user)].filter(Boolean).join(" · "),
      })}
      onSelect={(user) => {
        if (!inlineResults) focusAfterChange.current = "selection";
        onChange(user.id, user);
      }}
      label={copy.searchUsers}
      hint={t.users.searchLabel}
      noMatches={t.users.noMatches}
      placeholder={t.users.searchPlaceholder}
      required={!inlineResults}
      disabled={disabled}
      checking={checking}
      inlineResults={inlineResults}
      description={description}
      error={error}
      focusOnMount={focusSearch}
    />
  );
}
