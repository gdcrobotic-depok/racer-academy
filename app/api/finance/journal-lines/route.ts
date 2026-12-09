import { NextResponse, type NextRequest } from "next/server";
import { financeBranchIds } from "@/lib/auth/finance-scope";
import { hasPermission } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { withRLS } from "@/lib/db/with-rls";
import { dateFromKey, dateKeyOfDateColumn } from "@/lib/utils/dates";
import { AppError } from "@/lib/utils/errors";
import { toRupiah } from "@/lib/utils/money";

export const dynamic = "force-dynamic";

const KEY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 50_000;

/** CSV of posted journal lines for a date range (accountant export). Finance only. */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.roles, "finance:read")) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const sp = request.nextUrl.searchParams;
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  if (!KEY.test(from) || !KEY.test(to) || from > to) return NextResponse.json({ error: "from/to required (YYYY-MM-DD)" }, { status: 400 });

  let branchIds: string[] | undefined;
  try {
    branchIds = financeBranchIds(user, sp.get("branch") ?? undefined);
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    throw error;
  }

  const lines = await withRLS(user, (tx) =>
    tx.journalLine.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        journalEntry: { status: { in: ["POSTED", "REVERSED"] }, entryDate: { gte: dateFromKey(from), lte: dateFromKey(to) } },
      },
      orderBy: [{ journalEntry: { entryDate: "asc" } }, { journalEntry: { number: "asc" } }, { lineNo: "asc" }],
      take: MAX_ROWS,
      select: {
        lineNo: true,
        debit: true,
        credit: true,
        memo: true,
        branch: { select: { code: true } },
        account: { select: { code: true, name: true } },
        journalEntry: { select: { number: true, entryDate: true, sourceType: true, description: true, status: true } },
      },
    }),
  );

  // Quote every field; neutralise spreadsheet formula injection.
  const cell = (v: string | number) => {
    const s = String(v);
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const header = ["date", "entry", "status", "source", "branch", "account_code", "account_name", "debit", "credit", "description", "memo"];
  const body = lines.map((l) =>
    [
      dateKeyOfDateColumn(l.journalEntry.entryDate),
      l.journalEntry.number,
      l.journalEntry.status,
      l.journalEntry.sourceType,
      l.branch.code,
      l.account.code,
      l.account.name,
      toRupiah(l.debit),
      toRupiah(l.credit),
      l.journalEntry.description,
      l.memo ?? "",
    ]
      .map(cell)
      .join(","),
  );

  return new Response([header.join(","), ...body].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="journal-lines_${from}_${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
