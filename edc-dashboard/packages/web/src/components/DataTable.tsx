// SPDX-License-Identifier: Apache-2.0

import {
  Alert,
  Button,
  Card,
  Group,
  Pagination,
  ScrollArea,
  Skeleton,
  Table,
  TextInput,
  UnstyledButton,
  Text,
} from '@mantine/core';
import { IconAlertTriangle, IconChevronDown, IconChevronUp, IconSearch, IconSelector } from '@tabler/icons-react';
import { useMemo, useState, type ReactNode } from 'react';
import { errorMessage } from '../lib/notify';
import { EmptyState } from './EmptyState';

export interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => ReactNode;
  /** Provide to make the column sortable. */
  sortValue?: (row: T) => string | number;
  width?: number | string;
  minWidth?: number | string;
}

interface DataTableProps<T> {
  data: T[];
  columns: Column<T>[];
  getRowKey: (row: T, index: number) => string;
  loading?: boolean;
  /** When set (e.g. the useQuery error), an inline alert replaces the table body. */
  error?: unknown;
  /** Returns the text a row is matched against when searching. Omit to hide search. */
  searchText?: (row: T) => string;
  searchPlaceholder?: string;
  pageSize?: number;
  minWidth?: number;
  toolbar?: ReactNode;
  emptyTitle?: string;
  emptyMessage?: string;
  /** Rendered inside the empty state (e.g. a "Create asset" CTA) so an empty
   *  list offers the obvious next step instead of being a dead end. */
  emptyAction?: ReactNode;
  /** When set, rows become clickable and invoke this with the row. */
  onRowClick?: (row: T) => void;
}

export function DataTable<T>({
  data,
  columns,
  getRowKey,
  loading = false,
  error,
  searchText,
  searchPlaceholder = 'Search…',
  pageSize = 10,
  minWidth,
  toolbar,
  emptyTitle,
  emptyMessage,
  emptyAction,
  onRowClick,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    let rows = data;
    if (searchText && query.trim()) {
      const q = query.trim().toLowerCase();
      rows = rows.filter((r) => searchText(r).toLowerCase().includes(q));
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col?.sortValue) {
        const sv = col.sortValue;
        rows = [...rows].sort((a, b) => {
          const av = sv(a);
          const bv = sv(b);
          const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
          return sort.dir === 'asc' ? cmp : -cmp;
        });
      }
    }
    return rows;
  }, [data, query, sort, columns, searchText]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (key: string) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));

  return (
    <Card p={0} style={{ minWidth: 0 }}>
      {Boolean(error) && data.length > 0 && (
        <Alert color="yellow" m="sm" icon={<IconAlertTriangle size={16} />} title="Refresh failed — displayed data may be out of date">
          {errorMessage(error)}
        </Alert>
      )}
      {(searchText || toolbar) && (
        <Group justify="space-between" p="sm" wrap="wrap">
          {searchText ? (
            <TextInput
              leftSection={<IconSearch size={16} />}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.currentTarget.value);
                setPage(1);
              }}
              style={{ flex: '0 1 360px', minWidth: 0, maxWidth: '100%' }}
            />
          ) : (
            <div />
          )}
          {toolbar}
        </Group>
      )}

      {(loading || pageRows.length > 0) && <ScrollArea>
        <Table striped highlightOnHover style={{ minWidth }}>
          <Table.Thead>
            <Table.Tr>
              {columns.map((c) => (
                <Table.Th key={c.key} style={{ width: c.width, minWidth: c.minWidth }}>
                  {c.sortValue ? (
                    <UnstyledButton onClick={() => toggleSort(c.key)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Text size="sm" fw={600}>
                        {c.header}
                      </Text>
                      {sort?.key === c.key ? (
                        sort.dir === 'asc' ? (
                          <IconChevronUp size={14} />
                        ) : (
                          <IconChevronDown size={14} />
                        )
                      ) : (
                        <IconSelector size={14} opacity={0.5} />
                      )}
                    </UnstyledButton>
                  ) : (
                    c.header
                  )}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {loading ? (
              Array.from({ length: pageSize }).map((_, i) => (
                <Table.Tr key={`sk-${i}`}>
                  {columns.map((c) => (
                    <Table.Td key={c.key}>
                      <Skeleton height={16} />
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))
            ) : (
              pageRows.map((row, i) => (
                <Table.Tr
                  key={getRowKey(row, i)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                  role={onRowClick ? 'button' : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  style={onRowClick ? { cursor: 'pointer' } : undefined}
                >
                  {columns.map((c) => (
                    <Table.Td key={c.key} style={{ width: c.width, minWidth: c.minWidth }}>
                      {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? '')}
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))
            )}
          </Table.Tbody>
        </Table>
      </ScrollArea>}

      {!loading && pageRows.length === 0 && (
        error && data.length === 0 ? (
          <Alert color="red" m="sm" icon={<IconAlertTriangle size={16} />} title="Failed to load data">
            {errorMessage(error)}
          </Alert>
        ) : (
          <EmptyState
            title={query.trim() ? `No results for ‘${query.trim()}’` : emptyTitle ?? 'No results'}
            message={query.trim() ? 'Try another search or clear it to see all loaded records.' : emptyMessage}
            action={query.trim() ? <Button variant="light" onClick={() => { setQuery(''); setPage(1); }}>Clear search</Button> : emptyAction}
          />
        )
      )}

      {!loading && (!error || data.length > 0) && searchText && (
        <Text size="xs" c="dimmed" px="sm" py="xs" aria-live="polite">{filtered.length} of {data.length} loaded records</Text>
      )}

      {!loading && filtered.length > pageSize && (
        <Group justify="flex-end" p="sm">
          <Pagination total={pageCount} value={safePage} onChange={setPage} size="sm" />
        </Group>
      )}
    </Card>
  );
}
