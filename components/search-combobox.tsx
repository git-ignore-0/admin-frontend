"use client";

import {
  Box,
  Combobox,
  Divider,
  Loader,
  Paper,
  ScrollArea,
  Text,
  TextInput,
  useCombobox,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { IconSearch } from "@tabler/icons-react";
import { useEffect, useLayoutEffect, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { Pagination } from "@/components/pagination";
import { RecoveryAlert } from "@/components/recovery-alert";

type SearchComboboxResults<T> = {
  /** `false` until this search has an answer. */
  data: false | undefined | { data: T[]; meta: { total: number; page_size: number } };
  isFetching: boolean;
  errorMessage: string;
  refetch: () => unknown;
};

/** A field that searches Core as the Admin types and offers one page of matches to choose from. */
export function SearchCombobox<T extends { id: string }>({
  useResults,
  renderOption,
  onSelect,
  label,
  hint = label,
  noMatches,
  placeholder,
  disabled,
  required,
  checking = false,
  inlineResults = false,
  description,
  error,
  focusOnMount = false,
}: {
  /** A hook: reads the matches, and only while `ready`. */
  useResults: (search: string, page: number, ready: boolean) => SearchComboboxResults<T>;
  renderOption: (record: T) => { title: string; detail?: string };
  onSelect: (record: T) => void;
  label: string;
  /** Names the list of matches and fills it before anything is typed. */
  hint?: string;
  /** What an empty answer says. */
  noMatches: string;
  placeholder: string;
  disabled: boolean;
  required?: boolean;
  checking?: boolean;
  /** Matches stay on the page under the field, and the search stays after a choice. */
  inlineResults?: boolean;
  description?: string;
  error?: string | boolean;
  focusOnMount?: boolean;
}) {
  const { t } = useAdminI18n();
  const [input, setInput] = useState("");
  const [search] = useDebouncedValue(input.trim(), 220);
  const [page, setPage] = useState(1);
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const ready = !disabled && combobox.dropdownOpened && Boolean(search) && search === input.trim();
  const query = useResults(ready ? search : "", ready ? page : 1, ready);
  const data = ready && query.data;
  const lastPage = data ? Math.max(1, Math.ceil(data.meta.total / data.meta.page_size)) : page;
  const errorMessage = query.errorMessage;
  useEffect(() => {
    if (page > lastPage) setPage(lastPage);
  }, [lastPage, page]);
  useLayoutEffect(() => {
    if (focusOnMount) combobox.targetRef.current?.focus();
    // Only the first render decides; later renders must not take the focus back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasInput = Boolean(input.trim());
  const openResults = () => {
    if (!disabled && (!inlineResults || hasInput)) combobox.openDropdown();
  };
  const results = (
    <>
      <Combobox.Options aria-label={hint} aria-busy={ready && query.isFetching}>
        <ScrollArea.Autosize mah={232} type="auto" offsetScrollbars>
          {data &&
            !errorMessage &&
            page <= lastPage &&
            data.data.map((record) => {
              const { title, detail } = renderOption(record);
              return (
                <Combobox.Option key={record.id} value={record.id} disabled={checking}>
                  <Text fw={600}>{title}</Text>
                  {detail && (
                    <Text c="dimmed" size="sm">
                      {detail}
                    </Text>
                  )}
                </Combobox.Option>
              );
            })}
          {!input.trim() && <Combobox.Empty>{hint}</Combobox.Empty>}
          {input.trim() && (!ready || (query.isFetching && !data)) && (
            <Combobox.Empty role="status">{t.users.searching}</Combobox.Empty>
          )}
          {data && !errorMessage && !query.isFetching && !data.data.length && (
            <Combobox.Empty>{noMatches}</Combobox.Empty>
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
          const record = data.data.find((row) => row.id === id);
          if (!record) return;
          onSelect(record);
          if (inlineResults) return;
          setInput("");
          setPage(1);
          combobox.closeDropdown();
        }}
      >
        <Combobox.Target withExpandedAttribute withKeyboardNavigation={!inlineResults || hasInput}>
          <TextInput
            role="combobox"
            aria-autocomplete="list"
            required={required}
            label={label}
            description={description}
            inputWrapperOrder={
              inlineResults ? ["label", "input", "description", "error"] : undefined
            }
            placeholder={placeholder}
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
