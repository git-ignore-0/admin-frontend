"use client";

import { Stack, Table } from "@mantine/core";
import { useEffect, useRef, type ReactNode } from "react";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { ListState } from "@/components/list-state";
import { Pagination } from "@/components/pagination";
import { requestErrorMessage } from "@/lib/client-error";
import type { PaginationMeta } from "@/lib/types";

export type UserTableNavigation<Meta extends PaginationMeta = PaginationMeta> = {
  page: number;
  /** Keeps the pager in place while the next page loads. */
  previous?: { meta: Meta; accessRevision: number };
};

type PagedRead<T, Meta> = {
  data?: { data: T[]; meta: Meta };
  accessDenied: boolean;
  accessRevision: number;
  waitingForConnection: boolean;
  error: Error | null;
  isPending: boolean;
  isFetching: boolean;
  refetch: (options: { cancelRefetch: boolean }) => Promise<unknown>;
};

/** What a page of the list says, or the page before while the next one loads. */
export function userTableMeta<Meta extends PaginationMeta>(
  { data, accessDenied, accessRevision }: PagedRead<unknown, Meta>,
  { previous }: UserTableNavigation<Meta>,
) {
  if (accessDenied) return undefined;
  return data?.meta ?? (previous?.accessRevision === accessRevision ? previous.meta : undefined);
}

/** A paged table inside a user detail section: loading, empty, error, retry and focus. */
export function UserDetailTable<
  T extends { id: string },
  Meta extends PaginationMeta = PaginationMeta,
>({
  query,
  navigation,
  onNavigate,
  navigationBlocked,
  label,
  minWidth,
  loadingLabel,
  empty,
  columns,
  renderRow,
}: {
  query: PagedRead<T, Meta>;
  navigation: UserTableNavigation<Meta>;
  onNavigate: (navigation: UserTableNavigation<Meta>) => void;
  navigationBlocked: boolean;
  label: string;
  minWidth: number;
  loadingLabel: string;
  empty: string;
  /** The header cells. */
  columns: ReactNode;
  /** The cells of one row. */
  renderRow: (item: T) => ReactNode;
}) {
  const { t } = useAdminI18n();
  const list = useRef<HTMLDivElement>(null);
  const { page } = navigation;
  const { accessRevision, accessDenied } = query;
  const { data: items, meta } = query.data ?? {};
  const lastPage = meta ? Math.max(1, Math.ceil(meta.total / meta.page_size)) : page;
  const pager = userTableMeta(query, navigation);

  useEffect(() => {
    if (meta && page > lastPage) {
      onNavigate({ page: lastPage, previous: { meta, accessRevision } });
    }
  }, [accessRevision, lastPage, meta, onNavigate, page]);
  const error = accessDenied
    ? t.common.forbidden
    : query.error
      ? requestErrorMessage(query.error, t)
      : query.waitingForConnection
        ? t.users.offline
        : "";
  const loading = query.isFetching || ((query.isPending || page > lastPage) && !error);

  function preserveFocus() {
    if (list.current?.contains(document.activeElement)) {
      list.current.focus({ preventScroll: true });
    }
  }

  return (
    <Stack ref={list} role="group" aria-label={label} tabIndex={-1} miw={0} gap="xs">
      {items && items.length > 0 && (
        <Table.ScrollContainer
          type="native"
          minWidth={minWidth}
          role="group"
          aria-label={label}
          tabIndex={0}
          style={{ outlineOffset: -2 }}
        >
          <Table
            aria-label={label}
            withRowBorders
            highlightOnHover={false}
            horizontalSpacing="xs"
            verticalSpacing="xs"
            layout="fixed"
            styles={{ th: { backgroundColor: "transparent" } }}
          >
            <Table.Thead>
              <Table.Tr>{columns}</Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {items.map((item) => (
                <Table.Tr key={item.id}>{renderRow(item)}</Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      <ListState
        embedded
        hasData={items !== undefined}
        isEmpty={items?.length === 0}
        loading={loading}
        loadingLabel={loadingLabel}
        empty={empty}
        error={error}
        onRetry={() => {
          preserveFocus();
          void query.refetch({ cancelRefetch: false });
        }}
        retryLabel={t.common.retry}
      />
      {pager && page <= lastPage && pager.total > pager.page_size && (
        <Pagination
          disabled={navigationBlocked || query.isFetching || query.waitingForConnection}
          page={page}
          total={pager.total}
          pageSize={pager.page_size}
          onPage={(nextPage) => {
            preserveFocus();
            onNavigate({ page: nextPage, previous: { meta: pager, accessRevision } });
          }}
          previousLabel={t.common.previous}
          nextLabel={t.common.next}
          summary={t.common.pagination}
        />
      )}
    </Stack>
  );
}
