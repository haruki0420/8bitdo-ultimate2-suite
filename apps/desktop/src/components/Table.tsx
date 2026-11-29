import type { ReactNode } from "react";

import { cn } from "../lib/cn";

export interface TableColumn {
  key: string;
  label: string;
  mono?: boolean;
  align?: "start" | "end";
  lowPriority?: boolean;
}

export interface TableRow {
  key: string;
  cells: Record<string, ReactNode>;
  selected?: boolean;
}

export interface TableProps {
  ariaLabel: string;
  columns: readonly TableColumn[];
  rows: readonly TableRow[];
  empty: ReactNode;
  loading?: boolean;
}

export function Table({ ariaLabel, columns, rows, empty, loading = false }: TableProps) {
  return (
    <div className="overflow-hidden rounded-xl border border-surface-highest bg-surface-lowest">
      <table aria-label={ariaLabel} aria-busy={loading || undefined} className="w-full border-collapse">
        <thead>
          <tr className="border-b border-surface-highest bg-surface-low">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(
                  "h-row-header px-4 text-left font-mono text-micro font-semibold tracking-meta whitespace-nowrap text-on-surface-variant",
                  column.align === "end" && "text-right",
                  column.lowPriority && "hidden cols:table-cell",
                )}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-5">
                <div className="grid gap-3" data-testid="table-skeleton">
                  {[0, 1, 2].map((line) => (
                    <div key={line} className="h-3 rounded-xs bg-surface-high" />
                  ))}
                </div>
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-left text-ui text-on-surface-variant">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr
                key={row.key}
                className={cn(
                  "border-b border-surface-container last:border-b-0",
                  row.selected && "bg-primary-container/40",
                )}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(
                      "h-row px-4 align-middle text-ui text-on-surface",
                      column.mono && "font-mono text-meta text-on-surface-variant",
                      column.align === "end" && "text-right",
                      column.lowPriority && "hidden cols:table-cell",
                    )}
                  >
                    {row.cells[column.key]}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
