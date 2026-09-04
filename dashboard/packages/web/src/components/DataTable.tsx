import {
  Alert,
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
    <Card p={0}>
      {(searchText || toolbar) && (
        <Group justify="space-between" p="sm" wrap="nowrap">
          {searchText ? (
            <TextInput
              leftSection={<IconSearch size={16} />}
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => {
                setQuery(e.currentTarget.value);
                setPage(1);
              }}
              style={{ minWidth: 240 }}
            />
          ) : (
            <div />
          )}
          {toolbar}
        </Group>
      )}

      <ScrollArea>
        <Table striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              {columns.map((c) => (
                <Table.Th key={c.key} style={{ width: c.width }}>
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
            ) : error && data.length === 0 ? (
              // Only when there is nothing to show — keep any stale rows visible
              // through a transient refetch/poll failure rather than flashing an error.
              <Table.Tr>
                <Table.Td colSpan={columns.length}>
                  <Alert color="red" icon={<IconAlertTriangle size={16} />} title="Failed to load data">
                    {errorMessage(error)}
                  </Alert>
                </Table.Td>
              </Table.Tr>
            ) : pageRows.length > 0 ? (
              pageRows.map((row, i) => (
                <Table.Tr
                  key={getRowKey(row, i)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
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
                    <Table.Td key={c.key} style={{ width: c.width }}>
                      {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? '')}
                    </Table.Td>
                  ))}
                </Table.Tr>
              ))
            ) : (
              <Table.Tr>
                <Table.Td colSpan={columns.length}>
                  <EmptyState
                    title={emptyTitle ?? 'No results'}
                    message={emptyMessage}
                    // Only offer the create/next-step CTA on a genuinely empty
                    // list, not when a search simply matched nothing.
                    action={query.trim() ? undefined : emptyAction}
                  />
                </Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      </ScrollArea>

      {!loading && filtered.length > pageSize && (
        <Group justify="flex-end" p="sm">
          <Pagination total={pageCount} value={safePage} onChange={setPage} size="sm" />
        </Group>
      )}
    </Card>
  );
}
