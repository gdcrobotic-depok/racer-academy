"use client";

import { useState } from "react";
import Link from "next/link";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ArrowUpDown, MessageCircle } from "lucide-react";
import type { LeadStatusValue } from "@/lib/constants/crm";
import { whatsappLink } from "@/lib/utils/phone";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LeadStatusBadge } from "./lead-status-badge";

export interface LeadRow {
  id: string;
  childName: string;
  childAge: number;
  parentName: string;
  parentPhone: string;
  status: LeadStatusValue;
  source: string;
  branchCode: string;
  courseName: string | null;
  ownerName: string | null;
  createdAt: string;
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" });

const columns: ColumnDef<LeadRow>[] = [
  {
    accessorKey: "childName",
    header: ({ column }) => (
      <Button variant="ghost" size="sm" className="-ml-3" onClick={() => column.toggleSorting()}>
        Child <ArrowUpDown />
      </Button>
    ),
    cell: ({ row }) => (
      <Link href={`/crm/leads/${row.original.id}`} className="font-medium hover:underline">
        {row.original.childName}
        <span className="ml-1 text-muted-foreground">({row.original.childAge})</span>
      </Link>
    ),
  },
  {
    accessorKey: "parentName",
    header: "Parent",
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <span>{row.original.parentName}</span>
        <a
          href={whatsappLink(row.original.parentPhone)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-success hover:opacity-80"
          aria-label={`WhatsApp ${row.original.parentName}`}
        >
          <MessageCircle className="size-4" />
        </a>
      </div>
    ),
  },
  { accessorKey: "courseName", header: "Interest", cell: ({ getValue }) => getValue<string | null>() ?? "—" },
  { accessorKey: "status", header: "Status", cell: ({ row }) => <LeadStatusBadge status={row.original.status} /> },
  { accessorKey: "branchCode", header: "Branch" },
  {
    accessorKey: "source",
    header: "Source",
    cell: ({ getValue }) => <span className="capitalize">{getValue<string>().replaceAll("_", " ").toLowerCase()}</span>,
  },
  { accessorKey: "ownerName", header: "Owner", cell: ({ getValue }) => getValue<string | null>() ?? "—" },
  {
    accessorKey: "createdAt",
    header: ({ column }) => (
      <Button variant="ghost" size="sm" className="-ml-3" onClick={() => column.toggleSorting()}>
        Created <ArrowUpDown />
      </Button>
    ),
    cell: ({ getValue }) => dateFmt.format(new Date(getValue<string>())),
  },
];

export function LeadsTable({ data }: { data: LeadRow[] }) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <Table>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {group.headers.map((header) => (
              <TableHead key={header.id}>
                {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
              </TableHead>
            ))}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.length ? (
          table.getRowModel().rows.map((row) => (
            <TableRow key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
              ))}
            </TableRow>
          ))
        ) : (
          <TableRow>
            <TableCell colSpan={columns.length} className="h-24 text-center text-muted-foreground">
              No leads match these filters.
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}
