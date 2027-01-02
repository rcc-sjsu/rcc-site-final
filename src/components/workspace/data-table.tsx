'use client';

import { useState } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type FilterFn,
  type Row,
  type RowData,
  type SortingState,
  type Table as TanStackTable,
  type VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Columns3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** name in the Columns menu; columns without one can't be hidden */
    label?: string;
    headClassName?: string;
    cellClassName?: string;
  }
}

const PAGE_SIZES = [15, 30, 50];

/**
 * shadcn/ui's Data Table: the Table component driven by TanStack Table, with sortable headings, column
 * visibility, a global filter and pagination. The toolbar (search, filters) is the caller's, so each list keeps
 * its own controls; it gets the table to place a Columns menu.
 */
export function DataTable<TData>({
  columns,
  data,
  getRowId,
  globalFilter = '',
  globalFilterFn,
  initialSorting = [],
  initialVisibility = {},
  pageSize = 15,
  toolbar,
  empty,
  rowClassName,
  rowProps,
  bodyProps,
  hideHeaderOnMobile = false,
  ...tableProps
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each column has its own value type
  columns: ColumnDef<TData, any>[];
  data: TData[];
  getRowId: (row: TData) => string;
  globalFilter?: string;
  globalFilterFn?: FilterFn<TData>;
  initialSorting?: SortingState;
  initialVisibility?: VisibilityState;
  pageSize?: number;
  toolbar?: (table: TanStackTable<TData>) => React.ReactNode;
  /** shown in place of the table when no row matches */
  empty: React.ReactNode;
  rowClassName?: (row: Row<TData>) => string | undefined;
  rowProps?: (row: Row<TData>) => React.ComponentProps<'tr'>;
  bodyProps?: React.ComponentProps<'tbody'>;
  /** phones: rows that restack themselves don't need column headings */
  hideHeaderOnMobile?: boolean;
} & Omit<React.ComponentProps<'table'>, 'children'>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(initialVisibility);
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize });

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table returns new functions each render by design
  const table = useReactTable({
    data,
    columns,
    getRowId,
    state: { sorting, columnVisibility, globalFilter, pagination },
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
    globalFilterFn,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: true,
  });

  const rows = table.getRowModel().rows;

  return (
    <>
      {toolbar?.(table)}
      {rows.length ? (
        <Table {...tableProps}>
          <TableHeader className={cn(hideHeaderOnMobile && 'max-sm:hidden')}>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="hover:bg-transparent">
                {group.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                      className={header.column.columnDef.meta?.headClassName}
                    >
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody {...bodyProps}>
            {rows.map((row) => (
              <TableRow key={row.id} {...rowProps?.(row)} className={rowClassName?.(row)}>
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id} className={cell.column.columnDef.meta?.cellClassName}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        empty
      )}
      <DataTablePagination table={table} />
    </>
  );
}

/** A sortable column heading: click to sort ascending, again for descending, a third time to stop sorting. */
export function DataTableColumnHeader<TData, TValue>({
  column,
  title,
  className,
}: {
  column: Column<TData, TValue>;
  title: string;
  className?: string;
}) {
  if (!column.getCanSort()) return <span className={className}>{title}</span>;
  const sorted = column.getIsSorted();
  const Icon = sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ChevronsUpDown;
  return (
    <button
      type="button"
      onClick={column.getToggleSortingHandler()}
      className={cn(
        '-ml-1.5 inline-flex h-7 items-center gap-1 rounded-[var(--ws-radius-sm)] px-1.5 text-xs font-medium whitespace-nowrap text-ws-muted transition-colors duration-100 hover:bg-ws-hover hover:text-ws-text motion-reduce:transition-none',
        sorted && 'text-ws-text',
        className
      )}
    >
      {title}
      <Icon aria-hidden className={cn('size-3', !sorted && 'text-ws-icon/70')} />
      <span className="sr-only">
        {sorted === 'asc' ? ', sorted ascending' : sorted === 'desc' ? ', sorted descending' : ', sort'}
      </span>
    </button>
  );
}

/** The Columns menu: shows or hides the columns that have a label. */
export function DataTableViewOptions<TData>({ table }: { table: TanStackTable<TData> }) {
  const hideable = table.getAllColumns().filter((column) => column.getCanHide() && column.columnDef.meta?.label);
  if (!hideable.length) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="ws-ghost" size="ws-sm" className="shrink-0 font-medium max-md:hidden" />}
      >
        <Columns3 aria-hidden /> Columns
      </DropdownMenuTrigger>
      <DropdownMenuContent data-workspace="" align="end" className="w-44 p-1 shadow-ws-overlay">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 py-1.5 text-xs font-medium text-ws-muted">Show columns</DropdownMenuLabel>
          {hideable.map((column) => (
            <DropdownMenuCheckboxItem
              key={column.id}
              checked={column.getIsVisible()}
              onCheckedChange={(value) => column.toggleVisibility(Boolean(value))}
              closeOnClick={false}
              className="min-h-8 text-[13px]"
            >
              {column.columnDef.meta?.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Row count, rows per page, and previous / next. Hidden while everything fits on one page of the smallest size. */
export function DataTablePagination<TData>({ table }: { table: TanStackTable<TData> }) {
  const total = table.getFilteredRowModel().rows.length;
  if (total <= PAGE_SIZES[0]) return null;
  const { pageIndex, pageSize } = table.getState().pagination;
  const first = pageIndex * pageSize + 1;
  const last = Math.min(total, first + pageSize - 1);

  return (
    <div className="flex items-center justify-between gap-3 border-t border-ws-border px-4 py-2 text-xs text-ws-muted sm:px-5">
      <span className="tabular-nums" aria-live="polite">
        {first}–{last} of {total}
      </span>
      <div className="flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button type="button" variant="ws-ghost" size="ws-sm" className="font-normal max-sm:hidden" />}
          >
            {pageSize} per page
          </DropdownMenuTrigger>
          <DropdownMenuContent data-workspace="" align="end" className="w-36 p-1 shadow-ws-overlay">
            <DropdownMenuRadioGroup
              value={String(pageSize)}
              onValueChange={(value) => table.setPageSize(Number(value))}
            >
              {PAGE_SIZES.map((size) => (
                <DropdownMenuRadioItem key={size} value={String(size)} className="min-h-8 text-[13px]">
                  {size} per page
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          type="button"
          variant="ws-ghost"
          size="ws-icon-sm"
          aria-label="Previous page"
          disabled={!table.getCanPreviousPage()}
          onClick={() => table.previousPage()}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ws-ghost"
          size="ws-icon-sm"
          aria-label="Next page"
          disabled={!table.getCanNextPage()}
          onClick={() => table.nextPage()}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
    </div>
  );
}
